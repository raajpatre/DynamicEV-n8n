// The three n8n endpoints the app uses. In development they go through the Vite proxy at /n8n.
import { CHAT_WEBHOOK_ID } from "./config.js";

async function call(url, options = {}) {
  let res;
  try {
    res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  } catch (e) {
    throw new Error("Can't reach n8n. Is it running at the address in frontend/.env?");
  }
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
  if (!res.ok) {
    const msg = (body && (body.message || body.error?.message || body.error)) || text || res.statusText;
    const err = new Error(String(msg));
    err.status = res.status;
    throw err;
  }
  return Array.isArray(body) ? body[0] : body;
}

// Agent workflow, through its Chat Trigger. live=true uses the test URL, so the canvas animates in n8n.
export function sendChat(sessionId, chatInput, live) {
  return call(`/n8n/${live ? "webhook-test" : "webhook"}/${CHAT_WEBHOOK_ID}/chat`, {
    method: "POST", body: JSON.stringify({ action: "sendMessage", sessionId, chatInput }),
  });
}

// Web API workflow: the trip as stored in the Data Tables.
export const getTrip = (sessionId) => call(`/n8n/webhook/dynamic/trip?sessionId=${encodeURIComponent(sessionId)}`);

// Web API workflow: move the car and/or cause a problem on the road.
export const drive = (body) => call("/n8n/webhook/dynamic/drive", { method: "POST", body: JSON.stringify(body) });
