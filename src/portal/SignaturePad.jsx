import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { useTranslation } from 'react-i18next';

// Draw with a finger, pen or mouse. Strokes are lists of [x, y] in CSS pixels, which is what the server stores.
// rotated: the pad is shown turned 90 degrees clockwise (phone held sideways while the page is upright).
const MIN_STEP = 1.5;

function paint(ctx, strokes, w, h, dpr) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0a0e16';
  for (const st of strokes) {
    ctx.beginPath();
    ctx.moveTo(st[0][0], st[0][1]);
    if (st.length === 1) ctx.lineTo(st[0][0] + 0.1, st[0][1]);
    for (let i = 1; i < st.length - 1; i++) {
      const [ax, ay] = st[i]; const [bx, by] = st[i + 1];
      ctx.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
    }
    if (st.length > 1) ctx.lineTo(...st[st.length - 1]);
    ctx.stroke();
  }
}

// Fit strokes drawn on another screen (the phone) into this box, keeping their shape.
export function fitStrokes(strokes, w, h, pad = 14) {
  const pts = strokes.flat();
  if (!pts.length) return strokes;
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs); const y0 = Math.min(...ys);
  const sw = Math.max(...xs) - x0 || 1; const sh = Math.max(...ys) - y0 || 1;
  const k = Math.min((w - pad * 2) / sw, (h - pad * 2) / sh, 1.4);
  const ox = (w - sw * k) / 2; const oy = (h - sh * k) / 2;
  return strokes.map((st) => st.map(([x, y]) => [Math.round(((x - x0) * k + ox) * 10) / 10, Math.round(((y - y0) * k + oy) * 10) / 10]));
}

const SignaturePad = forwardRef(function SignaturePad({ onChange, rotated = false, disabled = false, className = '', label }, ref) {
  const { t } = useTranslation();
  const canvas = useRef(null);
  const strokes = useRef([]);
  const drawing = useRef(null);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const off = useRef(disabled);
  useEffect(() => { off.current = disabled; }, [disabled]);

  const redraw = () => {
    const { w, h, dpr } = size.current;
    const ctx = canvas.current?.getContext('2d');
    if (ctx) paint(ctx, strokes.current, w, h, dpr);
  };

  useImperativeHandle(ref, () => ({
    clear() { strokes.current = []; redraw(); onChange?.([]); },
    load(next) { strokes.current = fitStrokes(next, size.current.w, size.current.h); redraw(); onChange?.(strokes.current); },
    get strokes() { return strokes.current; },
  }));

  useEffect(() => {
    const el = canvas.current;
    const fit = () => {
      // offsetWidth/Height ignore CSS transforms, so this is the pad's own size even when it is rotated.
      const w = el.offsetWidth; const h = el.offsetHeight; const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (!w || !h) return;
      const old = size.current;
      el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
      size.current = { w, h, dpr };
      if (old.w && (old.w !== w || old.h !== h) && strokes.current.length) strokes.current = fitStrokes(strokes.current, w, h);
      redraw();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // touch-action: none (in the CSS) keeps the page still while drawing; older iOS Safari also needs the
    // touch events themselves cancelled, which React can't do (its touch listeners are passive).
    const hold = (e) => { if (!off.current && e.cancelable) e.preventDefault(); };
    el.addEventListener('touchstart', hold, { passive: false });
    el.addEventListener('touchmove', hold, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('touchstart', hold); el.removeEventListener('touchmove', hold); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect();
    const [x, y] = rotated ? [e.clientY - r.top, r.right - e.clientX] : [e.clientX - r.left, e.clientY - r.top];
    const { w, h } = size.current;
    return [Math.round(Math.min(Math.max(x, 0), w) * 10) / 10, Math.round(Math.min(Math.max(y, 0), h) * 10) / 10];
  };

  const down = (e) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    // Starting to sign closes the on-screen keyboard, so the whole pad is in view.
    const active = document.activeElement;
    if (active && active !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) active.blur();
    try { canvas.current.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
    drawing.current = e.pointerId;
    strokes.current = [...strokes.current, [point(e)]];
    redraw();
  };
  const move = (e) => {
    if (drawing.current !== e.pointerId) return;
    e.preventDefault();
    const st = strokes.current[strokes.current.length - 1];
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) {
      const p = point(ev); const last = st[st.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= MIN_STEP) st.push(p);
    }
    redraw();
  };
  const up = (e) => {
    if (drawing.current !== e.pointerId) return;
    drawing.current = null;
    onChange?.(strokes.current);
  };

  return (
    <canvas ref={canvas} className={`pt-sigpad ${className}`} role="img" aria-label={label ?? t('portal.onboarding.signaturePad.label')}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
  );
});

export default SignaturePad;

// Enough ink to count as a signature (the server checks the same thing).
export function looksSigned(strokes) {
  const pts = strokes.flat();
  if (pts.length < 8) return false;
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) >= 30;
}
