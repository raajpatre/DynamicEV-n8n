// Workflow "DynAmic — Agent", node "Tell agent: rejected".
const gate = $('Approval gate').first().json;
const r = $('Discard change').first().json.result;
return [{ json: { sessionId: gate.sessionId,
  chatInput: `[Driver rejected the proposed change (${r.rejected}${r.from ? `: ${r.from} -> ${r.to}` : ""}).] ${r.next || ""}` } }];
