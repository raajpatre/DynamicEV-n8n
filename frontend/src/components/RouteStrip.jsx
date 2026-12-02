// The road from Bengaluru to Mangaluru as a little landscape: the real shape of the route (Deccan plateau,
// the Shiradi Ghat drop, the coast), a sky that follows the trip's clock, charging stops, Plan B,
// problems on the road and the car. Everything comes from the trip returned by n8n.
import { useState } from "react";
import corridor from "../lib/corridor.json";

const W = 1000, L = 44, R = 900, ROAD_Y = 172, GROUND_Y = 150;
// Approximate elevation (m) of each town: ~900 m plateau, then the ghat drops to the coast.
const ELEV = { Bengaluru: 920, Nelamangala: 880, Kunigal: 790, Channarayapatna: 870, Hassan: 950, Sakleshpur: 960,
               Belur: 970, Mudigere: 980, Gundya: 160, Ujire: 120, Uppinangady: 45, "BC Road": 30, Mangaluru: 15 };

const hourOf = (clock) => { const m = /T(\d\d):(\d\d)/.exec(clock || ""); return m ? Number(m[1]) + Number(m[2]) / 60 : 6; };
function sky(h) {
  if (h < 5 || h >= 20) return { top: "#16223d", bottom: "#33456e", night: true };
  if (h < 7) return { top: "#f6b98d", bottom: "#fde7cf" };
  if (h < 17) return { top: "#9fd0ee", bottom: "#e4f2fa" };
  if (h < 19) return { top: "#f0a07a", bottom: "#fbe0c6" };
  return { top: "#4a4f7d", bottom: "#c98f8a" };
}
// Smooth line through points (Catmull-Rom → cubic Bézier).
function smooth(pts) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1] || pts[i], pts[i], pts[i + 1], pts[i + 2] || pts[i + 1]];
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}
function layoutTowns(towns, x) {
  const rowEnds = [-Infinity, -Infinity, -Infinity];
  return towns.map(([name, km], i) => {
    const w = (name.length + String(km).length + 1) * 7.2, cx = x(km);
    const anchor = i === 0 ? "start" : i === towns.length - 1 ? "end" : "middle";
    const left = anchor === "start" ? cx : anchor === "end" ? cx - w : cx - w / 2;
    let row = rowEnds.findIndex((end) => end + 10 < left);
    if (row < 0) row = rowEnds.indexOf(Math.min(...rowEnds));
    rowEnds[row] = left + w;
    return { name, km, cx, anchor, y: ROAD_Y + 36 + row * 17 };
  });
}

function Legend() {
  const item = (svg, text) => <span className="lg"><svg width="20" height="18" viewBox="0 0 20 18" aria-hidden="true">{svg}</svg>{text}</span>;
  return (
    <div className="legend">
      {item(<><rect x="4" y="1" width="12" height="16" rx="5" fill="#fff" stroke="var(--asphalt)" strokeWidth="1.5" /><rect x="4.5" y="1.5" width="11" height="6" rx="4" fill="var(--stone)" /></>, "Charging stop")}
      {item(<rect x="4" y="2" width="12" height="14" rx="5" fill="#fff" stroke="var(--asphalt)" strokeDasharray="2 2" />, "Plan B")}
      {item(<rect x="4" y="2" width="12" height="14" rx="5" fill="var(--stone)" opacity=".55" stroke="var(--asphalt)" strokeDasharray="2 2" />, "Proposed")}
      {item(<><circle cx="10" cy="9" r="6" fill="#fff" stroke="var(--muted)" /><path d="M11 4 7 10h3l-1 4 4-6h-3z" fill="var(--muted)" /></>, "Charger")}
      {item(<circle cx="10" cy="9" r="6" fill="var(--stop)" />, "Problem")}
      {item(<rect x="0" y="6" width="20" height="7" rx="3.5" fill="var(--stop)" opacity=".85" />, "Heavy traffic")}
    </div>
  );
}

export default function RouteStrip({ trip }) {
  const [showKey, setShowKey] = useState(false);
  const routeId = trip?.route_id || "nh75_shiradi";
  const route = corridor.routes.find((r) => r.id === routeId) || corridor.routes[0];
  const total = route.segments[route.segments.length - 1].to_km;
  const x = (km) => L + ((R - L) * Number(km)) / total;
  const yOf = (m) => GROUND_Y - 18 - (m / 1000) * 82;
  const chargers = corridor.chargers.filter((c) => routeId in c.route_km).map((c) => ({ ...c, km: c.route_km[routeId] }));
  const stops = trip?.plan?.stops || [];
  const planned = Object.fromEntries(stops.map((s, i) => [s.charger_id, i]));
  const backups = new Set(stops.map((s) => s.plan_b?.charger_id).filter(Boolean));
  const proposed = new Set((trip?.pending?.proposal?.stops || []).map((s) => s.charger_id));
  const done = new Set(trip?.completed || []);
  const status = {}, heavy = new Set();
  for (const e of trip?.events || []) {
    if (e.kind === "charger") status[e.target] = e;
    if (e.kind === "traffic" && e.value === "heavy") heavy.add(e.target);
  }
  const pos = trip?.plan ? Math.min(trip.position_km || 0, total) : null;
  const arrived = pos != null && pos >= total;
  const townPts = [[route.segments[0].from, 0], ...route.segments.map((s) => [s.to, s.to_km])];
  const towns = layoutTowns(townPts, x);
  // Elevation every 8 km: straight between towns, plus gentle rolling hills (not in the ghat, which is a steady drop).
  const elevAt = (km) => {
    const i = Math.max(0, townPts.findIndex(([, k], j) => j + 1 < townPts.length && km >= k && km <= townPts[j + 1][1]));
    const [[n1, k1], [n2, k2]] = [townPts[i], townPts[Math.min(i + 1, townPts.length - 1)]];
    const e1 = ELEV[n1] ?? 500, e2 = ELEV[n2] ?? 500;
    const base = k2 === k1 ? e1 : e1 + ((km - k1) / (k2 - k1)) * (e2 - e1);
    const inGhat = route.segments.some((g) => g.terrain_factor < 0.9 && km > g.from_km && km < g.to_km);
    return inGhat || base < 200 ? base : base + 45 * Math.sin(km / 11) + 25 * Math.sin(km / 4.7 + 1);
  };
  const ridge = Array.from({ length: Math.floor(total / 8) + 1 }, (_, i) => Math.min(i * 8, total)).map((km) => [x(km), yOf(elevAt(km))]);
  const land = smooth([[0, ridge[0][1]], ...ridge, [x(total), yOf(ELEV.Mangaluru)], [R + 22, GROUND_Y - 6]]);
  // a few trees on the plateau
  const plateauTrees = [18, 52, 96, 128, 160, 205].filter((km) => km < total).map((km) => [x(km), yOf(elevAt(km))]);
  const ghats = route.segments.filter((s) => s.terrain_factor < 0.9);
  const h = hourOf(trip?.clock), s = sky(h);
  const frac = (Math.min(Math.max(h, 5), 20) - 5) / 15;
  const sunX = 60 + frac * 880, sunY = 70 - Math.sin(frac * Math.PI) * 52;

  return (
    <div className="strip">
      <div className="strip-head">
        <span><b>{route.name}</b> · {total} km</span>
        <span className="right">
          {pos != null && <span className="prog">{arrived ? "Arrived" : `km ${Math.round(pos)} of ${total}`}</span>}
          <button className="link" onClick={() => setShowKey(!showKey)} aria-expanded={showKey}>{showKey ? "Hide map key" : "Map key"}</button>
        </span>
      </div>
      <svg className="road" viewBox={`0 0 ${W} 250`} role="img" aria-label="Route from Bengaluru to Mangaluru with charging stops">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={s.top} /><stop offset="1" stopColor={s.bottom} /></linearGradient>
          <linearGradient id="hills" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fb069" /><stop offset="1" stopColor="#4f8a4b" /></linearGradient>
          <linearGradient id="far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a9c9a0" /><stop offset="1" stopColor="#8fb589" /></linearGradient>
          <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5fb4d6" /><stop offset="1" stopColor="#2f7fa8" /></linearGradient>
          <clipPath id="frame"><rect x="0" y="0" width={W} height={GROUND_Y + 6} rx="10" /></clipPath>
        </defs>

        {/* sky, sun or moon, stars: follows the trip's clock */}
        <g clipPath="url(#frame)">
          <rect className="sky" x="0" y="0" width={W} height={GROUND_Y + 6} fill="url(#sky)" />
          {s.night
            ? <>{[[90, 22], [210, 40], [330, 18], [470, 34], [610, 14], [720, 44], [860, 26], [950, 50], [160, 60], [540, 58]].map(([sx, sy]) =>
                <circle key={sx} className="star" cx={sx} cy={sy} r="1.4" fill="#fff" />)}
                <circle cx="880" cy="34" r="12" fill="#f4f1de" /><circle cx="886" cy="30" r="11" fill={s.top} /></>
            : <circle className="sun" cx={sunX} cy={sunY} r="15" fill="#ffd95a" opacity=".9" />}
          <path d={smooth([[0, 92], [160, 78], [330, 86], [520, 74], [690, 80], [800, 70], [900, 100], [1000, 118]]) + ` L${W},${GROUND_Y + 6} L0,${GROUND_Y + 6} Z`}
                fill="url(#far)" opacity={s.night ? 0.35 : 0.7} />
          <path d={`${land} L${W},${GROUND_Y - 6} L${W},${GROUND_Y + 6} L0,${GROUND_Y + 6} Z`} fill="url(#hills)" opacity={s.night ? 0.75 : 1} />
          {plateauTrees.map(([tx, ty]) => (
            <g key={tx}><rect x={tx - 1.5} y={ty + 2} width="3" height="8" fill="#6b4f2e" /><circle cx={tx} cy={ty} r="7" fill="#3f7d44" /></g>
          ))}
          <rect x={R + 20} y={GROUND_Y - 10} width={W - R} height="20" fill="url(#sea)" />
          <path className="waves" d={`M${R + 20} ${GROUND_Y - 8} q6 -4 12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0`} fill="none" stroke="#fff" strokeWidth="1.5" opacity=".7" />
          {ghats.map((g) => {
            const a = x(g.from_km), b = x(g.to_km);
            const trees = Array.from({ length: 9 }, (_, i) => a + 6 + (i * (b - a - 12)) / 8);
            return (
              <g key={g.id}>
                {trees.map((tx, i) => {
                  const ty = yOf(elevAt(g.from_km + ((tx - a) / (b - a)) * (g.to_km - g.from_km))) + 8 + (i % 2) * 6;
                  return <path key={tx} d={`M${tx} ${ty - 14} l6 14 h-12 z`} fill="#2e6b3a" />;
                })}
                <text x={(a + b) / 2} y={yOf(elevAt(g.from_km)) - 16} textAnchor="middle" className="t-ghat">Shiradi Ghat ↘</text>
              </g>
            );
          })}
        </g>

        {/* road */}
        <rect x={L - 10} y={ROAD_Y - 12} width={R - L + 20} height="24" rx="12" fill="var(--asphalt)" />
        {route.segments.filter((sg) => heavy.has(sg.id)).map((sg) => (
          <rect key={sg.id} x={x(sg.from_km)} y={ROAD_Y - 12} width={x(sg.to_km) - x(sg.from_km)} height="24" fill="var(--stop)" opacity=".85" />
        ))}
        <rect className="driven" x={L - 10} y={ROAD_Y - 12} height="24" rx="12" fill="var(--sign)" style={{ width: `${pos > 0 ? x(pos) - L + 10 : 0}px` }} />
        <line x1={L} y1={ROAD_Y} x2={R} y2={ROAD_Y} stroke="#fff" strokeWidth="2" strokeDasharray="12 10" opacity=".75" />

        {towns.map((t) => (
          <g key={t.name}>
            <line x1={t.cx} y1={ROAD_Y + 12} x2={t.cx} y2={t.y - 12} stroke="var(--line)" />
            <text x={t.cx} y={t.y} textAnchor={t.anchor} className="t-town">{t.name} <tspan className="t-muted">{t.km}</tspan></text>
          </g>
        ))}

        {chargers.map((c) => {
          const cx = x(c.km), ev = status[c.id];
          const st = ev ? ev.value : c.default_status;
          const problem = st === "offline" || st === "occupied";
          const top = ROAD_Y - 66;
          let mark;
          if (c.id in planned) {
            const isDone = done.has(c.id);
            mark = (
              <g>
                <rect x={cx - 34} y={top - 26} width="68" height="18" rx="9" fill={isDone ? "var(--ok)" : "var(--asphalt)"} />
                <text x={cx} y={top - 13} textAnchor="middle" className="t-tag">{isDone ? "Charged ✓" : `Stop ${planned[c.id] + 1}`}</text>
                <rect x={cx - 20} y={top} width="40" height="50" rx="16" fill="#fff" stroke="var(--asphalt)" strokeWidth="2" />
                <path d={`M${cx - 19} ${top + 16} V${top + 15} a15 15 0 0 1 15 -14 h8 a15 15 0 0 1 15 14 V${top + 16} Z`} fill={isDone ? "var(--ok)" : "var(--stone)"} />
                <text x={cx} y={top + 33} textAnchor="middle" className="t-kw">{c.power_kw}</text>
                <text x={cx} y={top + 44} textAnchor="middle" className="t-kwu">kW</text>
                <line x1={cx} y1={top + 50} x2={cx} y2={ROAD_Y - 12} stroke="var(--asphalt)" strokeWidth="2" />
              </g>
            );
          } else if (proposed.has(c.id)) {
            mark = (
              <g className="pulse">
                <rect x={cx - 32} y={top - 14} width="64" height="16" rx="8" fill="var(--stone)" />
                <text x={cx} y={top - 2} textAnchor="middle" className="t-tag dark">Proposed</text>
                <rect x={cx - 16} y={top + 8} width="32" height="42" rx="13" fill="var(--stone)" opacity=".55" stroke="var(--asphalt)" strokeWidth="1.5" strokeDasharray="4 3" />
                <line x1={cx} y1={top + 50} x2={cx} y2={ROAD_Y - 12} stroke="var(--asphalt)" strokeDasharray="3 3" />
              </g>
            );
          } else if (backups.has(c.id)) {
            mark = (
              <g>
                <rect x={cx - 24} y={top} width="48" height="15" rx="7.5" fill="#fff" stroke="var(--asphalt)" strokeDasharray="3 2" />
                <text x={cx} y={top + 11} textAnchor="middle" className="t-tag dark">Plan B</text>
                <rect x={cx - 12} y={top + 20} width="24" height="30" rx="10" fill="#fff" stroke="var(--asphalt)" strokeWidth="1.5" strokeDasharray="4 3" />
                <line x1={cx} y1={top + 50} x2={cx} y2={ROAD_Y - 12} stroke="var(--muted)" strokeDasharray="3 3" />
              </g>
            );
          } else {
            mark = (
              <g>
                <circle cx={cx} cy={ROAD_Y - 24} r="8" fill="#fff" stroke="var(--muted)" strokeWidth="1.5" />
                <path d={`M${cx + 1} ${ROAD_Y - 30} l-4 7 h3 l-1 5 l4 -7 h-3 z`} fill="var(--muted)" />
              </g>
            );
          }
          const tagW = st === "offline" ? 62 : 90;
          return (
            <g key={`${c.id}-${c.id in planned ? "p" : proposed.has(c.id) ? "x" : backups.has(c.id) ? "b" : "o"}`} className="mark">
              <title>{`${c.name} (km ${c.km}, ${c.power_kw} kW)${ev ? `: ${ev.value}` : ""}`}</title>
              {mark}
              {problem && (
                <g className="pop">
                  <rect x={cx + 22} y={ROAD_Y - 58} width={tagW} height="18" rx="9" fill={st === "offline" ? "var(--stop)" : "var(--alert)"} />
                  <text x={cx + 22 + tagW / 2} y={ROAD_Y - 45} textAnchor="middle" className="t-pill">⚠ {st === "offline" ? "offline" : `queue ${ev.wait_min}m`}</text>
                </g>
              )}
            </g>
          );
        })}

        <g>
          <line x1={R + 12} y1={ROAD_Y - 12} x2={R + 12} y2={ROAD_Y - 46} stroke="var(--asphalt)" strokeWidth="2" />
          <path className={arrived ? "flag wave" : "flag"} d={`M${R + 12} ${ROAD_Y - 46} h20 l-6 7 l6 7 h-20 Z`} fill={arrived ? "var(--ok)" : "var(--asphalt)"} />
        </g>
        {pos != null && (
          <g className="car" style={{ transform: `translateX(${x(pos)}px)` }}>
            <ellipse cx="0" cy={ROAD_Y + 15} rx="14" ry="3" fill="#000" opacity=".15" />
            <g className="carpill" style={{ transform: `translateX(${Math.max(0, 50 - x(pos)) + Math.min(0, W - 50 - x(pos))}px)` }}>
              <rect x="-42" y={ROAD_Y - 52} width="84" height="22" rx="11" fill="var(--asphalt)" />
              <text x="0" y={ROAD_Y - 37} textAnchor="middle" className="t-tag">🔋 {Math.round(trip.battery_pct)}% · {String(trip.clock || "").slice(-5)}</text>

            </g>
            <circle cx="0" cy={ROAD_Y} r="17" fill="#fff" stroke="var(--sign)" strokeWidth="3" />
            <text x="0" y={ROAD_Y + 6} textAnchor="middle" fontSize="17">🚗</text>
          </g>
        )}
      </svg>
      {showKey && <Legend />}
    </div>
  );
}
