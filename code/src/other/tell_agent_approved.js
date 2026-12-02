// Workflow "DynAmic — Agent", node "Tell agent: approved". Rewrites the driver's "yes" into
// an instruction for the AI, including what was applied.
const gate = $('Approval gate').first().json;
const r = $('Apply change').first().json.result;   // the Tools workflow returns { result }
const what = r.from ? `switched ${r.from} to ${r.to}` : "re-planned the rest of the trip";
return [{ json: { sessionId: gate.sessionId,
  chatInput: `[Driver approved the change. It has been applied: ${what}; new arrival ${r.arrival_time} with ${r.arrival_pct}%.] ` +
             "Call run_checks on the updated plan and give the driver a short summary." } }];
