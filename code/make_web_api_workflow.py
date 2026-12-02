"""Builds workflows/DynAmic — Web API.json, the small workflow the React app talks to.

It reuses the Data Table nodes from your own "DynAmic — Drive simulator" export, so the table ids match your
n8n and the file imports without re-selecting tables. Run after `node code/build.mjs`:

    python3 code/make_web_api_workflow.py
"""
import copy
import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sim = json.loads((ROOT / "workflows" / "DynAmic — Drive simulator.json").read_text())
by_name = {n["name"]: n for n in sim["nodes"]}


def code(rel):
    return (ROOT / "code" / "n8n" / rel).read_text()


def node(name, ntype, version, pos, params, **extra):
    return {"parameters": params, "type": ntype, "typeVersion": version, "position": pos,
            "id": str(uuid.uuid4()), "name": name, **extra}


def clone(src, name, pos, **changes):
    n = copy.deepcopy(by_name[src])
    n.update(id=str(uuid.uuid4()), name=name, position=pos)
    n.pop("webhookId", None)
    n["parameters"].update(changes)
    return n


def webhook(name, method, path, pos):
    return node(name, "n8n-nodes-base.webhook", 2, pos,
                {"httpMethod": method, "path": path, "responseMode": "responseNode",
                 "options": {"allowedOrigins": "*"}}, webhookId=str(uuid.uuid4()))


def respond(name, pos, body_expr):
    return node(name, "n8n-nodes-base.respondToWebhook", 1.1, pos,
                {"respondWith": "json", "responseBody": "={{ JSON.stringify(" + body_expr + ") }}", "options": {}})


trips_table = by_name["Get all trips"]["parameters"]["dataTableId"]
events_table = by_name["road_events"]["parameters"]["dataTableId"]

nodes = [
    # --- GET /webhook/dynamic/trip?sessionId=...  → the trip and its road events, as JSON
    webhook("Trip webhook", "GET", "dynamic/trip", [0, 0]),
    node("Get trip (API)", "n8n-nodes-base.dataTable", 1.1, [220, 0],
         {"operation": "get", "dataTableId": trips_table, "matchType": "allConditions",
          "filters": {"conditions": [{"keyName": "session_id", "keyValue": "={{ $json.query.sessionId }}"}]}},
         alwaysOutputData=True, executeOnce=True),
    node("Get road events (API)", "n8n-nodes-base.dataTable", 1.1, [440, 0],
         {"operation": "get", "dataTableId": events_table, "matchType": "allConditions",
          "filters": {"conditions": [{"keyName": "session_id",
                                      "keyValue": "={{ $('Trip webhook').first().json.query.sessionId }}"}]}},
         alwaysOutputData=True, executeOnce=True),
    node("Trip state", "n8n-nodes-base.code", 2, [660, 0], {"jsCode": code("web-api/trip_state.js")}),
    respond("Respond with trip", [880, 0], "$json"),

    # --- POST /webhook/dynamic/drive  → move the car and/or inject a road event (same code as the form)
    webhook("Drive webhook", "POST", "dynamic/drive", [0, 300]),
    clone("Get all trips", "Get all trips", [220, 300]),
    node("Move car and build event", "n8n-nodes-base.code", 2, [440, 300], {"jsCode": code("simulator/move_car.js")}),
    clone("Update trip", "Update trip", [660, 300]),
    clone("If", "Event?", [880, 300]),
    clone("road_events", "Insert road event", [1100, 220]),
    respond("Respond with drive result", [1320, 300], "$('Move car and build event').first().json"),
]
nodes.append(node("About this workflow", "n8n-nodes-base.stickyNote", 1, [-40, -260], {
    "content": "## DynAmic — Web API\nUsed by the React app (frontend/).\n\n**GET /webhook/dynamic/trip?sessionId=…** "
               "returns the trip (plan, position, pending change) and road events.\n\n**POST /webhook/dynamic/drive** "
               "moves the car and/or injects a road event, using the same code as the Drive simulator form.",
    "height": 220, "width": 520}))

c = lambda a, b, i=0: (a, b, i)
links = [c("Trip webhook", "Get trip (API)"), c("Get trip (API)", "Get road events (API)"),
         c("Get road events (API)", "Trip state"), c("Trip state", "Respond with trip"),
         c("Drive webhook", "Get all trips"), c("Get all trips", "Move car and build event"),
         c("Move car and build event", "Update trip"), c("Update trip", "Event?"),
         c("Event?", "Insert road event", 0), c("Event?", "Respond with drive result", 1),
         c("Insert road event", "Respond with drive result")]
connections = {}
for src, dst, out in links:
    outs = connections.setdefault(src, {"main": []})["main"]
    while len(outs) <= out:
        outs.append([])
    outs[out].append({"node": dst, "type": "main", "index": 0})

wf = {"name": "DynAmic — Web API", "nodes": nodes, "connections": connections, "pinData": {},
      "settings": {"executionOrder": "v1"}, "active": False, "tags": []}
out = ROOT / "workflows" / "DynAmic — Web API.json"
out.write_text(json.dumps(wf, indent=2, ensure_ascii=False))
print("wrote", out.relative_to(ROOT))
