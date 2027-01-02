"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A sheet drawn at a fixed width, as on paper, scaled to fill the space it has. On a narrow phone it stops
 * shrinking before the figures become unreadable and scrolls sideways instead.
 */
export function FitWidth({ width, children }: { width: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1.8, Math.max(0.5, entry.contentRect.width / width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div ref={box} className="w-full overflow-x-auto print:overflow-visible">
      <div className="mx-auto w-fit shadow-lg print:![zoom:1] print:shadow-none" style={{ zoom: scale }}>
        {children}
      </div>
    </div>
  );
}
