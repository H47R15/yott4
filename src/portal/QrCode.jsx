import qrcode from 'qrcode-generator';
import { useTranslation } from 'react-i18next';

// A plain SVG QR code: one path of dark squares, with the quiet zone scanners need.
export default function QrCode({ value, size = 168, label }) {
  const { t } = useTranslation();
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  const q = 3;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  return (
    <svg className="pt-qr" viewBox={`0 0 ${n + q * 2} ${n + q * 2}`} width={size} height={size} role="img" aria-label={label ?? t('portal.onboarding.qr.label')} shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={d} fill="#0a0e16" />
    </svg>
  );
}
