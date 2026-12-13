"""One item, lost sales, deterministic delivery, daily review."""
from collections import defaultdict
from dataclasses import dataclass
from statistics import mean


@dataclass(frozen=True)
class Policy:
    initial: int
    threshold: int
    lot: int
    lead_days: int

    def __post_init__(self):
        for name, minimum in (("initial", 0), ("threshold", 0), ("lot", 1), ("lead_days", 1)):
            value = getattr(self, name)
            if type(value) is not int or value < minimum:
                raise ValueError(f"{name} must be an integer >= {minimum}")


@dataclass(frozen=True)
class Day:
    day: int
    demand: int
    received: int
    sold: int
    lost: int
    ending_stock: int
    ordered: int
    outstanding: int


def simulate(demand, policy):
    """Receive in the morning, sell during the day, order at close."""
    demand = tuple(demand)
    if not demand or any(type(units) is not int or units < 0 for units in demand):
        raise ValueError("demand must be a non-empty sequence of non-negative integers")
    due = defaultdict(int)
    rows = []
    on_hand = policy.initial
    outstanding = 0
    for day, requested in enumerate(demand, start=1):
        received = due.pop(day, 0)
        outstanding -= received
        on_hand += received
        sold = min(on_hand, requested)
        on_hand -= sold
        ordered = policy.lot if on_hand + outstanding <= policy.threshold else 0
        if ordered:
            due[day + policy.lead_days] += ordered
            outstanding += ordered
        rows.append(Day(day, requested, received, sold, requested - sold, on_hand, ordered, outstanding))
    return tuple(rows)


def summarize(rows):
    demand = sum(row.demand for row in rows)
    sold = sum(row.sold for row in rows)
    return {
        "days": len(rows),
        "demand_units": demand,
        "sold_units": sold,
        "lost_units": demand - sold,
        "stockout_days": sum(row.lost > 0 for row in rows),
        "fill_rate": sold / demand if demand else None,
        "mean_ending_stock": mean(row.ending_stock for row in rows),
        "orders_placed": sum(row.ordered > 0 for row in rows),
        "ending_stock": rows[-1].ending_stock,
        "outstanding_units": rows[-1].outstanding,
    }
