import { useEffect, useRef, useState } from "react";
import { narrateStep } from "../lib/narrate.js";
import { runUrl } from "../lib/config.js";

// Light formatting for the agent's replies: paragraphs, bullet lines and **bold**.
function Rich({ text }) {
  return String(text || "").split(/\n{2,}/).map((para, i) => (
    <p key={i}>
      {para.split("\n").map((line, j, all) => (
        <span key={j} className={/^\s*[-*•]\s/.test(line) ? "bullet" : ""}>
          {line.replace(/^\s*[-*•]\s/, "").split(/(\*\*[^*]+\*\*)/).map((part, k) =>
            part.startsWith("**") ? <b key={k}>{part.slice(2, -2)}</b> : part)}
          {j < all.length - 1 && <br />}
        </span>
      ))}
    </p>
  ));
}

function AgentMessage({ m }) {
  const [more, setMore] = useState(false);
  const [how, setHow] = useState(false);
  const long = String(m.text || "").length > 220;
  return (
    <div className="msg agent">
      {m.gate === "approve" && <div className="gate">✓ Your OK was applied by the workflow</div>}
      {m.gate === "reject" && <div className="gate">Kept your plan</div>}
      <div className={long && !more ? "clamp" : ""}><Rich text={m.text} /></div>
      <div className="msg-actions">
        {long && <button className="link" onClick={() => setMore(!more)}>{more ? "Show less" : "Show more"}</button>}
        {m.steps?.length > 0 && <button className="link" onClick={() => setHow(!how)} aria-expanded={how}>How did it decide?</button>}
      </div>
      {how && (
        <div className="steps">
          <ol>
            {m.steps.map((s, i) => {
              const n = narrateStep(s);
              return <li key={i} className={n.tone}>{n.title}{n.detail && <span className="d">: {n.detail}</span>}</li>;
            })}
          </ol>
          {m.executionId && <a className="runlink" href={runUrl(m.workflowId, m.executionId)} target="_blank" rel="noreferrer">See this run in n8n (#{m.executionId})</a>}
        </div>
      )}
    </div>
  );
}

export default function Chat({ messages, busy, onSend, onReset, canReset }) {
  const [draft, setDraft] = useState("");
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, busy]);
  const submit = (e) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    onSend(draft.trim());
    setDraft("");
  };
  return (
    <section className="chat" aria-label="Talk to the agent">
      <div className="chat-head">
        <span>Talk to the agent</span>
        <button onClick={onReset} disabled={!!busy || !canReset} title="Start over with a fresh trip">New trip</button>
      </div>
      <div className="msgs">
        {!messages.length && (
          <div className="empty">
            <p>This is the AI agent planning your trip. Use the form, or just type, for example:</p>
            <p className="eg">"Tata Nexon, 60%, leaving at 9 pm"</p>
            <p>You can also ask it questions later, like "why this stop?"</p>
          </div>
        )}
        {messages.map((m) => (m.role === "agent" ? <AgentMessage key={m.id} m={m} /> : <div key={m.id} className={`msg ${m.role}`}><Rich text={m.text} /></div>))}
        {busy && <div className="msg agent thinking"><span className="dots"><i /><i /><i /></span> {busy}</div>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask or answer the agent…"
               aria-label="Message the agent" disabled={!!busy} />
        <button className="primary" disabled={!!busy || !draft.trim()}>Send</button>
      </form>
    </section>
  );
}
