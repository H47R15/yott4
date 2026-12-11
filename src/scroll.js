// Tiny scroll engine: Lenis smooth scrolling + a single rAF loop that writes
// scroll progress into CSS custom properties, so React never re-renders on scroll.
import Lenis from 'lenis';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
let lenis;

export function startScroll() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    lenis = new Lenis({ duration: 1.25, easing: (t) => 1 - Math.pow(1 - t, 4), smoothWheel: true });
    if (import.meta.env.DEV) window.__lenis = lenis;
  }

  // Reveal-on-enter for [data-reveal]
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }),
    { rootMargin: '0px 0px -12% 0px', threshold: 0.12 }
  );
  document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));

  let raf;
  const loop = (time) => {
    lenis?.raf(time);
    const vh = window.innerHeight;
    const y = window.scrollY;
    document.documentElement.style.setProperty('--scroll', y.toFixed(1));

    // data-progress="view": 0 when the top enters the bottom of the screen, 1 when the bottom leaves the top.
    // data-progress="pin": 0 when the section top hits the top of the screen, 1 when its bottom hits the bottom.
    document.querySelectorAll('[data-progress]').forEach((el) => {
      const r = el.getBoundingClientRect();
      const mode = el.dataset.progress;
      const p = mode === 'pin'
        ? clamp(-r.top / Math.max(1, r.height - vh))
        : clamp((vh - r.top) / (r.height + vh));
      el.style.setProperty('--p', p.toFixed(4));
      if (el.dataset.hscroll !== undefined) {
        const track = el.querySelector('[data-track]');
        if (track) {
          const dist = track.scrollWidth - (track.parentElement?.clientWidth || document.documentElement.clientWidth);
          track.style.transform = `translate3d(${(-dist * p).toFixed(1)}px,0,0)`;
        }
      }
    });
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return () => { cancelAnimationFrame(raf); io.disconnect(); lenis?.destroy(); lenis = undefined; };
}

export function scrollTo(target) {
  if (lenis) lenis.scrollTo(target, { offset: -20, duration: 1.6 });
  else document.querySelector(target)?.scrollIntoView({ behavior: 'smooth' });
}

// Instant jump to a section by hash, for arriving on the page with one in the URL.
export function jumpTo(hash) {
  let el = null;
  try { el = document.getElementById(decodeURIComponent(hash.slice(1))); } catch { /* malformed hash */ }
  if (!el) return;
  if (lenis) lenis.scrollTo(el, { offset: -20, immediate: true, force: true });
  else el.scrollIntoView();
}

// Freeze page scrolling (used while the login sits over the hero).
export function lockScroll(locked) {
  document.documentElement.classList.toggle('scroll-locked', locked);
  if (locked) lenis?.stop(); else lenis?.start();
}
