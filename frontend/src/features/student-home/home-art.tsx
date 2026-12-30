/** Pictures of the home page, drawn in code so they stay sharp and load with the page. Decoration only: hidden from screen readers. */

const INK = "#1f201c";

/** A desk calendar with a graduation cap. With `day`, its page shows the student's next date. */
export function CalendarArt({ day, month, className }: { day?: string; month?: string; className?: string }) {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="art-page" x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f4ead9" />
        </linearGradient>
        <linearGradient id="art-head" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff9d76" />
          <stop offset="1" stopColor="#e8623f" />
        </linearGradient>
        <linearGradient id="art-cap" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4a4b44" />
          <stop offset="1" stopColor={INK} />
        </linearGradient>
      </defs>
      <ellipse cx="82" cy="149" rx="58" ry="7" fill={INK} opacity="0.13" />
      <g transform="rotate(-7 80 96)">
        {/* The darker slab behind gives the calendar its thickness. */}
        <rect x="30" y="51" width="104" height="96" rx="20" fill="#c9502f" />
        <rect x="24" y="46" width="104" height="96" rx="20" fill="url(#art-page)" />
        <path d="M24 74V66a20 20 0 0 1 20-20h64a20 20 0 0 1 20 20v8z" fill="url(#art-head)" />
        {[50, 102].map((x) => (
          <rect key={x} x={x - 4} y="36" width="8" height="22" rx="4" fill={INK} />
        ))}
        {day ? (
          <>
            <text x="76" y="116" textAnchor="middle" fontSize="42" fontWeight="700" fill={INK}>
              {day}
            </text>
            <text x="76" y="133" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="#6b5f4e">
              {month}
            </text>
          </>
        ) : (
          [0, 1, 2].map((row) =>
            [0, 1, 2, 3].map((column) => (
              <rect key={`${row}-${column}`} x={37 + column * 20.5} y={84 + row * 17.5} width="15" height="12" rx="4.5" fill={row === 1 && column === 2 ? "#e8623f" : "#e6d9c3"} />
            )),
          )
        )}
      </g>
      <g transform="rotate(12 118 34)">
        <path d="M98 36v14c0 6 9 10 20 10s20-4 20-10V36z" fill={INK} />
        <path d="M118 14 84 31l34 17 34-17z" fill="url(#art-cap)" />
        <path d="M118 31l25 7v16" fill="none" stroke="#f5c451" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="143" cy="57" r="4.5" fill="#f5c451" />
      </g>
      <path d="M22 18l3.4 8.6L34 30l-8.6 3.4L22 42l-3.4-8.6L10 30l8.6-3.4z" fill="#f5c451" />
    </svg>
  );
}

/** Score bars with a tick: the attendance report. */
export function ReportArt({ className }: { className?: string }) {
  const bars = [
    { x: 14, top: 58, front: "#ffffff", side: "#e9c3d1", lid: "#fff6f9" },
    { x: 54, top: 36, front: "#f5c451", side: "#cf9a22", lid: "#ffe09a" },
    { x: 94, top: 14, front: "#3b3c36", side: INK, lid: "#5d5e56" },
  ];
  return (
    <svg viewBox="0 0 150 112" aria-hidden="true" className={className}>
      <ellipse cx="74" cy="105" rx="68" ry="6" fill={INK} opacity="0.1" />
      {bars.map(({ x, top, front, side, lid }) => (
        <g key={x}>
          <path d={`M${x + 26} ${top}l9 -7V${97}l-9 7z`} fill={side} />
          <path d={`M${x} ${top}l9 -7h26l-9 7z`} fill={lid} />
          <rect x={x} y={top} width="26" height={104 - top} fill={front} />
        </g>
      ))}
      <circle cx="34" cy="28" r="17" fill="#3f9a6c" />
      <path d="M26 28.5l5.5 5.5L42.5 22.5" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
