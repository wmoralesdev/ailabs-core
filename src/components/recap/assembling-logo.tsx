import { LOGO_GRID, logoDots } from "@/lib/logo-dots"
import type { LogoName } from "@/lib/logo-dots"

/**
 * A tool's mark printed as halftone, the same grid as `HalftoneLogo`. Each
 * dot carries `[data-assemble]` so the deck's timeline can scatter them and
 * let them settle into the mark, like the home hero. Without the timeline
 * the mark simply sits in place. Dots take the text colour.
 */
export function AssemblingLogo({
  name,
  className = "",
}: {
  name: LogoName
  className?: string
}) {
  const dots = logoDots[name]
    .map((c, i) => ({
      cx: (i % LOGO_GRID) + 0.5,
      cy: Math.floor(i / LOGO_GRID) + 0.5,
      r: c / 99 < 0.08 ? 0 : 0.46 * Math.sqrt(c / 99),
    }))
    .filter((d) => d.r > 0)
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${LOGO_GRID} ${LOGO_GRID}`}
      className={`overflow-visible ${className}`}
    >
      {dots.map((d, i) => (
        <circle
          key={i}
          data-assemble
          cx={d.cx}
          cy={d.cy}
          r={d.r}
          className="fill-current"
        />
      ))}
    </svg>
  )
}
