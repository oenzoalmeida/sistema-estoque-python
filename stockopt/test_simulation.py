import json
import random
import subprocess
import sys
import unittest

from stockopt.model import Policy, simulate, summarize


class StockOptTests(unittest.TestCase):
    def test_steady_fixture(self):
        a, b = (summarize(simulate([2] * 6, Policy(5, r, 6, 2))) for r in (2, 4))
        self.assertEqual((a["lost_units"], b["lost_units"]), (1, 0))
        self.assertAlmostEqual(a["mean_ending_stock"], 10 / 6)
        self.assertEqual(b["mean_ending_stock"], 3)
        self.assertEqual((a["outstanding_units"], b["outstanding_units"]), (6, 0))

    def test_bursty_fixture(self):
        a, b = (summarize(simulate([2, 4, 1, 5, 2, 1], Policy(5, r, 6, 2))) for r in (2, 4))
        self.assertEqual((a["lost_units"], b["lost_units"]), (3, 3))
        self.assertEqual(a["mean_ending_stock"], 1.5)
        self.assertAlmostEqual(b["mean_ending_stock"], 13 / 6)

    def test_receipt_precedes_sales_and_lead_time_is_respected(self):
        a, b, c = simulate([1, 2, 9], Policy(1, 0, 4, 2))
        self.assertEqual([a.ordered, a.received, b.received, c.received], [4, 0, 0, 4])
        self.assertEqual((b.sold, b.lost, c.sold, c.lost), (0, 2, 4, 5))

    def test_inventory_position_prevents_redundant_orders(self):
        rows = simulate([0, 0, 0], Policy(0, 0, 6, 2))
        self.assertEqual([r.ordered for r in rows], [6, 0, 0])
        self.assertEqual([r.outstanding for r in rows], [6, 6, 0])

    def test_multiple_orders_can_be_in_transit(self):
        rows = simulate([1, 1, 1, 1], Policy(0, 5, 2, 3))
        self.assertEqual([r.outstanding for r in rows], [2, 4, 6, 6])
        self.assertEqual([r.received for r in rows], [0, 0, 0, 2])

    def test_zero_demand_has_undefined_fill_rate(self):
        self.assertIsNone(summarize(simulate([0], Policy(1, 0, 2, 1)))["fill_rate"])

    def test_invalid_quantities(self):
        for demand in ([], [-1], [True], [0.5], ["1"]):
            with self.subTest(demand=demand), self.assertRaises(ValueError):
                simulate(demand, Policy(0, 0, 1, 1))
        for args in ((-1, 0, 1, 1), (0, -1, 1, 1), (0, 0, 0, 1), (0, 0, 1, 0), (True, 0, 1, 1)):
            with self.subTest(args=args), self.assertRaises(ValueError):
                Policy(*args)

    def test_conservation_on_seeded_sequences(self):
        rng = random.Random(271)
        for _ in range(50):
            policy = Policy(rng.randrange(20), rng.randrange(10), rng.randrange(1, 15), rng.randrange(1, 6))
            rows = simulate([rng.randrange(12) for _ in range(40)], policy)
            expected_receipts = {}
            on_hand, in_transit = policy.initial, 0
            for row in rows:
                self.assertEqual(row.received, expected_receipts.pop(row.day, 0))
                on_hand += row.received - row.sold
                in_transit += row.ordered - row.received
                self.assertEqual(row.ending_stock, on_hand)
                self.assertEqual(row.outstanding, in_transit)
                self.assertEqual(row.lost + row.sold, row.demand)
                self.assertGreaterEqual(min(on_hand, in_transit, row.lost, row.sold), 0)
                if row.ordered:
                    self.assertEqual(row.ordered, policy.lot)
                    expected_receipts[row.day + policy.lead_days] = row.ordered

    def test_cli(self):
        result = subprocess.run([sys.executable, "-m", "stockopt", "--scenario", "bursty", "--trace"],
                                check=True, capture_output=True, text=True)
        data = json.loads(result.stdout)
        self.assertEqual([c["metrics"]["lost_units"] for c in data["comparison"]], [3, 3])
        self.assertEqual(len(data["comparison"][0]["daily"]), 6)

    def test_cli_rejects_duplicate_thresholds(self):
        r = subprocess.run([sys.executable, "-m", "stockopt", "--thresholds", "2", "2"],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 2)
        self.assertEqual(r.stdout, "")
