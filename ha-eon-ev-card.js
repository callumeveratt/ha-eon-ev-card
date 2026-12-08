/*
 * E.ON Next EV card: draws the car on the drive, plugged into its charger,
 * and animates it from the E.ON Next Home integration's entities.
 *
 * No build step and no dependencies. The SVG is built once; updates only change
 * attributes, text and classes, so running animations are never restarted.
 */
const EON_CARD_VERSION = "0.3.0";

// Role -> [domain, entity names the integration has used]. Matched on the end of
// the friendly name, then of the entity id, so older installs are found too.
const ROLES = {
  online: ["binary_sensor", ["Charger Online", "Charger Connected"]],
  scheduled: ["binary_sensor", ["Smart Charging Scheduled"]],
  slotActive: ["binary_sensor", ["Smart Charge Slot Active"]],
  late: ["binary_sensor", ["Smart Charge Plan Late"]],
  noPlan: ["binary_sensor", ["Smart Charge No Plan"]],
  linkProblem: ["binary_sensor", ["Vehicle Link Problem"]],
  state: ["sensor", ["Smart Charge State"]],
  windowStart: ["sensor", ["Smart Charge Window Start"]],
  plannedCost: ["sensor", ["Smart Charge Planned Cost"]],
  lastSession: ["sensor", ["Last Charging Session"]],
  power: ["sensor", ["Charger Max Power"]],
  capacity: ["sensor", ["Battery Capacity"]],
  vehicle: ["sensor", ["Vehicle"]],
  battery: ["sensor", ["Battery Level"]],
  boost: ["switch", ["Boost Charge"]],
  smart: ["switch", ["Smart Charging"]],
  target: ["number", ["Target Charge"]],
  readyBy: ["time", ["Ready By"]],
};

const PAINTS = {
  silver: "#b9c1c9",
  white: "#e9ecef",
  black: "#23262b",
  grey: "#6d757e",
  blue: "#24518f",
  red: "#a4262c",
  green: "#2f5a4a",
};

const PLUGGED_STATES = ["smart_control_capable", "smart_control_in_progress", "boosting"];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_");
const num = (v) => (v === null || v === undefined || v === "" || isNaN(v) ? null : Number(v));
const hhmm = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dayMonth = (d) => d.toLocaleDateString([], { day: "numeric", month: "short" });
// When a reading was taken. E.ON's can be hours or days old, so say which day.
const readingTime = (value, now) => {
  const at = new Date(value ?? NaN);
  if (isNaN(at)) return "last reported";
  return at.toDateString() === now.toDateString()
    ? `at ${hhmm(at)}`
    : `${dayMonth(at).replace(/ /g, "\u00a0")}, ${hhmm(at)}`;
};

function countdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor(s / 60) % 60).padStart(2, "0");
  return `${h}:${m}:${String(s % 60).padStart(2, "0")}`;
}

function findEntities(hass, config) {
  const registry = Object.values(hass.entities || {}).filter(
    (e) => e.platform === "eon_next_home" && (!config.device || e.device_id === config.device),
  );
  const found = {};
  for (const [role, [domain, names]] of Object.entries(ROLES)) {
    const inDomain = registry
      .map((e) => e.entity_id)
      .filter((id) => id.startsWith(`${domain}.`) && hass.states[id]);
    found[role] =
      inDomain.find((id) =>
        names.some((n) => (hass.states[id].attributes.friendly_name || "").endsWith(n)),
      ) || inDomain.find((id) => names.some((n) => id.endsWith(`_${slug(n)}`)));
  }
  return { ...found, ...(config.entities || {}) };
}

/* Everything the card shows, worked out from entity states. Pure, so it is easy
 * to check against the demo page. */
function readModel(hass, ids, config, now = new Date()) {
  const get = (role) => (ids[role] ? hass.states[ids[role]] : undefined);
  const val = (role) => {
    const s = get(role);
    return !s || s.state === "unknown" || s.state === "unavailable" ? null : s.state;
  };
  const attr = (role, key) => get(role)?.attributes?.[key];
  const on = (role) => val(role) === "on";

  const slots = (attr("windowStart", "slots") || [])
    .map((s) => ({ start: new Date(s.start), end: new Date(s.end), kwh: num(s.energy_kwh) }))
    .filter((s) => !isNaN(s.start) && !isNaN(s.end) && s.end > now)
    .sort((a, b) => a.start - b.start);
  const current = slots.find((s) => s.start <= now) || null;
  const next = slots.find((s) => s.start > now) || null;

  const state = val("state");
  const boost = on("boost");
  const plugged = boost || PLUGGED_STATES.includes(state);

  let mode;
  if (val("online") === "off") mode = "offline";
  else if (boost) mode = "boost";
  else if (plugged && (on("slotActive") || current)) mode = "charging";
  else if (!plugged) mode = state === "smart_control_off" ? "paused" : "away";
  else if (next) mode = "scheduled";
  else mode = "plugged";

  // Battery level: only ever a figure something actually reported.
  let soc = null;
  let socNote = "";
  const own = config.soc ? num(hass.states[config.soc]?.state) : null;
  const level = num(val("battery"));
  const heard = num(attr("noPlan", "state_of_charge"));
  const final = num(attr("lastSession", "soc_final"));
  if (own !== null) {
    soc = own;
    socNote = "now";
  } else if (level !== null) {
    soc = level;
    socNote = readingTime(attr("battery", "reading_at"), now);
  } else if (heard !== null) {
    soc = heard;
    socNote = readingTime(attr("noPlan", "state_of_charge_at"), now);
  } else if (final !== null) {
    const at = new Date(attr("lastSession", "end"));
    soc = final;
    socNote = isNaN(at) ? "after last charge" : `after ${dayMonth(at)} charge`;
  }

  let readyAt = null;
  const rb = val("readyBy");
  if (rb) {
    const [h, m] = rb.split(":").map(Number);
    readyAt = new Date(now);
    readyAt.setHours(h, m, 0, 0);
    if (readyAt <= now) readyAt.setDate(readyAt.getDate() + 1);
  }

  const sessions = (attr("lastSession", "recent_sessions") || [])
    .filter((s) => num(s.energy_kwh) > 0)
    .slice(0, 7)
    .reverse();

  return {
    mode,
    plugged: plugged && mode !== "offline",
    night: hass.states["sun.sun"]?.state === "below_horizon",
    soc: soc === null ? null : Math.max(0, Math.min(100, soc)),
    socNote,
    target: num(val("target")),
    targetStep: num(attr("target", "step")) || 5,
    readyBy: rb ? rb.slice(0, 5) : null,
    readyAt,
    slots,
    current,
    next,
    power: num(val("power")),
    kwhPlanned: slots.reduce((t, s) => t + (s.kwh || 0), 0),
    cost: num(val("plannedCost")),
    smart: val("smart"),
    late: on("late") ? num(attr("late", "minutes_late")) : null,
    noPlan: on("noPlan"),
    linkProblem: on("linkProblem"),
    sessions,
    vehicle: val("vehicle"),
  };
}

const wheel = (cx) => `
  <g transform="translate(${cx} 226)">
    <circle r="34" fill="#15171a"/>
    <circle r="25" fill="url(#rim)"/>
    <g stroke="#2b3036" stroke-width="6" stroke-linecap="round">
      ${[0, 72, 144, 216, 288].map((a) => `<path d="M0 -5 L0 -21" transform="rotate(${a})"/>`).join("")}
    </g>
    <circle r="7" fill="#33383f"/>
    <circle r="3" fill="#aeb6bf"/>
  </g>`;

// A tall, short-nosed electric SUV: upright front, roofline falling to the tail.
const OUTLINE = `M160 226 C152 224 148 214 149 196 L152 162 C154 148 160 142 168 134
  C194 110 226 94 268 87 C318 79 374 80 408 89 C438 99 464 124 490 146
  C528 149 568 153 590 163 C603 170 607 184 606 202 L604 218 C603 224 597 228 589 228
  L552 228 C552 204 532 184 508 184 C484 184 464 204 464 228 L284 228
  C284 204 264 184 240 184 C216 184 196 204 196 228 Z`;

const SCENE = `
<svg viewBox="0 0 640 290" role="img" aria-label="Electric car at its charger">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop class="sky-a" offset="0"/><stop class="sky-b" offset="1"/>
    </linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".38"/>
      <stop offset=".45" stop-color="#fff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity=".34"/>
    </linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5b7690"/><stop offset=".5" stop-color="#1d2a38"/>
      <stop offset="1" stop-color="#101820"/>
    </linearGradient>
    <radialGradient id="rim">
      <stop offset="0" stop-color="#e8edf2"/><stop offset="1" stop-color="#8b939d"/>
    </radialGradient>
    <radialGradient id="glow">
      <stop offset="0" style="stop-color:var(--accent)" stop-opacity=".55"/>
      <stop offset="1" style="stop-color:var(--accent)" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect width="640" height="290" fill="url(#sky)"/>
  <g class="stars" fill="#fff">
    ${[
      [150, 30],
      [205, 62],
      [268, 24],
      [322, 52],
      [395, 20],
      [452, 58],
      [505, 34],
      [590, 70],
      [236, 88],
      [560, 22],
    ]
      .map(
        ([x, y], i) =>
          `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.2 : 1.8}" style="animation-delay:${(i * 0.37) % 2.6}s"/>`,
      )
      .join("")}
  </g>
  <path class="moon" d="M556 40a17 17 0 1 0 20 22 14 14 0 0 1 -20 -22z" fill="#f4f1d8"/>
  <circle class="sun" cx="566" cy="52" r="17" fill="#ffd45c"/>

  <path class="wall" d="M0 54 H112 V258 H0z"/>
  <path class="roof" d="M-10 56 L50 28 L122 56 V64 H-10z"/>
  <path class="ground" d="M0 254 H640 V290 H0z"/>
  <ellipse class="shadow" cx="377" cy="261" rx="226" ry="9" fill="#000" opacity=".28"/>
  <ellipse class="underglow" cx="377" cy="258" rx="250" ry="24" fill="url(#glow)"/>

  <!-- wall charger -->
  <g>
    <rect x="42" y="112" width="48" height="76" rx="13" fill="#262a30" stroke="#454b54"/>
    <circle class="led" cx="66" cy="140" r="13" fill="none" stroke-width="4"/>
    <path class="led-bolt" d="M68 131 l-8 11 h6 l-3 9 l10 -12 h-6z"/>
    <rect x="54" y="168" width="24" height="5" rx="2.5" fill="#454b54"/>
  </g>

  <!-- car, nose to the right, charge flap over the rear wheel -->
  <g class="car">
    <path class="body" d="${OUTLINE}"/>
    <path fill="url(#shade)" d="${OUTLINE}"/>
    <path d="M192 141 C214 117 240 101 272 95 C318 87 370 88 401 95 C426 104 448 124 470 146
      L204 151 C194 151 188 146 192 141z" fill="url(#glass)"/>
    <g class="body" stroke="none">
      <path d="M312 89 L322 89 L318 151 L308 151z"/>
      <path d="M390 92 L399 94 L405 149 L396 149z"/>
    </g>
    <path d="M164 134 C192 108 228 90 270 83 C320 74 378 76 412 86" fill="none" stroke="#14171b" stroke-width="3" opacity=".7"/>
    <path d="M156 169 C250 161 420 157 596 175" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="2"/>
    <path d="M312 157 L308 222 M402 155 L408 214" stroke="#000" stroke-opacity=".28" fill="none"/>
    <path d="M322 168 h22 M414 167 h22" stroke="#000" stroke-opacity=".35" stroke-width="4" stroke-linecap="round"/>
    <path d="M462 151 l19 -5 q9 -1 8 7 l-3 4 h-22z" class="body"/>
    <path d="M196 228 C196 204 216 184 240 184 C264 184 284 204 284 228 M464 228 C464 204 484 184 508 184 C532 184 552 204 552 228"
      fill="none" stroke="#1b1e23" stroke-width="7"/>
    <path d="M282 214 H466 L464 231 H284z M150 208 L192 212 L190 227 L158 226z M556 214 L605 208 L603 222 L590 229 L554 229z" fill="#1b1e23"/>
    <path d="M590 180 L605 184 L604 202 L586 196z" fill="#1b1e23"/>
    <path class="headlight" d="M560 163 L598 171 L601 178 L570 174z" fill="#dff3ff"/>
    <path class="taillight" d="M151 152 L180 149 L178 155 L150 159z" fill="#d4232f"/>

    <!-- battery in the floor: one cell per 10% -->
    <g class="cells">
      ${Array.from(
        { length: 10 },
        (_, i) =>
          `<rect class="cell" x="${291 + i * 16.7}" y="219" width="14" height="7" rx="1.5" style="animation-delay:${i * 0.12}s"/>`,
      ).join("")}
    </g>
    <path class="target-mark" d="M0 213 l-4 -7 h8z" fill="#fff"/>

    <g class="flap">
      <circle cx="190" cy="168" r="10" fill="#111418"/>
      <circle class="port-ring" cx="190" cy="168" r="10" fill="none" stroke-width="3"/>
    </g>
  </g>
  ${wheel(240)}${wheel(508)}

  <!-- cable: plugged into the car, or coiled on the charger -->
  <g class="cable-in" fill="none" stroke-linecap="round">
    <path class="cable" d="M66 188 C66 262 104 268 128 236 C148 206 150 170 183 168"/>
    <path class="flow" d="M66 188 C66 262 104 268 128 236 C148 206 150 170 183 168"/>
    <path d="M176 168 H190" stroke="#2d3238" stroke-width="13"/>
  </g>
  <g class="cable-out" fill="none" stroke-linecap="round">
    <path class="cable" d="M66 188 C58 226 28 224 34 196 C40 178 98 184 96 208 C94 234 52 228 56 206"/>
    <path d="M56 206 l2 -12" stroke="#2d3238" stroke-width="12"/>
  </g>

  <g class="bolts">
    ${[
      [214, 150],
      [250, 78],
      [330, 66],
      [196, 112],
    ]
      .map(
        ([x, y], i) =>
          `<g transform="translate(${x} ${y})"><path style="animation-delay:${i * 0.55}s" d="M3 -9 l-9 12 h6 l-3 10 l10 -13 h-6z"/></g>`,
      )
      .join("")}
  </g>
</svg>`;

const STYLE = `
:host { display:block; }
ha-card { overflow:hidden; --accent:#8a96a3; }
ha-card.charging { --accent:#35d07f; }
ha-card.boost { --accent:#ffb020; }
ha-card.scheduled { --accent:#4fb3ff; }
ha-card.plugged { --accent:#3ec9c0; }
ha-card.offline { --accent:#e5534b; }
.head { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:14px 16px 10px; }
.name { font-size:1.15em; font-weight:600; }
.chip { border-radius:999px; padding:3px 10px; font-size:.85em; font-weight:600; white-space:nowrap;
  color:var(--accent); background:color-mix(in srgb, var(--accent) 16%, transparent); }
.stage { position:relative; }
svg { display:block; width:100%; height:auto; }
.sky-a { stop-color:#8fc8f4; } .sky-b { stop-color:#e3f2fd; }
.wall { fill:#c9bfb2; } .roof { fill:#6d5448; } .ground { fill:#9aa1a8; }
.stars, .moon { display:none; }
.night .sky-a { stop-color:#0b1326; } .night .sky-b { stop-color:#26365a; }
.night .wall { fill:#4a4550; } .night .roof { fill:#2c2430; } .night .ground { fill:#2c3240; }
.night .stars, .night .moon { display:block; }
.night .sun { display:none; }
.stars circle { animation:twinkle 2.6s ease-in-out infinite; }
.body { fill:var(--paint); }
.led { stroke:var(--accent); }
.led-bolt { fill:var(--accent); }
.cable { stroke:#2d3238; stroke-width:6; }
.flow { stroke:var(--accent); stroke-width:3; stroke-dasharray:10 18; opacity:0; }
.port-ring { stroke:var(--accent); }
.cable-in, .underglow, .bolts { display:none; }
.headlight { opacity:.75; }
.plugged-in .cable-in { display:block; }
.plugged-in .cable-out { display:none; }
.bolts path { fill:var(--accent); opacity:0; }
.cell { fill:#0d1014; stroke:#fff; stroke-opacity:.18; }
.cell.full { fill:var(--accent); }
.target-mark { opacity:.9; }

.charging .flow, .boost .flow { opacity:1; animation:flow .9s linear infinite; }
.boost .flow { animation-duration:.4s; }
.charging .underglow, .boost .underglow { display:block; animation:breathe 2.4s ease-in-out infinite; }
.charging .bolts, .boost .bolts { display:block; }
.charging .bolts path, .boost .bolts path { animation:rise 2.2s ease-out infinite; }
.charging .led, .boost .led { animation:breathe 1.4s ease-in-out infinite; }
.charging .port-ring, .boost .port-ring { animation:ping 1.4s ease-in-out infinite; }
.charging .cell.full, .boost .cell.full { animation:wave 1.8s ease-in-out infinite; }
.charging .cell.filling, .boost .cell.filling { fill:var(--accent); animation:filling 1.1s ease-in-out infinite; }
.charging.no-soc .cell, .boost.no-soc .cell { fill:var(--accent); animation:chase 1.4s linear infinite; }
.scheduled .led { animation:breathe 3.6s ease-in-out infinite; }
.away .car, .paused .car { filter:saturate(.8); }

.glass { position:absolute; left:50%; top:6px; transform:translateX(-50%); white-space:nowrap; color:#fff;
  display:flex; align-items:baseline; gap:6px; background:rgba(10,14,20,.66); border-radius:999px;
  padding:3px 12px; font-variant-numeric:tabular-nums; }
.glass b { font-size:1.1em; }
.glass span { font-size:.75em; opacity:.8; }
.glass:empty, .glass.hidden { display:none; }

.body-wrap { padding:12px 16px 16px; display:flex; flex-direction:column; gap:12px; }
.status { font-size:1.05em; font-weight:600; }
.sub { color:var(--secondary-text-color); font-size:.9em; }
.warn { border-radius:8px; padding:8px 10px; font-size:.9em; background:color-mix(in srgb, #ffb020 18%, transparent); }
.hidden { display:none !important; }
.plan .bar { position:relative; height:12px; border-radius:6px; overflow:hidden; background:var(--divider-color); }
.plan .bar i { position:absolute; top:0; bottom:0; background:#4fb3ff; }
.plan .bar i.now { background:#35d07f; }
.plan .ends { display:flex; justify-content:space-between; font-size:.75em; color:var(--secondary-text-color); margin-top:3px; }
.stats { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; text-align:center; }
.stat { border:1px solid var(--divider-color); border-radius:10px; padding:8px 4px; }
.stat b { display:block; font-size:1.05em; white-space:nowrap; }
.stat span { font-size:.75em; color:var(--secondary-text-color); }
.row { display:flex; gap:8px; align-items:stretch; flex-wrap:wrap; }
button { font:inherit; color:var(--primary-text-color); background:transparent; cursor:pointer;
  border:1px solid var(--divider-color); border-radius:10px; padding:6px 8px; min-height:44px; white-space:nowrap; }
button:focus-visible { outline:2px solid var(--primary-color); outline-offset:1px; }
.row > button { flex:1; }
button.on { border-color:var(--accent); background:color-mix(in srgb, var(--accent) 18%, transparent); font-weight:600; }
.stepper { flex:1.4; display:flex; align-items:center; justify-content:space-between;
  border:1px solid var(--divider-color); border-radius:10px; }
.stepper button { border:0; min-width:32px; font-size:1.2em; }
.stepper div { text-align:center; line-height:1.15; white-space:nowrap; }
.stepper small { display:block; font-size:.7em; color:var(--secondary-text-color); }
.ready-row { display:flex; justify-content:space-between; align-items:center; gap:8px; cursor:pointer;
  border:1px solid var(--divider-color); border-radius:10px; padding:0 12px; min-height:44px; }
.ready-row input { font:inherit; font-weight:600; color:var(--primary-text-color); background:transparent;
  border:0; min-height:40px; text-align:right; }
.ready-row input:focus-visible { outline:2px solid var(--primary-color); }
.history { display:flex; align-items:flex-end; gap:6px; height:54px; }
.history div { flex:1; min-width:0; border-radius:4px 4px 0 0; background:color-mix(in srgb, #35d07f 55%, transparent); }

@keyframes flow { to { stroke-dashoffset:-28; } }
@keyframes breathe { 50% { opacity:.35; } }
@keyframes ping { 50% { stroke-width:7; stroke-opacity:.45; } }
@keyframes rise { 0% { opacity:0; transform:translateY(8px) scale(.6); } 30% { opacity:1; }
  100% { opacity:0; transform:translateY(-30px) scale(1.15); } }
@keyframes wave { 50% { opacity:.55; } }
@keyframes filling { 0%,100% { opacity:.15; } 50% { opacity:1; } }
@keyframes chase { 0%,100% { opacity:.12; } 30% { opacity:1; } 60% { opacity:.12; } }
@keyframes twinkle { 50% { opacity:.2; } }
@media (prefers-reduced-motion: reduce) {
  * { animation:none !important; }
  .charging .flow, .boost .flow { opacity:1; }
  .charging .bolts, .boost .bolts { display:none; }
}
`;

const MARKUP = `
<ha-card>
  <div class="head"><span class="name"></span><span class="chip"></span></div>
  <div class="stage">${SCENE}<div class="glass"></div></div>
  <div class="body-wrap">
    <div><div class="status"></div><div class="sub"></div></div>
    <div class="warn hidden"></div>
    <div class="plan hidden"><div class="bar"></div><div class="ends"><span>Now</span><span class="end"></span></div></div>
    <div class="stats">
      <div class="stat"><b class="soc"></b><span class="soc-note"></span></div>
      <div class="stat"><b class="kwh"></b><span class="kwh-note"></span></div>
      <div class="stat"><b class="cost"></b><span class="cost-note"></span></div>
    </div>
    <div class="row controls">
      <button class="boost-btn"></button>
      <div class="stepper">
        <button class="down" aria-label="Lower target charge">−</button>
        <div><b class="target"></b><small>target</small></div>
        <button class="up" aria-label="Raise target charge">+</button>
      </div>
      <button class="smart-btn"></button>
    </div>
    <label class="ready-row"><span>Ready by</span><input type="time" class="ready-input"></label>
    <div class="history-wrap hidden"><div class="sub history-title"></div><div class="history"></div></div>
  </div>
</ha-card>`;

const CHIPS = {
  charging: "Charging",
  boost: "Boost",
  scheduled: "Scheduled",
  plugged: "Plugged in",
  away: "Not plugged in",
  paused: "Smart charging off",
  offline: "Charger offline",
};

function describe(m) {
  const target = m.target !== null ? `${m.target}%` : "target";
  const by = m.readyBy ? ` by ${m.readyBy}` : "";
  switch (m.mode) {
    case "boost":
      return ["Boost charging", "Charging now, ignoring the schedule"];
    case "charging":
      return [m.current ? `Charging until ${hhmm(m.current.end)}` : "Charging", `Aiming for ${target}${by}`];
    case "scheduled":
      return [`Next charge at ${hhmm(m.next.start)}`, `${target}${by}`];
    case "plugged":
      return m.noPlan
        ? ["Waiting for a plan", "Plugged in and below target, but nothing is scheduled"]
        : ["Plugged in", "Nothing scheduled"];
    case "away":
      return ["Away or unplugged", `Plug in to charge to ${target}${by}`];
    case "paused":
      return ["Smart charging is off", "Turn it on to let E.ON plan charging"];
    default:
      return ["Charger offline", "E.ON can't reach the charger"];
  }
}

class EonEvCard extends HTMLElement {
  static getStubConfig() {
    return {};
  }

  static getConfigForm() {
    return {
      schema: [
        { name: "device", selector: { device: { filter: { integration: "eon_next_home" } } } },
        { name: "name", selector: { text: {} } },
        {
          name: "body_colour",
          selector: { select: { mode: "dropdown", custom_value: true, options: Object.keys(PAINTS) } },
        },
        { name: "soc", selector: { entity: { filter: { domain: "sensor", device_class: "battery" } } } },
      ],
      computeLabel: (s) =>
        ({
          device: "Vehicle",
          name: "Name",
          body_colour: "Car colour",
          soc: "Battery level sensor (optional)",
        })[s.name],
    };
  }

  setConfig(config) {
    this._config = { controls: true, history: true, ...config };
    this._ids = null;
    if (this._hass) this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  connectedCallback() {
    this._timer = setInterval(() => this._tick(), 1000);
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    clearTimeout(this._confirmTimer);
  }

  getCardSize() {
    return 9;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  _build() {
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${STYLE}</style>${MARKUP}`;
    this._$ = (sel) => root.querySelector(sel);
    this._$(".boost-btn").addEventListener("click", () => this._onBoost());
    this._$(".smart-btn").addEventListener("click", () => this._toggle("smart"));
    this._$(".down").addEventListener("click", () => this._nudge(-1));
    this._$(".up").addEventListener("click", () => this._nudge(1));
    const ready = this._$(".ready-input");
    ready.addEventListener("change", () => this._onReady(ready.value));
    ready.addEventListener("blur", () => this._sendReady());
    for (const [sel, role] of [
      [".status", "state"],
      [".stage", "state"],
      [".history-wrap", "lastSession"],
    ]) {
      this._$(sel).addEventListener("click", () => this._moreInfo(role));
    }
  }

  _text(sel, text) {
    const el = this._$(sel);
    if (el.textContent !== text) el.textContent = text;
  }

  _update() {
    if (!this._config || !this._hass) return;
    if (!this.shadowRoot) this._build();
    if (!this._ids || !this._ids.state) this._ids = findEntities(this._hass, this._config);

    const card = this._$("ha-card");
    if (!this._ids.state) {
      this._text(".name", "E.ON Next EV");
      this._text(".status", "No vehicle found");
      this._text(".sub", "Set up E.ON Next Home, or pick the vehicle in the card editor.");
      return;
    }
    const m = (this._model = readModel(this._hass, this._ids, this._config));

    card.className = `${m.mode}${m.plugged ? " plugged-in" : ""}${m.night ? " night" : ""}${m.soc === null ? " no-soc" : ""}`;
    const paint = this._config.body_colour || "silver";
    card.style.setProperty("--paint", PAINTS[paint] || paint);

    const [status, sub] = describe(m);
    this._text(".name", this._config.name || m.vehicle || "Electric car");
    this._text(".chip", CHIPS[m.mode]);
    this._text(".status", status);
    this._text(".sub", sub);

    const warnings = [];
    if (m.linkProblem) warnings.push("E.ON has lost its link to the car. Reconnect it in the E.ON Next app.");
    if (m.late) warnings.push(`The plan finishes ${m.late} min after your ready-by time.`);
    this._$(".warn").classList.toggle("hidden", !warnings.length);
    this._text(".warn", warnings.join(" "));

    // battery cells and target marker
    const full = m.soc === null ? 0 : Math.floor(m.soc / 10);
    this.shadowRoot.querySelectorAll(".cell").forEach((cell, i) => {
      cell.classList.toggle("full", i < full);
      cell.classList.toggle("filling", i === full && m.soc !== null && m.soc < (m.target ?? 100));
    });
    const mark = this._$(".target-mark");
    mark.setAttribute("transform", `translate(${291 + ((m.target ?? 0) / 100) * 164.3} 0)`);
    mark.style.display = m.target === null ? "none" : "";

    this._text(".soc", m.soc === null ? "–" : `${Math.round(m.soc)}%`);
    this._text(".soc-note", m.soc === null ? "battery level unknown" : `battery ${m.socNote}`);
    const last = m.sessions.at(-1);
    if (m.slots.length) {
      this._text(".kwh", `${m.kwhPlanned.toFixed(1)} kWh`);
      this._text(".kwh-note", "planned");
    } else {
      this._text(".kwh", last ? `${Number(last.energy_kwh).toFixed(1)} kWh` : "–");
      this._text(".kwh-note", "last charge");
    }
    // Integrations without the planned cost sensor get the charger's power here.
    if (!this._ids.plannedCost) {
      this._text(".cost", m.power === null ? "–" : `${m.power} kW`);
      this._text(".cost-note", "charger max");
    } else if (!m.slots.length) {
      this._text(".cost", "–");
      this._text(".cost-note", "nothing planned");
    } else {
      this._text(".cost", m.cost === null ? "–" : `£${m.cost.toFixed(2)}`);
      this._text(".cost-note", m.cost === null ? "cost unknown" : "planned cost");
    }

    this._renderPlan(m);
    this._renderControls(m);
    this._renderHistory(m);
    this._tick();
  }

  _renderPlan(m) {
    const now = new Date();
    const lastEnd = m.slots.at(-1)?.end;
    const end = lastEnd && (!m.readyAt || lastEnd > m.readyAt) ? lastEnd : m.readyAt;
    this._$(".plan").classList.toggle("hidden", !m.slots.length || !end);
    if (!m.slots.length || !end) return;
    const span = end - now;
    const pct = (d) => Math.max(0, Math.min(100, ((d - now) / span) * 100));
    this._$(".bar").replaceChildren(
      ...m.slots.map((s) => {
        const block = document.createElement("i");
        block.style.left = `${pct(s.start)}%`;
        block.style.width = `${pct(s.end) - pct(s.start)}%`;
        if (s.start <= now) block.className = "now";
        block.title = `${hhmm(s.start)} to ${hhmm(s.end)}`;
        return block;
      }),
    );
    this._text(".end", m.readyAt && end === m.readyAt ? `Ready by ${m.readyBy}` : hhmm(end));
  }

  _renderControls(m) {
    this._$(".controls").classList.toggle("hidden", !this._config.controls);
    const boost = this._$(".boost-btn");
    boost.classList.toggle("on", m.mode === "boost");
    boost.disabled = !this._ids.boost;
    this._text(
      ".boost-btn",
      this._confirming ? "Tap to confirm" : m.mode === "boost" ? "Stop boost" : "Charge now",
    );
    const smart = this._$(".smart-btn");
    smart.classList.toggle("on", m.smart === "on");
    smart.setAttribute("aria-pressed", String(m.smart === "on"));
    smart.disabled = !this._ids.smart;
    this._text(".smart-btn", m.smart === "on" ? "Smart on" : "Smart off");
    const target = this._pending ?? m.target;
    this._text(".target", target === null ? "–" : `${target}%`);
    this._$(".ready-row").classList.toggle("hidden", !this._config.controls || !this._ids.readyBy);
    const ready = this._$(".ready-input");
    ready.style.colorScheme = this._hass.themes?.darkMode ? "dark" : "light";
    // Leave the picker alone while it is being used.
    if (this._pendingReady === undefined && this.shadowRoot.activeElement !== ready) {
      ready.value = m.readyBy || "";
    }
  }

  _renderHistory(m) {
    const show = this._config.history && m.sessions.length > 1;
    this._$(".history-wrap").classList.toggle("hidden", !show);
    if (!show) return;
    const max = Math.max(...m.sessions.map((s) => s.energy_kwh));
    const total = m.sessions.reduce((t, s) => t + Number(s.energy_kwh), 0);
    this._text(".history-title", `Last ${m.sessions.length} charges · ${total.toFixed(0)} kWh`);
    this._$(".history").replaceChildren(
      ...m.sessions.map((s) => {
        const bar = document.createElement("div");
        bar.style.height = `${Math.max(6, (s.energy_kwh / max) * 100)}%`;
        bar.title = `${dayMonth(new Date(s.end))}: ${s.energy_kwh} kWh`;
        return bar;
      }),
    );
  }

  // The countdown on the picture, and the moment a slot starts or ends.
  _tick() {
    const m = this._model;
    if (!m) return;
    const now = new Date();
    const crossed = (m.current && m.current.end <= now) || (m.next && m.next.start <= now);
    if (crossed) {
      this._model = null;
      this._update();
      return;
    }
    const glass = this._$(".glass");
    let big = "";
    let small = "";
    if (m.mode === "charging" && m.current)
      [big, small] = [countdown(m.current.end - now), "left in this slot"];
    else if (m.mode === "scheduled") [big, small] = [countdown(m.next.start - now), "until charging"];
    glass.classList.toggle("hidden", !big);
    if (!big) return;
    if (!glass.firstChild) glass.append(document.createElement("b"), document.createElement("span"));
    glass.firstChild.textContent = big;
    glass.lastChild.textContent = small;
  }

  // Starting or stopping a boost spends money, so it takes two taps.
  _onBoost() {
    clearTimeout(this._confirmTimer);
    if (!this._confirming) {
      this._confirming = true;
      this._confirmTimer = setTimeout(() => {
        this._confirming = false;
        this._update();
      }, 4000);
    } else {
      this._confirming = false;
      this._toggle("boost");
    }
    this._update();
  }

  _toggle(role) {
    if (this._ids[role]) this._hass.callService("switch", "toggle", { entity_id: this._ids[role] });
  }

  // Each write goes to E.ON, so send only once the taps have stopped.
  _nudge(direction) {
    const m = this._model;
    const from = this._pending ?? m?.target;
    if (from === null || from === undefined) return;
    this._pending = Math.max(10, Math.min(100, from + direction * m.targetStep));
    this._text(".target", `${this._pending}%`);
    clearTimeout(this._sendTimer);
    this._sendTimer = setTimeout(async () => {
      const value = this._pending;
      try {
        await this._hass.callService("number", "set_value", { entity_id: this._ids.target, value });
      } finally {
        if (this._pending === value) this._pending = undefined;
        this._update();
      }
    }, 1200);
  }

  // Phone pickers report each wheel movement, so wait for them to settle.
  _onReady(value) {
    if (!value) return;
    this._pendingReady = value;
    clearTimeout(this._readyTimer);
    this._readyTimer = setTimeout(() => this._sendReady(), 2000);
  }

  async _sendReady() {
    clearTimeout(this._readyTimer);
    const value = this._pendingReady;
    if (value === undefined || this._sendingReady === value) return;
    this._sendingReady = value;
    try {
      if (value !== this._model?.readyBy) {
        await this._hass.callService("time", "set_value", {
          entity_id: this._ids.readyBy,
          time: `${value}:00`,
        });
      }
    } finally {
      this._sendingReady = undefined;
      if (this._pendingReady === value) this._pendingReady = undefined;
      this._update();
    }
  }

  _moreInfo(role) {
    const entityId = this._ids?.[role];
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
    );
  }
}

customElements.define("eon-ev-card", EonEvCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "eon-ev-card",
  name: "E.ON Next EV",
  description: "Your car on charge, animated from E.ON Next Home.",
  preview: true,
});
console.info(
  `%c E.ON EV CARD %c ${EON_CARD_VERSION} `,
  "background:#ea1c0a;color:#fff",
  "background:#333;color:#fff",
);
