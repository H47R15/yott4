// Minimal history router: lets the home page open /login in place, so the hero shader keeps running.
import { useEffect, useState } from 'react';

const current = () => location.pathname.replace(/\/+$/, '') || '/';

export function navigate(path, state = {}) {
  if (current() === path) return;
  history.pushState(state, '', path);
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
}

export function usePath() {
  const [path, setPath] = useState(current);
  useEffect(() => {
    const on = () => setPath(current());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}
