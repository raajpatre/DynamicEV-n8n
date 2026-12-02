"""Dump plans from the Python app's core so the JS port can be checked against them.
Run from this folder:  ../DynamicEV-combined/.venv/bin/python code/test/python_fixtures.py ../DynamicEV-combined"""
import itertools, json, sys
sys.path.insert(0, sys.argv[1])
from dynamic import core
from dynamic.agent import tools as T
from dynamic.tools import World

cars = {c["id"]: c for c in json.load(open(f"{sys.argv[1]}/data/cars.json"))["cars"]}
state = {"world": World().to_dict(), "inputs": {"origin": "Bengaluru", "destination": "Mangaluru"}}
out = []
for car, pct, dep, mode, rid, cf in itertools.product(cars, [20, 40, 60, 80, 100], ["2026-12-05T06:00", "2026-12-05T13:00",
        "2026-12-05T18:30", "2026-12-05T23:00"], ["fastest", "comfort"], ["nh75_shiradi", "charmadi"], [1.0, 1.3]):
    route = T.route_with_chargers(state, rid)
    p = core.plan_stops(cars[car], pct, route, dep, mode, consumption_factor=cf)
    out.append({"car": car, "pct": pct, "dep": dep, "mode": mode, "route": rid, "cf": cf, "plan": p})
json.dump(out, open("code/test/python_plans.json", "w"), default=str)
c = core.score_reliability({"power_kw": 25}, None, {"rating": 3.6, "count": 8, "recent_failures": 2})
n = core.score_night_confidence({"place": {"lit": True, "staffed": False}, "hours": [7, 21]}, "2026-12-05T22:10")
json.dump({"rel": c, "night": n}, open("code/test/python_scores.json", "w"))
print(len(out), "plans")
