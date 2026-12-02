import { useCallback, useEffect, useState } from "react";
import { drive, getTrip, sendChat } from "./lib/api.js";
import { agentUrl } from "./lib/config.js";
import { STATUS_TEXT, hm } from "./lib/narrate.js";
import Chat from "./components/Chat.jsx";
import RouteStrip from "./components/RouteStrip.jsx";
import { DriveControls, OnTheRoad, Stops } from "./components/Trip.jsx";

const newSession = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())).replace(/-/g, "");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const STAGES = ["Trip details", "Agent plans", "Your OK", "Drive", "Arrive"];

function stageOf(trip) {
  if (!trip?.plan) return 0;
  if (trip.status === "arrived") return 4;
  if (trip.pending) return 2;
  if ((trip.position_km || 0) > 0) return 3;
  return trip.status === "ready" ? 3 : 1;
}

export default function App() {
  const [sessionId, setSessionId] = useState(() => load("dyn.session", newSession()));
  const [messages, setMessages] = useState(() => load("dyn.messages", []));
  const [trip, setTrip] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [live, setLive] = useState(() => load("dyn.live", false));
  const [autoUpdate, setAutoUpdate] = useState(true);

  useEffect(() => { localStorage.setItem("dyn.session", JSON.stringify(sessionId)); }, [sessionId]);
  useEffect(() => { localStorage.setItem("dyn.messages", JSON.stringify(messages.slice(-60))); }, [messages]);
  useEffect(() => { localStorage.setItem("dyn.live", JSON.stringify(live)); }, [live]);

  const refresh = useCallback(async () => {
    try {
      const t = await getTrip(sessionId);
      setTrip(t?.found ? t : null);
    } catch (e) {
      setError(e.status === 404 ? "The \"DynAmic — Web API\" workflow isn't published yet (see Phase 8 of the guide)." : e.message);
    }
  }, [sessionId]);
  useEffect(() => { refresh(); }, [refresh]);

  const add = (m) => setMessages((ms) => [...ms, { id: `${Date.now()}-${Math.random()}`, ...m }]);

  const send = async (text) => {
    setError("");
    add({ role: "user", text });
    setBusy(live ? "Working… watch it run in your n8n tab" : "The agent is working (the free model tier can take 20–40 s)…");
    try {
      const r = await sendChat(sessionId, text, live);
      add({ role: "agent", text: r?.output ?? r?.text ?? JSON.stringify(r), steps: r?.steps, executionId: r?.executionId, workflowId: r?.workflowId, gate: r?.gate });
    } catch (e) {
      const hint = e.status === 404
        ? live ? " In n8n, open DynAmic — Agent and click Execute workflow first, then send again."
               : " Is DynAmic — Agent published, with the chat made public (Phase 8)?"
        : "";
      add({ role: "error", text: `That didn't work: ${e.message}.${hint}` });
    } finally {
      setBusy("");
      refresh();
    }
  };

  const onDrive = async (body) => {
    setError("");
    setBusy("Moving the car…");
    try {
      const r = await drive({ sessionId, ...body });
      add({ role: "road", text: `🚗 ${String(r.message || "").replace(/\s*Go back to the chat.*$/, "")}` });
      setBusy("");
      await refresh();
      if (autoUpdate && r.update?.status !== "arrived") await send("drive update");
    } catch (e) {
      add({ role: "error", text: `The drive didn't work: ${e.message}` });
    } finally {
      setBusy("");
      refresh();
    }
  };

  const reset = () => { setSessionId(newSession()); setMessages([]); setTrip(null); setError(""); };
  const stage = stageOf(trip);
  const [head, body] = STATUS_TEXT[trip?.status] || STATUS_TEXT.undefined;
  const okNeeded = (trip?.replan_count || 0) > 0 || !!trip?.pending;

  return (
    <div className="app">
      <header className="sign">
        <div><span className="place">Bengaluru</span><span className="arrow">→</span><span className="place">Mangaluru</span>
          <span className="km">352 km via NH75</span></div>
        <div className="meta">{trip?.car ? `${trip.car.name} · ${hm(trip.clock)} · ${Math.round(trip.battery_pct)}%` : "AI trip agent running in n8n"}</div>
      </header>

      <div className="toolbar">
        <label className="check" title="Uses n8n's test URL, so the Agent canvas lights up node by node">
          <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
          Watch it live in n8n
        </label>
        {live && <span className="hint">Before each message: in n8n, open <a href={agentUrl()} target="_blank" rel="noreferrer">DynAmic — Agent</a> and click <b>Execute workflow</b>.</span>}
        <span className="spacer" />
        <button onClick={reset} disabled={!!busy}>New trip</button>
      </div>

      {error && <div className="banner" key={error}>{error}</div>}

      <div className={`now ${trip?.pending ? "wait" : trip?.status === "handed_back" ? "bad" : ""}`}>
        <div className="head" key={head}>{head}</div>
        <div className="body" key={body}>{body}</div>
        <div className="stepper">
          {STAGES.map((s, i) => (
            <div key={s} className={`st ${i < stage ? "done" : i === stage ? "cur" : ""} ${i === 2 && stage > 2 && !okNeeded ? "skip" : ""}`}>
              {i + 1}. {i === 2 && stage > 2 && !okNeeded ? "Your OK (not needed)" : s}
            </div>
          ))}
        </div>
      </div>

      <main className="grid">
        <Chat messages={messages} busy={busy} trip={trip} onSend={send} />
        <div className="side">
          <RouteStrip trip={trip} />
          <DriveControls trip={trip} busy={!!busy} onDrive={onDrive} autoUpdate={autoUpdate} setAutoUpdate={setAutoUpdate} />
          <OnTheRoad trip={trip} />
          <Stops trip={trip} />
        </div>
      </main>
    </div>
  );
}
