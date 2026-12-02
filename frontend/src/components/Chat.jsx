import { useEffect, useRef, useState } from "react";
import { hm, narrateStep } from "../lib/narrate.js";
import { runUrl } from "../lib/config.js";

const STARTERS = [
  { label: "Nexon, 90%, 6 am", text: "Plan my trip: Tata Nexon, 90%, leaving 5 Dec 6am" },
  { label: "Nexon, 40%, 6 am (weak stop)", text: "Plan my trip: Tata Nexon, 40%, leaving 5 Dec 6am" },
  { label: "BE 6, 80%, evening, comfort", text: "Plan my trip: Mahindra BE 6, 80%, leaving 5 Dec 6:30pm. I prefer comfortable, well-lit stops." },
  { label: "Unknown car", text: "Plan my trip in a Tesla Roadster, 80%, 6am" },
];

// Light formatting for the agent's replies: paragraphs, bullet lines and **bold**.
function Rich({ text }) {
  return String(text || "").split(/\n{2,}/).map((para, i) => (
    <p key={i}>
      {para.split("\n").map((line, j) => (
        <span key={j} className={/^\s*[-*•]\s/.test(line) ? "bullet" : ""}>
          {line.replace(/^\s*[-*•]\s/, "").split(/(\*\*[^*]+\*\*)/).map((part, k) =>
            part.startsWith("**") ? <b key={k}>{part.slice(2, -2)}</b> : part)}
          {j < para.split("\n").length - 1 && <br />}
        </span>
      ))}
    </p>
  ));
}

function Steps({ steps }) {
  const [open, setOpen] = useState(false);
  if (!steps?.length) return null;
  return (
    <div className="steps">
      <button className="link" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Hide" : "Show"} what the agent did ({steps.length} tool call{steps.length === 1 ? "" : "s"})
      </button>
      {open && (
        <ol>
          {steps.map((s, i) => {
            const n = narrateStep(s);
            return (
              <li key={i} className={n.tone}>
                <span className="tool">{s.tool}</span> {n.title}
                {n.detail && <span className="d">: {n.detail}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function ApprovalCard({ trip, busy, onSend }) {
  const p = trip?.pending;
  if (!p) return null;
  const cur = trip.plan || {};
  const next = p.proposal || {};
  const stopsText = (stops) => (stops || []).filter((s) => s.km >= (trip.position_km || 0)).map((s) => `${s.name} (km ${s.km})`).join(", ") || "no more stops";
  return (
    <div className="decide">
      <div className="q">{p.kind === "plan_b" ? `Switch ${p.from} to ${p.to}?` : "Re-plan the rest of the trip?"}</div>
      <div className="why">What happened: {p.reason}</div>
      <div className="cmp">
        <div><div className="h">Current plan</div><b>{stopsText(cur.stops)}</b><div>Arrive {hm(cur.arrival_time)} with {Math.round(cur.arrival_pct ?? 0)}%</div></div>
        <div><div className="h">With this change</div><b>{stopsText(next.stops)}</b><div>Arrive {hm(next.arrival_time)} with {Math.round(next.arrival_pct ?? 0)}%</div></div>
      </div>
      <div className="row">
        <button className="primary" disabled={busy} onClick={() => onSend("yes")}>Yes, make the change</button>
        <button disabled={busy} onClick={() => onSend("no")}>No, keep the current plan</button>
      </div>
      <div className="fine">These buttons send "yes" or "no" in the chat. n8n's approval gate, not the AI, applies the change.</div>
    </div>
  );
}

export default function Chat({ messages, busy, trip, onSend, onReset }) {
  const [draft, setDraft] = useState("");
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, busy, trip?.pending]);
  const submit = (e) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    onSend(draft.trim());
    setDraft("");
  };
  return (
    <section className="chat" aria-label="Chat with the agent">
      <div className="chat-head">
        <span>Chat with the agent</span>
        <button onClick={onReset} disabled={!!busy || !messages.length} title="Start over with a fresh trip">New trip</button>
      </div>
      <div className="msgs">
        {!messages.length && (
          <div className="empty">
            <p>Tell the agent about your trip, or pick one:</p>
            <div className="chips">
              {STARTERS.map((s) => <button key={s.label} onClick={() => onSend(s.text)} disabled={busy}>{s.label}</button>)}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            {m.role === "agent" ? (
              <>
                {m.gate === "approve" && <div className="gate">Change applied by n8n's approval gate (plain nodes, not the AI)</div>}
                {m.gate === "reject" && <div className="gate">Change discarded by n8n's approval gate</div>}
                <Rich text={m.text} />
                <Steps steps={m.steps} />
                {m.executionId && (
                  <a className="runlink" href={runUrl(m.workflowId, m.executionId)} target="_blank" rel="noreferrer">
                    Open this run in n8n (#{m.executionId})
                  </a>
                )}
              </>
            ) : <Rich text={m.text} />}
          </div>
        ))}
        {busy && <div className="msg agent thinking"><span className="dots"><i /><i /><i /></span> {busy}</div>}
        <ApprovalCard trip={trip} busy={!!busy} onSend={onSend} />
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message the agent, e.g. drive update"
               aria-label="Message the agent" disabled={!!busy} />
        <button className="primary" disabled={!!busy || !draft.trim()}>Send</button>
      </form>
    </section>
  );
}
