// Workflow "DynAmic — Agent", node "Approval gate".
// Runs BEFORE the AI. If a change is waiting for approval and the driver typed yes/no,
// the decision is handled here in plain code, so the AI can never approve a change by itself.
const chat = $('When chat message received').first().json;
const trip = $('Get trip').all().map((i) => i.json).find((r) => r && r.session_id);
const text = String(chat.chatInput || "").trim().toLowerCase();
const hasPending = !!(trip && trip.pending);

let route = "agent";
if (hasPending && /^(yes|y|yeah|yep|ok|okay|approve|approved|go ahead|do it|sure)\b/.test(text)) route = "approve";
else if (hasPending && /^(no|n|nope|reject|rejected|don'?t|keep)\b/.test(text)) route = "reject";

return [{ json: { sessionId: chat.sessionId, chatInput: chat.chatInput, route, hasPending } }];
