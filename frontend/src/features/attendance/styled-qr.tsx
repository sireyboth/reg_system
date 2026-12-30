import { useMemo } from "react";
import QRCode from "qrcode";

/** Size of a finder pattern (the three corner squares a camera looks for) in every QR code. */
const FINDER = 7;
const DOT = 0.96;
const DOT_RADIUS = 0.38;

/** One rounded dot as a piece of an SVG path. */
function dot(x: number, y: number) {
  const side = DOT - 2 * DOT_RADIUS;
  const r = DOT_RADIUS;
  return `M${x + 0.02 + r} ${y + 0.02}h${side}a${r} ${r} 0 0 1 ${r} ${r}v${side}a${r} ${r} 0 0 1 -${r} ${r}h-${side}a${r} ${r} 0 0 1 -${r} -${r}v-${side}a${r} ${r} 0 0 1 ${r} -${r}z`;
}

/**
 * QR code with rounded navy dots and the Registrar's Office logo in the middle. The logo hides about 4% of the code;
 * level Q can lose 25% and still be read. Keep it dark on white, and the logo no larger, or phones stop reading it.
 */
export function StyledQr({ value, label, className }: { value: string; label: string; className?: string }) {
  const { size, path, logo } = useMemo(() => {
    const { size, data } = QRCode.create(value, { errorCorrectionLevel: "Q" }).modules;
    const hole = Math.ceil(size * 0.1) * 2 + 1; // odd, like the code itself, so it is exactly centred
    const from = (size - hole) / 2;
    const inHole = (n: number) => n >= from && n < from + hole;
    let path = "";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const finder = (x < FINDER && (y < FINDER || y >= size - FINDER)) || (x >= size - FINDER && y < FINDER);
        if (data[y * size + x] && !finder && !(inHole(x) && inHole(y))) path += dot(x, y);
      }
    }
    return { size, path, logo: { at: from + 0.5, side: hole - 1 } };
  }, [value]);

  return (
    <svg viewBox={`-1 -1 ${size + 2} ${size + 2}`} role="img" aria-label={label} className={className} fill="#14224f">
      <path d={path} />
      {[[0, 0], [size - FINDER, 0], [0, size - FINDER]].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x + 0.5} y={y + 0.5} width={6} height={6} rx={1.9} fill="none" stroke="#14224f" />
          <rect x={x + 2} y={y + 2} width={3} height={3} rx={1} />
        </g>
      ))}
      <image href="/Logo-registrar.png" x={logo.at} y={logo.at} width={logo.side} height={logo.side} />
    </svg>
  );
}
