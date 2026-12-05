import type { Locale } from "@/content"

type Entry = { month: string; mine: boolean }

function monthsBetween(first: string, last: string): string[] {
  const out: string[] = []
  let [year, month] = first.split("-").map(Number)
  const [endYear, endMonth] = last.split("-").map(Number)
  while (year < endYear || (year === endYear && month <= endMonth)) {
    out.push(`${year}-${String(month).padStart(2, "0")}`)
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return out
}

/**
 * The community's year as a print: one column per month, one dot per event,
 * stacked from the bottom. Every event is a ring; this member's are solid
 * purple. The deck's timeline pops the rings in, then fills the member's
 * dots one by one (`[data-year-dot]`, `[data-mine]`).
 */
export function YearDots({
  timeline,
  locale,
  compact = false,
}: {
  timeline: ReadonlyArray<Entry>
  locale: Locale
  compact?: boolean
}) {
  if (timeline.length === 0) return null
  const months = monthsBetween(
    timeline[0].month,
    timeline[timeline.length - 1].month
  )
  const columns = new Map(months.map((m) => [m, [] as Entry[]]))
  for (const entry of timeline) columns.get(entry.month)?.push(entry)
  const tallest = Math.max(...[...columns.values()].map((c) => c.length), 1)

  const cell = 10
  const label = compact ? 0 : 17
  const width = months.length * cell
  const height = tallest * cell + label
  const short = new Intl.DateTimeFormat(locale === "es" ? "es-SV" : "en-US", {
    month: "short",
  })
  // Every third month gets a name, and the year shows where it starts or
  // changes: "ago / 2025 … feb / 2026" reads at a glance.
  let lastYear = ""
  const labels = months.map((month, col) => {
    if (col % 3 !== 0) return null
    const year = month.slice(0, 4)
    const name = short
      .format(new Date(`${month}-15T12:00:00`))
      .replace(".", "")
      .toLowerCase()
    const showYear = year !== lastYear
    lastYear = year
    return { name, year: showYear ? year : null }
  })

  let order = 0
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio={compact ? "xMinYMax meet" : undefined}
      className={
        compact
          ? "block h-full w-full overflow-visible"
          : "block h-auto w-full overflow-visible"
      }
      aria-hidden
    >
      {months.map((month, col) => {
        const cx = col * cell + cell / 2
        return (
          <g key={month}>
            {(columns.get(month) ?? []).map((entry, row) => {
              const cy = tallest * cell - row * cell - cell / 2
              const key = order++
              return entry.mine ? (
                <circle
                  key={key}
                  data-year-dot
                  data-mine
                  cx={cx}
                  cy={cy}
                  r={4.1}
                  className="fill-purple transition-[r] duration-500"
                />
              ) : (
                <circle
                  key={key}
                  data-year-dot
                  cx={cx}
                  cy={cy}
                  r={3.1}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.1}
                  strokeOpacity={0.35}
                />
              )
            })}
            {compact || !labels[col] ? null : (
              <text
                x={cx - cell / 2 + 0.5}
                y={tallest * cell + 7.5}
                className="fill-current text-[5.4px] font-semibold"
              >
                <tspan>{labels[col]?.name}</tspan>
                {labels[col]?.year ? (
                  <tspan
                    x={cx - cell / 2 + 0.5}
                    dy={6.5}
                    className="font-normal opacity-60"
                  >
                    {labels[col]?.year}
                  </tspan>
                ) : null}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
