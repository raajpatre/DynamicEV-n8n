import { useCallback, useEffect, useState } from "react";
import { drive, getTrip, sendChat } from "./lib/api.js";
import Chat from "./components/Chat.jsx";
import RouteStrip from "./components/RouteStrip.jsx";
import { Arrived, Decide, Drive, HandedBack, Question, Review, TripForm, Working } from "./components/Panels.jsx";

const newSession = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())).replace(/-/g, "");
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const STAGES = ["Plan", "Review", "Drive", "Arrive"];

export default function App() {
  const [sessionId, setSessionId] = useState(() => load("dyn.session", newSession()));
  const [messages, setMessages] = useState(() => load("dyn.messages", []));
  const [started, setStarted] = useState(() => load("dyn.started", false));
  const [trip, setTrip] = useState(null);
  const [busy, setBusy] = useState("");
  const [working, setWorking] = useState("");          // "plan" | "drive" while the agent runs
  const [error, setError] = useState("");

  useEffect(() => { localStorage.setItem("dyn.session", JSON.stringify(sessionId)); }, [sessionId]);
  useEffect(() => { localStorage.setItem("dyn.messages", JSON.stringify(messages.slice(-60))); }, [messages]);
  useEffect(() => { localStorage.setItem("dyn.started", JSON.stringify(started)); }, [started]);

  const refresh = useCallback(async () => {
    try {
      const t = await getTrip(sessionId);
      setTrip(t?.found ? t : null);
      setError("");
    } catch (e) {
      setError(e.status === 404 ? "Can't reach the trip data: is the \"DynAmic — Web API\" workflow published in n8n?" : e.message);
    }
  }, [sessionId]);
  useEffect(() => { refresh(); }, [refresh]);

  const add = (m) => setMessages((ms) => [...ms, { id: `${Date.now()}-${Math.random()}`, ...m }]);

  const send = async (text, kind = trip?.plan ? "drive" : "plan", auto = false) => {
    add(auto ? { role: "auto", text: "Asked the agent to re-check the plan" } : { role: "user", text });
    setBusy("Thinking…");
    setWorking(kind);
    try {
      const r = await sendChat(sessionId, text);
      add({ role: "agent", text: r?.output ?? r?.text ?? "", steps: r?.steps, executionId: r?.executionId, workflowId: r?.workflowId, gate: r?.gate });
    } catch (e) {
      const quota = /quota|too many requests|rate limit|429|503|unavailable/i.test(e.message);
      add({ role: "error", text: quota ? "The AI model is busy or out of free quota right now. Wait a minute and try again." : `That didn't work: ${e.message}` });
    } finally {
      setBusy(""); setWorking("");
      refresh();
    }
  };

  const onDrive = async (body) => {
    setBusy("Driving…");
    try {
      const r = await drive({ sessionId, ...body });
      add({ role: "road", text: `🚗 ${String(r.message || "").replace(/\s*Go back to the chat.*$/, "")}` });
      await refresh();
      setBusy("");
      if (r.update?.status !== "arrived" || body.event) await send("drive update", "drive", true);
    } catch (e) {
      add({ role: "error", text: `The drive didn't work: ${e.message}` });
    } finally {
      setBusy(""); refresh();
    }
  };

  const reset = () => { setSessionId(newSession()); setMessages([]); setTrip(null); setStarted(false); setError(""); };

  // One phase at a time, each with one obvious next step.
  const lastAgent = [...messages].reverse().find((m) => m.role !== "road" && m.role !== "auto");
  let phase;
  if (working) phase = "working";
  else if (!trip?.plan) phase = lastAgent?.role === "agent" ? "question" : "plan";
  else if (trip.pending) phase = "decide";
  else if (trip.status === "arrived" || (trip.position_km || 0) >= 352) phase = "arrived";
  else if (trip.status === "handed_back") phase = "handed_back";
  else if (!started && !(trip.position_km > 0)) phase = "review";
  else phase = "drive";
  const stage = { plan: 0, question: 0, working: trip?.plan ? 2 : 0, review: 1, decide: 2, drive: 2, handed_back: 2, arrived: 3 }[phase];

  return (
    <div className="app">
      <header className="sign">
        <div><span className="place">Bengaluru</span><span className="arrow">→</span><span className="place">Mangaluru</span>
          <span className="km">EV trip agent</span></div>
        <nav className="stepper" aria-label="Progress">
          {STAGES.map((s, i) => <span key={s} className={i < stage ? "done" : i === stage ? "cur" : ""}>{i < stage ? "✓ " : ""}{s}</span>)}
        </nav>
      </header>

      {error && <div className="banner" key={error}>{error}</div>}

      <main className="grid">
        <div className="main">
          <RouteStrip trip={trip} />
          <div className="phase" key={phase}>
            {phase === "plan" && <TripForm busy={!!busy} onPlan={(t) => send(t, "plan")} />}
            {phase === "question" && <Question text={lastAgent?.text} onRestart={reset} />}
            {phase === "working" && <Working kind={working} />}
            {phase === "review" && <Review trip={trip} busy={!!busy} onStart={() => setStarted(true)} onRestart={reset} />}
            {phase === "drive" && <Drive trip={trip} busy={!!busy} onDrive={onDrive} />}
            {phase === "decide" && <Decide trip={trip} busy={!!busy} onAnswer={(a) => send(a, "drive")} />}
            {phase === "arrived" && <Arrived trip={trip} onRestart={reset} />}
            {phase === "handed_back" && <HandedBack trip={trip} onRestart={reset} />}
          </div>
        </div>
        <Chat messages={messages} busy={busy} onSend={(t) => send(t)} onReset={reset} canReset={messages.length > 0 || !!trip} />
      </main>
    </div>
  );
}
