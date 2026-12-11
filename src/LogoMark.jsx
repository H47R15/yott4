import { useId } from 'react';

/* Linked pair: two interlocked links. The white link is masked where the
   green one passes over it, so the weave works on any background. */
export default function LogoMark({ className = 'logo__mark' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={className} viewBox="1 8 46 32" aria-hidden="true">
      <mask id={`lm${id}`} maskUnits="userSpaceOnUse" x="-10" y="-10" width="68" height="68">
        <rect x="-10" y="-10" width="68" height="68" fill="#fff" />
        <path d="M26.96 12.99A8.5 8.5 0 0 1 26.13 26.63" fill="none" stroke="#000" strokeWidth="8" />
      </mask>
      <g fill="none" strokeWidth="5">
        <rect x="4" y="11" width="26" height="17" rx="8.5" stroke="currentColor" />
        <rect x="18" y="20" width="26" height="17" rx="8.5" stroke="var(--ink, #e9f2ec)" mask={`url(#lm${id})`} />
      </g>
    </svg>
  );
}

