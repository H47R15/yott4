// Cloudflare Turnstile: invisible unless Cloudflare wants the visitor to click a checkbox.
// The API verifies every token with Cloudflare (siteverify) before acting.
import { useCallback, useEffect, useRef } from 'react';
import i18n from '../i18n/index.js';

let loading;
function load() {
  if (window.turnstile) return Promise.resolve();
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { loading = undefined; reject(new Error(i18n.t('portal.common.errors.checkLoad'))); };
    document.head.append(s);
  });
  return loading;
}

export function useTurnstile(siteKey, action) {
  const box = useRef(null);
  const widget = useRef(null);
  const pending = useRef(null);

  useEffect(() => {
    if (!siteKey) return undefined;
    let gone = false;
    load().then(() => {
      if (gone || !box.current) return;
      widget.current = window.turnstile.render(box.current, {
        sitekey: siteKey,
        action,
        theme: 'dark',
        appearance: 'interaction-only',
        execution: 'execute',
        callback: (token) => { pending.current?.resolve(token); pending.current = null; },
        'error-callback': () => { pending.current?.reject(new Error(i18n.t('portal.common.errors.checkFailed'))); pending.current = null; return true; },
        'timeout-callback': () => { pending.current?.reject(new Error(i18n.t('portal.common.errors.checkTimeout'))); pending.current = null; },
      });
    }).catch(() => {});
    return () => {
      gone = true;
      if (widget.current != null) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, action]);

  // A fresh single-use token for each request.
  const getToken = useCallback(() => {
    if (!siteKey) return Promise.resolve('');
    return new Promise((resolve, reject) => {
      const t = window.turnstile;
      if (!t || widget.current == null) { reject(new Error(i18n.t('portal.common.errors.checkLoading'))); return; }
      pending.current = { resolve, reject };
      t.reset(widget.current);
      t.execute(widget.current);
    });
  }, [siteKey]);

  return { box, getToken };
}
