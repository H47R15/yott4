// Isometric loading bay: containers drop in on scroll, then a gantry crane
// lifts one onto a truck that drives out of the bay. Pure SVG + CSS keyframes.

const U = 24;           // px per world unit
const C30 = 0.866;
const OX = 250, OY = 200;
const DUR = 10;         // seconds per loop

const iso = (x, y, z) => [OX + (x - y) * C30 * U, OY + (x + y) * 0.5 * U - z * U];
const P = (...pts) => pts.map((p) => iso(...p).map((n) => n.toFixed(1)).join(',')).join(' ');
const L = (a, b, props) => {
  const [x1, y1] = iso(...a), [x2, y2] = iso(...b);
  return <line x1={x1.toFixed(1)} y1={y1.toFixed(1)} x2={x2.toFixed(1)} y2={y2.toFixed(1)} {...props} />;
};

function mix(hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t)));
  return `rgb(${ch.join(',')})`;
}

function Box({ x, y, z, w, d, h, c, rib = false, glass = false }) {
  const top = P([x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]);
  const right = P([x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]);
  const left = P([x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]);
  const ribs = [];
  if (rib) {
    for (let k = 0.18; k < d - 0.1; k += 0.2) {
      ribs.push(<g key={`r${k}`}>{L([x + w, y + k, z + 0.08], [x + w, y + k, z + h - 0.08], { className: 'lg-rib' })}</g>);
    }
    [0.5].forEach((f) => ribs.push(<g key={`d${f}`}>{L([x + w * f, y + d, z + 0.06], [x + w * f, y + d, z + h - 0.06], { className: 'lg-door' })}</g>));
    [0.25, 0.75].forEach((f) => ribs.push(<g key={`b${f}`}>{L([x + w * f, y + d, z + 0.12], [x + w * f, y + d, z + h - 0.12], { className: 'lg-rib' })}</g>));
  }
  return (
    <g>
      <polygon points={left} fill={mix(c, -0.45)} />
      <polygon points={right} fill={mix(c, -0.18)} />
      <polygon points={top} fill={mix(c, 0.12)} className="lg-top" />
      {ribs}
      {glass && (
        <polygon
          className="lg-glass"
          points={P([x + 0.12, y + d, z + h * 0.55], [x + w - 0.12, y + d, z + h * 0.55], [x + w - 0.12, y + d, z + h - 0.12], [x + 0.12, y + d, z + h - 0.12])}
        />
      )}
    </g>
  );
}

/* keyframes are authored in world units and converted to screen-space translates */
function keyframes(name, frames) {
  const body = frames.map(([pct, f, ease]) => {
    const { dx = 0, dy = 0, dz = 0, op } = f;
    const X = (dx - dy) * C30 * U, Y = (dx + dy) * 0.5 * U - dz * U;
    return `${pct}%{transform:translate(${X.toFixed(1)}px,${Y.toFixed(1)}px);${op !== undefined ? `opacity:${op};` : ''}${ease ? `animation-timing-function:${ease};` : ''}}`;
  }).join('');
  return `@keyframes ${name}{${body}}`;
}
const IO = 'cubic-bezier(.65,0,.35,1)';
const OUT = 'cubic-bezier(.16,1,.3,1)';
const IN = 'cubic-bezier(.55,0,.9,.4)';

// container sits at z 2.4 on column 1, is lifted, carried 3.65 along x, lowered to the trailer (z .55), driven off.
const MOVE_X = 3.65;
const CSS = [
  keyframes('lg-box', [
    [0, { op: 1 }], [14, { op: 1 }, IO], [24, { dz: 1.4, op: 1 }, IO], [42, { dx: MOVE_X, dz: 1.4, op: 1 }, IO],
    [52, { dx: MOVE_X, dz: -1.85, op: 1 }], [64, { dx: MOVE_X, dz: -1.85, op: 1 }, IN],
    [76, { dx: MOVE_X, dy: 3.6, dz: -1.85, op: 1 }], [83, { dx: MOVE_X, dy: 6.2, dz: -1.85, op: 0 }], [88, { dx: MOVE_X, dy: 7, dz: -1.85, op: 0 }],
    [88.1, { dz: 1.6, op: 0 }, OUT], [100, { op: 1 }],
  ]),
  keyframes('lg-truck', [
    [0, { dy: -9, op: 0 }, OUT], [4, { dy: -6, op: 1 }, OUT], [14, { op: 1 }], [64, { op: 1 }, IN],
    [76, { dy: 3.6, op: 1 }], [83, { dy: 6.2, op: 0 }], [88, { dy: 7, op: 0 }], [88.1, { dy: -9, op: 0 }], [100, { dy: -9, op: 0 }],
  ]),
  keyframes('lg-crane', [
    [0, {}], [24, {}, IO], [42, { dx: MOVE_X }], [55, { dx: MOVE_X }, IO], [70, {}], [100, {}],
  ]),
  // hook height relative to its resting (retracted) z of 4.6
  keyframes('lg-hook', [
    [0, {}], [7, {}, IO], [14, { dz: -1.0 }, IO], [24, { dz: 0.4 }], [42, { dz: 0.4 }, IO],
    [52, { dz: -2.85 }], [55, { dz: -2.85 }, IO], [64, {}], [100, {}],
  ]),
].join('');

// cable length = 5.6 - hookZ; drawn at max length 3.85 and scaled
const CABLE_MAX = 3.85;
const cable = (hz) => ((5.6 - hz) / CABLE_MAX).toFixed(3);
const CABLE_CSS = `@keyframes lg-cable{0%{transform:scaleY(${cable(4.6)})}7%{transform:scaleY(${cable(4.6)});animation-timing-function:${IO}}14%{transform:scaleY(${cable(3.6)});animation-timing-function:${IO}}24%{transform:scaleY(${cable(5.0)})}42%{transform:scaleY(${cable(5.0)});animation-timing-function:${IO}}52%{transform:scaleY(${cable(1.75)})}55%{transform:scaleY(${cable(1.75)});animation-timing-function:${IO}}64%,100%{transform:scaleY(${cable(4.6)})}}`;

const GREENS = ['#5cff9d', '#2fd27a', '#1f7a4a', '#e9f2ec', '#174f33', '#3dbb72', '#0f3d26', '#9dffc4'];
const STACK = [
  { x: -1.35, z: 0, c: GREENS[2] },
  { x: 0, z: 0, c: GREENS[4] }, { x: 0, z: 1.2, c: GREENS[1] }, { x: 0, z: 2.4, c: GREENS[3] },
  { x: 1.35, z: 0, c: GREENS[6] }, { x: 1.35, z: 1.2, c: GREENS[5] },
  { x: 2.7, z: 0, c: GREENS[1] }, { x: 2.7, z: 1.2, c: GREENS[2] },
];

function Floor() {
  const grid = [];
  for (let i = -2; i <= 7; i++) grid.push(<g key={`x${i}`}>{L([i, -1.6, 0], [i, 7.4, 0], { className: 'lg-grid' })}</g>);
  for (let j = -1; j <= 7; j++) grid.push(<g key={`y${j}`}>{L([-2.6, j, 0], [7.4, j, 0], { className: 'lg-grid' })}</g>);
  return (
    <g mask="url(#lg-fade)">
      <polygon className="lg-floor" points={P([-2.6, -1.6, 0], [7.4, -1.6, 0], [7.4, 7.4, 0], [-2.6, 7.4, 0])} />
      {grid}
      <polygon className="lg-lane" points={P([4.7, -1.6, 0], [6.5, -1.6, 0], [6.5, 7.4, 0], [4.7, 7.4, 0])} />
      {L([4.72, -1.6, 0], [4.72, 7.4, 0], { className: 'lg-lane-edge' })}
      {L([6.48, -1.6, 0], [6.48, 7.4, 0], { className: 'lg-lane-edge' })}
      {L([5.6, -1.6, 0], [5.6, 7.4, 0], { className: 'lg-lane-dash' })}
      {/* crane rails */}
      {L([-2.4, -1.0, 0], [7.2, -1.0, 0], { className: 'lg-rail' })}
      {L([-2.4, 5.05, 0], [7.2, 5.05, 0], { className: 'lg-rail' })}
      {/* bay marker */}
      <polygon className="lg-bay" points={P([4.8, -0.1, 0], [6.4, -0.1, 0], [6.4, 4.7, 0], [4.8, 4.7, 0])} />
    </g>
  );
}

function CraneLeg({ y }) {
  return <Box x={1.82} y={y} z={0} w={0.26} d={0.26} h={5.6} c="#d6e6dc" />;
}

export default function LogisticsScene() {
  const [cx, cy] = iso(1.95, 0.45, 5.6);
  const [cx2, cy2] = iso(1.95, 2.55, 5.6);
  const [px, py] = iso(5.6, 1.5, 1.75);
  const [tx, ty] = iso(6.3, 2.4, 2.2);
  return (
    <div className="lg-scene">
      <style>{CSS + CABLE_CSS}</style>
      <svg viewBox="60 40 370 330" preserveAspectRatio="xMidYMid meet" aria-label="Animated loading bay: a crane lifts a container onto a truck">
        <defs>
          <radialGradient id="lg-fade-g" cx="50%" cy="55%" r="55%">
            <stop offset="55%" stopColor="#fff" />
            <stop offset="100%" stopColor="#000" />
          </radialGradient>
          <mask id="lg-fade"><rect x="0" y="0" width="480" height="420" fill="url(#lg-fade-g)" /></mask>
          <linearGradient id="lg-beam" x1="0.8" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stopColor="#d9ffe8" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#5cff9d" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="lg-scan" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5cff9d" stopOpacity="0" />
            <stop offset="60%" stopColor="#5cff9d" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#5cff9d" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        <Floor />

        {/* truck headlight cone on the floor */}
        <g className="lg-gate"><g className="lg-anim lg-truck">
          <polygon fill="url(#lg-beam)" points={P([5.0, 4.6, 0], [6.2, 4.6, 0], [7.0, 8.4, 0], [4.2, 8.4, 0])} />
          <ellipse cx={iso(5.6, 1.9, 0)[0]} cy={iso(5.6, 1.9, 0)[1]} rx="62" ry="34" className="lg-shadow" />
        </g></g>

        {/* back crane leg */}
        <g className="lg-gate"><g className="lg-anim lg-crane"><CraneLeg y={-1.13} /></g></g>

        {/* stacked containers, dropping in with scroll */}
        {STACK.map((b, i) => (
          <g key={i} className="lg-drop" style={{ '--i': i }}>
            <Box x={b.x} y={0} z={b.z} w={1.2} d={3} h={1.2} c={b.c} rib />
          </g>
        ))}

        {/* scanner sweeping the stack */}
        <g className="lg-gate">
          <polygon className="lg-scanplane" points={P([-1.5, -0.2, 0], [-1.5, 3.2, 0], [-1.5, 3.2, 4.2], [-1.5, -0.2, 4.2])} />
        </g>

        {/* trailer */}
        <g className="lg-gate"><g className="lg-anim lg-truck">
          <Box x={4.9} y={-0.2} z={0} w={1.4} d={3.6} h={0.55} c="#1c2b23" />
          {L([4.9, -0.2, 0.3], [4.9, 3.4, 0.3], { className: 'lg-trim' })}
        </g></g>

        {/* the container that gets moved */}
        <g className="lg-gate"><g className="lg-anim lg-box">
          <Box x={1.35} y={0} z={2.4} w={1.2} d={3} h={1.2} c="#5cff9d" rib />
        </g></g>

        {/* truck cab (in front of the load) */}
        <g className="lg-gate"><g className="lg-anim lg-truck">
          <Box x={4.95} y={3.5} z={0} w={1.3} d={1.15} h={1.55} c="#e9f2ec" glass />
          <circle className="lg-light" cx={iso(5.15, 4.65, 0.35)[0]} cy={iso(5.15, 4.65, 0.35)[1]} r="3" />
          <circle className="lg-light" cx={iso(6.05, 4.65, 0.35)[0]} cy={iso(6.05, 4.65, 0.35)[1]} r="3" />
        </g></g>

        {/* crane: beam, cables, spreader, front leg */}
        <g className="lg-gate"><g className="lg-anim lg-crane">
          <rect className="lg-cable" x={(cx - 0.7).toFixed(1)} y={cy.toFixed(1)} width="1.4" height={(CABLE_MAX * U).toFixed(1)} />
          <rect className="lg-cable" x={(cx2 - 0.7).toFixed(1)} y={cy2.toFixed(1)} width="1.4" height={(CABLE_MAX * U).toFixed(1)} />
          <g className="lg-anim lg-hook">
            <Box x={1.3} y={-0.05} z={4.6} w={1.3} d={3.1} h={0.14} c="#5cff9d" />
          </g>
          <Box x={1.75} y={-1.13} z={5.6} w={0.4} d={6.44} h={0.38} c="#e9f2ec" />
          <Box x={1.7} y={1.1} z={5.98} w={0.5} d={0.8} h={0.3} c="#5cff9d" />
          <CraneLeg y={5.05} />
        </g></g>

        {/* landing ping + shipment label */}
        <g className="lg-gate">
          <ellipse className="lg-ping" cx={px} cy={py} rx="46" ry="26" />
          <g className="lg-label" transform={`translate(${tx.toFixed(1)} ${ty.toFixed(1)})`}>
            <rect x="-73" y="-34" width="146" height="30" rx="8" />
            <circle cx="-59" cy="-19" r="3.5" />
            <text x="-49" y="-15">GL-4821 · LEI → LDN</text>
            <line x1="0" y1="-4" x2="0" y2="18" />
          </g>
        </g>

        {/* conveyor with parcels */}
        <g className="lg-gate">
          <Box x={-2.4} y={6.0} z={0} w={6.6} d={0.7} h={0.32} c="#1c2b23" />
          {L([-2.4, 6.35, 0.33], [4.2, 6.35, 0.33], { className: 'lg-belt' })}
          {[0, 1, 2, 3].map((k) => (
            <g key={k} className="lg-parcel" style={{ animationDelay: `${-k * 1.6}s` }}>
              <Box x={-2.3} y={6.12} z={0.32} w={0.46} d={0.46} h={0.4} c={k % 2 ? '#d8c39a' : '#e9f2ec'} />
            </g>
          ))}
        </g>
      </svg>

      <div className="lg-hud lg-hud--top">
        <span><i className="dot" /> Live</span>
        <span>Bay 03 · Leicester hub</span>
      </div>
      <div className="lg-hud lg-hud--bottom">
        <div className="lg-hud__row"><span>Loading GL-4821</span><span>→ London</span></div>
        <div className="lg-hud__bar"><span /></div>
      </div>
    </div>
  );
}

export const LG_DURATION = DUR;
