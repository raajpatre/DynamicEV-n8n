// The road from Bengaluru to Mangaluru: towns, ghat section, chargers, planned stops, Plan B,
// problems on the road and the car. Everything comes from the trip returned by n8n.
import corridor from "../lib/corridor.json";

const W = 1000, L = 40, R = 960;

export default function RouteStrip({ trip }) {
  const routeId = trip?.route_id || "nh75_shiradi";
  const route = corridor.routes.find((r) => r.id === routeId) || corridor.routes[0];
  const total = route.segments[route.segments.length - 1].to_km;
  const x = (km) => L + ((R - L) * Number(km)) / total;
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
  const pos = trip?.plan ? trip.position_km || 0 : null;
  const towns = [[route.segments[0].from, 0], ...route.segments.map((s) => [s.to, s.to_km])];

  return (
    <div className="strip">
      <svg viewBox={`0 0 ${W} 160`} role="img" aria-label="Route from Bengaluru to Mangaluru with charging stops">
        {route.segments.map((s) => (
          <g key={s.id}>
            {s.terrain_factor < 0.9 && (
              <>
                <rect x={x(s.from_km)} y="62" width={x(s.to_km) - x(s.from_km)} height="40" fill="var(--ghat)" />
                <text x={(x(s.from_km) + x(s.to_km)) / 2} y="114" textAnchor="middle" className="t-ghat">ghat section</text>
              </>
            )}
          </g>
        ))}
        <rect x={L} y="72" width={R - L} height="20" rx="10" fill="var(--asphalt)" />
        {route.segments.filter((s) => heavy.has(s.id)).map((s) => (
          <rect key={s.id} x={x(s.from_km)} y="72" width={x(s.to_km) - x(s.from_km)} height="20" fill="var(--stop)" opacity=".75" />
        ))}
        {pos > 0 && <rect x={L} y="72" width={x(pos) - L} height="20" rx="10" fill="var(--sign)" />}
        <line x1={L + 10} y1="82" x2={R - 10} y2="82" stroke="#fff" strokeWidth="2" strokeDasharray="10 9" opacity=".75" />
        {towns.map(([name, km], k) => {
          const y = k % 2 === 0 ? 136 : 152;
          return (
            <g key={name}>
              <line x1={x(km)} y1="92" x2={x(km)} y2={y - 12} stroke="var(--line)" />
              <text x={x(km)} y={y} textAnchor={km === 0 ? "start" : km === total ? "end" : "middle"} className="t-town">
                {name} <tspan className="t-muted">{km}</tspan>
              </text>
            </g>
          );
        })}
        {chargers.map((c) => {
          const cx = x(c.km), ev = status[c.id];
          const st = ev ? ev.value : c.default_status;
          let mark;
          if (c.id in planned) {
            const fill = done.has(c.id) ? "var(--ok)" : "var(--stone)";
            mark = (
              <g>
                <rect x={cx - 14} y="22" width="28" height="38" rx="12" fill="#fff" stroke="var(--asphalt)" strokeWidth="2" />
                <rect x={cx - 13} y="23" width="26" height="13" rx="11" fill={fill} />
                <line x1={cx} y1="60" x2={cx} y2="72" stroke="var(--asphalt)" strokeWidth="2" />
                <text x={cx} y="16" textAnchor="middle" className="t-label">{done.has(c.id) ? "charged" : `Stop ${planned[c.id] + 1}`}</text>
                <text x={cx} y="53" textAnchor="middle" className="t-kw">{c.power_kw}kW</text>
              </g>
            );
          } else if (proposed.has(c.id)) {
            mark = (
              <g className="pulse">
                <rect x={cx - 12} y="30" width="24" height="30" rx="10" fill="var(--stone)" opacity=".45" stroke="var(--asphalt)" strokeDasharray="3 2" />
                <text x={cx} y="24" textAnchor="middle" className="t-label">Proposed</text>
                <line x1={cx} y1="60" x2={cx} y2="72" stroke="var(--asphalt)" />
              </g>
            );
          } else if (backups.has(c.id)) {
            mark = (
              <g>
                <rect x={cx - 9} y="38" width="18" height="24" rx="8" fill="#fff" stroke="var(--asphalt)" strokeDasharray="3 2" />
                <text x={cx} y="33" textAnchor="middle" className="t-muted">Plan B</text>
                <line x1={cx} y1="62" x2={cx} y2="72" stroke="var(--muted)" />
              </g>
            );
          } else mark = <circle cx={cx} cy="62" r="4" fill="var(--muted)" />;
          const problem = st === "offline" || st === "occupied";
          return (
            <g key={c.id}>
              <title>{`${c.name} (km ${c.km}, ${c.power_kw} kW)${ev ? `: ${ev.value}` : ""}`}</title>
              {mark}
              {problem && (
                <g>
                  <circle cx={cx + 14} cy="26" r="8" fill={st === "offline" ? "var(--stop)" : "var(--alert)"} />
                  <text x={cx + 14} y="30" textAnchor="middle" className="t-bang">!</text>
                  <text x={cx + 25} y="30" className="t-problem" fill={st === "offline" ? "var(--stop)" : "var(--alert)"}>
                    {st === "offline" ? "offline" : `queue ${ev.wait_min} min`}
                  </text>
                </g>
              )}
            </g>
          );
        })}
        {pos != null && (
          <g className="car" style={{ transform: `translateX(${x(pos)}px)` }}>
            <circle cx="0" cy="82" r="14" fill="#fff" stroke="var(--sign)" strokeWidth="3" />
            <text x="0" y="87" textAnchor="middle" fontSize="15">🚗</text>
          </g>
        )}
      </svg>
      <div className="legend">
        Yellow milestone: planned stop · dashed: Plan B · faded: proposed change · ! problem reported ·
        green road: driven so far · red road: heavy traffic
      </div>
    </div>
  );
}
