// Workflow "DynAmic — Agent", node "Output filter". Last node before the chat reply.
// 1. The agent must never call a stop "safe": rewrite any such wording, as the Python app does.
// 2. Also return the tools the agent used and this run's id, so the React app can show the steps
//    and link straight to this execution in n8n. (n8n's own chat window only shows "output".)
const rules = [[/\bunsafe\b/gi, "high-risk"], [/\bsafety\b/gi, "margin"], [/\bsafely\b/gi, "with margin"],
  [/\bsafer\b/gi, "lower-risk"], [/\bsafest\b/gi, "lowest-risk"], [/\bsafe\b/gi, "within limits"], [/safe/gi, "sound"]];
const j = $input.first().json;
let text = String(j.output ?? "");
for (const [re, rep] of rules) text = text.replace(re, rep);

// Tool calls, if "Return Intermediate Steps" is on in the AI Agent's options.
const unwrap = (o) => {
  if (typeof o === "string") { try { o = JSON.parse(o); } catch (e) { return o; } }
  if (Array.isArray(o)) o = o[0];
  if (o && o.json) o = o.json;
  if (o && o.response !== undefined) o = o.response;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch (e) { return o; } }
  if (Array.isArray(o)) o = o[0];
  return o && o.result !== undefined ? o.result : o;
};
const steps = (j.intermediateSteps || []).map((s) => ({ tool: s.action?.tool, input: s.action?.toolInput, result: unwrap(s.observation) }));
let gate = null;
try { gate = $('Approval gate').first().json.route; } catch (e) { /* no approval gate in this workflow */ }
return [{ json: { output: text, steps, gate, executionId: $execution.id, workflowId: $workflow.id } }];
