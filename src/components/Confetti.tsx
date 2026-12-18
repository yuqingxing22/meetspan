import { useMemo, useState } from "react";

const COLORS = ["var(--brand)", "var(--tod-day)", "var(--tod-dawn)", "var(--tod-dusk)", "var(--tod-sky)", "#34c98a"];

/**
 * A single burst of paper for the few real "done" moments (poll created, time
 * locked in). Pure CSS; removes itself when it has fallen, and stays out of
 * the way of people who asked for less motion (see motion.css).
 */
export default function Confetti({ count = 28 }: { count?: number }) {
  const [gone, setGone] = useState(false);
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
        const reach = 70 + Math.random() * 110;
        return {
          x: Math.cos(angle) * reach,
          y: Math.sin(angle) * reach * 0.7 - 40,
          r: Math.round(Math.random() * 540 - 270),
          d: Math.round(Math.random() * 140),
          c: COLORS[i % COLORS.length],
          w: 5 + Math.round(Math.random() * 4),
          round: i % 3 === 0,
        };
      }),
    [count]
  );
  if (gone) return null;
  return (
    <span className="confetti" aria-hidden="true" onAnimationEnd={(e) => e.target === e.currentTarget && setGone(true)}>
      {pieces.map((p, i) => (
        <i
          key={i}
          style={{
            ["--x" as string]: `${p.x}px`,
            ["--y" as string]: `${p.y}px`,
            ["--r" as string]: `${p.r}deg`,
            animationDelay: `${p.d}ms`,
            background: p.c,
            width: p.w,
            height: p.round ? p.w : p.w * 1.8,
            borderRadius: p.round ? "50%" : 2,
          }}
        />
      ))}
    </span>
  );
}
