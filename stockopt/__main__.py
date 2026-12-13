"""Compare replenishment thresholds on the same synthetic demand."""
import argparse
from dataclasses import asdict
import json
from pathlib import Path

from .model import Policy, simulate, summarize


def main():
    examples = json.loads(Path(__file__).with_name("scenarios.json").read_text(encoding="utf-8"))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenario", choices=tuple(examples), default="steady")
    parser.add_argument("--initial", type=int, default=5)
    parser.add_argument("--lot", type=int, default=6)
    parser.add_argument("--lead-days", type=int, default=2)
    parser.add_argument("--thresholds", type=int, nargs=2, default=(2, 4), metavar=("A", "B"))
    parser.add_argument("--trace", action="store_true")
    args = parser.parse_args()
    if args.thresholds[0] == args.thresholds[1]:
        parser.error("thresholds must be distinct")
    demand = examples[args.scenario]
    comparison = []
    for threshold in args.thresholds:
        try:
            policy = Policy(args.initial, threshold, args.lot, args.lead_days)
            rows = simulate(demand, policy)
        except ValueError as error:
            parser.error(str(error))
        item = {"policy": asdict(policy), "metrics": summarize(rows)}
        if args.trace:
            item["daily"] = [asdict(row) for row in rows]
        comparison.append(item)
    print(json.dumps({"scenario": args.scenario, "synthetic_demand": demand, "comparison": comparison},
                     indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
