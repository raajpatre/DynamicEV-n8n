// Workflow "DynAmic — Agent", node "Output filter". Last node before the chat reply.
// The agent must never call a stop "safe": rewrite any such wording, as the Python app does.
const rules = [[/\bunsafe\b/gi, "high-risk"], [/\bsafety\b/gi, "margin"], [/\bsafely\b/gi, "with margin"],
  [/\bsafer\b/gi, "lower-risk"], [/\bsafest\b/gi, "lowest-risk"], [/\bsafe\b/gi, "within limits"], [/safe/gi, "sound"]];
let text = String($input.first().json.output ?? "");
for (const [re, rep] of rules) text = text.replace(re, rep);
return [{ json: { output: text } }];
