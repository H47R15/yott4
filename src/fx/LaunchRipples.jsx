// Launch Ripples: soft wave fronts leave one point (the street date) and reach every
// reseller marker at the same moment. Canvas 2D, no dependencies.
// Runs only while on screen, draws a single still frame when reduced motion is on,
// and caps the pixel ratio at 2.
import { useEffect, useRef } from 'react';

const BLUE = '1,141,255';
const ORANGE = '255,154,0';
const RINGS = 6;        // wave fronts alive at once
const PERIOD = 26;      // seconds for one front to travel from the origin to the edge
const FLATTEN = 0.56;   // rings are drawn as ellipses, like ripples seen on a floor
const MARKERS = 34;     // reseller markers scattered over the floor
const FRAME_MS = 1000 / 30;

// Small deterministic generator so the markers sit in the same place on every visit.
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export default function LaunchRipples({ origin = '[data-ripple-origin]', className = '' }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const host = canvas.parentElement;
    const scope = canvas.closest('section') || host;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

    let w = 0, h = 0, ox = 0, oy = 0, reach = 0;
    let raf = 0, last = 0, visible = false;
    const rand = seeded(41);
    // Polar positions in "floor" space: angle and distance as a share of the reach.
    const markers = Array.from({ length: MARKERS }, (_, i) => ({
      a: rand() * Math.PI * 2,
      d: 0.16 + 0.8 * Math.sqrt((i + rand()) / MARKERS),
      warm: i % 6 === 2,
    }));

    const measure = () => {
      const box = host.getBoundingClientRect();
      w = Math.max(1, Math.round(box.width));
      h = Math.max(1, Math.round(box.height));
      // Pixel ratio capped at 2, and lower on very large sections: the art is soft, so
      // a backing store past about 4.5 million pixels only costs fill time.
      const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(4.5e6 / (w * h))));
      const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
      // Assigning the size clears the backing store, so only do it when it really changed.
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const anchor = origin ? scope.querySelector(origin) : null;
      if (anchor) {
        // Offsets, not client rects: the anchor may still be mid entrance transform.
        let x = anchor.offsetWidth / 2, y = anchor.offsetHeight / 2;
        for (let el = anchor; el && el !== scope; el = el.offsetParent) { x += el.offsetLeft; y += el.offsetTop; }
        ox = x - host.offsetLeft;
        oy = y - host.offsetTop;
      } else {
        ox = w / 2;
        oy = h * 0.42;
      }
      // Far enough for a front to clear the widest corner once flattened.
      reach = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy) / FLATTEN) * 1.02;
    };

    const draw = (time) => {
      ctx.clearRect(0, 0, w, h);
      const fronts = [];
      for (let i = 0; i < RINGS; i += 1) {
        const p = (time / PERIOD + i / RINGS) % 1;
        // Fade in near the origin, fade out before the edge.
        const life = Math.min(1, p / 0.12) * Math.pow(1 - p, 1.25);
        fronts.push({ p, r: p * reach, life, warm: i === 2 });
      }

      // Wave fronts: a crisp leading edge with a soft wake trailing behind it.
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(1, FLATTEN);
      for (const f of fronts) {
        if (f.r < 2) continue;
        const rgb = f.warm ? ORANGE : BLUE;
        const wake = Math.min(f.r, 46 + f.p * 190);
        const g = ctx.createRadialGradient(0, 0, f.r - wake, 0, 0, f.r);
        g.addColorStop(0, `rgba(${rgb},0)`);
        g.addColorStop(0.72, `rgba(${rgb},${(0.05 * f.life).toFixed(4)})`);
        g.addColorStop(1, `rgba(${rgb},${(0.17 * f.life).toFixed(4)})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, f.r, 0, Math.PI * 2);
        ctx.arc(0, 0, f.r - wake, 0, Math.PI * 2, true);
        ctx.fill();
        ctx.strokeStyle = `rgba(${rgb},${((f.warm ? 0.42 : 0.3) * f.life).toFixed(4)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, f.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Reseller markers: quiet until a front passes, then lit for a moment.
      for (const m of markers) {
        const x = ox + Math.cos(m.a) * m.d * reach;
        const y = oy + Math.sin(m.a) * m.d * reach * FLATTEN;
        if (x < -12 || x > w + 12 || y < -12 || y > h + 12) continue;
        if (Math.abs(y - oy) < 24) continue; // keep the gate's own line and labels clear
        let lit = 0;
        for (const f of fronts) {
          const behind = f.p - m.d; // how far the front is past this marker
          if (behind >= 0 && behind < 0.09) lit = Math.max(lit, (1 - behind / 0.09) * Math.min(1, f.life * 1.6));
        }
        const rgb = m.warm ? ORANGE : BLUE;
        const fade = 1 - m.d * 0.45;
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(${rgb},${((0.2 + 0.5 * lit) * fade).toFixed(4)})`;
        ctx.beginPath();
        ctx.ellipse(x, y, 5 + lit * 5, (5 + lit * 5) * FLATTEN, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(${rgb},${((0.28 + 0.6 * lit) * fade).toFixed(4)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.4 + lit * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < FRAME_MS - 4) return; // tolerance: a 60Hz frame lands right on the threshold
      last = now;
      draw(now / 1000);
    };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const sync = () => {
      stop();
      if (motion.matches) { draw(9); return; } // one still frame, mid-travel
      if (visible) raf = requestAnimationFrame(frame);
    };

    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }, { rootMargin: '80px' });
    // Redraw straight away so a resize never shows a cleared canvas.
    const ro = new ResizeObserver(() => { measure(); draw(motion.matches ? 9 : performance.now() / 1000); });
    measure();
    draw(9);
    io.observe(host);
    ro.observe(host);
    motion.addEventListener('change', sync);
    return () => {
      stop();
      io.disconnect();
      ro.disconnect();
      motion.removeEventListener('change', sync);
    };
  }, [origin]);

  return <canvas ref={ref} className={className} aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }} />;
}
