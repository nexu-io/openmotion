#!/usr/bin/env python3
"""Compare one 4 s, 480p, 16:9 text-to-video clip. Offline unless --check-price is supplied."""

from decimal import Decimal
import json
import sys
import time

import leaplark as ll

MODELS = ("seedance-2.0", "seedance-2.0-fast", ll.MODEL, "seedance-2.5", "seedance-2.5-flash")
SPEC = ll.MEDIA


def row(name, docs, catalog, prices, now, budget):
    price = ll.price_for(name, docs, catalog, prices, now)
    return dict(
        model=name,
        **price,
        within_budget=None if budget is None else Decimal(price["estimate_usd"]) <= budget,
        adapter="single_clip" if name == ll.MODEL else "comparison_only",
        net_settled_usd=None,
    )


def compare(online=False, budget=None):
    result = dict(
        mode="public_estimates" if online else "offline",
        submitted=False,
        budget_usd=str(budget) if budget is not None else None,
        free_routes=[
            dict(route=k, generation_cost_usd="0") for k in ("local_motion", "authorized_footage")
        ],
        spec=dict(**SPEC, quantity=1, input="text"),
        models=[],
        excluded=[],
        excluded_reasons={},
        note="Per-clip estimates use display seconds or example output tokens. Audio settings may vary. "
        "No account access or billing. Only Mini has a one-clip scope. New paid orders are blocked. "
        "If a price is unavailable, keep the brief and use local motion or authorized footage.",
    )
    if not online:
        return result
    docs, catalog, prices = map(ll.public, ll.PUBLIC)
    now = int(time.time())
    result["checked_at"] = now
    for name in MODELS:
        try:
            result["models"].append(row(name, docs, catalog, prices, now, budget))
        except ll.Stop as exc:
            result["excluded"].append(name)
            result["excluded_reasons"][name] = str(exc)
    result["models"].sort(key=lambda m: (Decimal(m["estimate_usd"]), m["model"]))
    return result


def main(argv=None):
    p = ll.Parser(description=__doc__, allow_abbrev=False)
    p.add_argument(
        "--budget-usd", help="Optional comparison ceiling, including zero. Never authorizes spending."
    )
    p.add_argument(
        "--check-price", action="store_true", help="Read three anonymous public sources only."
    )
    try:
        a = p.parse_args(argv)
        budget = None
        if a.budget_usd is not None:
            budget = Decimal(0) if a.budget_usd in ("0", "0.0", "0.00") else ll.usd(a.budget_usd)
        result = compare(a.check_price, budget)
        print(json.dumps(result, indent=2))
        return int(a.check_price and not result["models"])
    except ll.Stop as exc:
        print(exc, "No submission. Keep the brief offline.", file=sys.stderr)
        return 1
    except (Exception, KeyboardInterrupt):
        print(
            "Comparison unavailable. Use --help or run offline. No generation was submitted.",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    sys.exit(main())
