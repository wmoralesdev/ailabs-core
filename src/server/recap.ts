import { auth, clerkClient } from "@clerk/tanstack-react-start/server"
import { createServerFn } from "@tanstack/react-start"

import { neon } from "@neondatabase/serverless"

import { isRecapEnabled } from "@/lib/recap-flag"

/**
 * Community recap ("Wrapped") data. `scripts/recap-build.mts` merges the
 * Luma guest scrape with the Neon credit tables offline and
 * `scripts/recap-load.mts` loads the result into the `recap_*` tables. Each
 * request reads only the signed-in person's rows plus community counts;
 * nothing is written.
 */

type RecapCredit = { p: string; c: number; a: number }
type RecapAttendance = {
  e: string
  s: "attended" | "waitlist" | "other"
  co: string | null
  cr: RecapCredit[]
}
type RecapEventMeta = {
  id: string
  name: string
  start: string | null
  city: string | null
  country: string | null
  url: string | null
  attendees: number
}
type RecapSource = {
  name: string | null
  generatedAt: string
  attendance: RecapAttendance[]
  events: RecapEventMeta[]
  communitySize: number
  peopleMet: number
}

function database() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL is not set")
  return neon(url)
}

/** Everything one recap needs, in one round trip after the lookup. */
async function loadRecap(email: string): Promise<RecapSource | null> {
  const sql = database()
  const [person, attendance, events, community, met, meta] =
    await sql.transaction(
      [
        sql`select name from recap_people where email = ${email}`,
        sql`select event_id as e, status as s, company as co, credits as cr
            from recap_attendance where email = ${email}`,
        sql`select id, name, start, city, country, url, attendees
            from recap_events`,
        sql`select count(*)::int as n from recap_people`,
        sql`select count(distinct other.email)::int as n
            from recap_attendance mine
            join recap_attendance other
              on other.event_id = mine.event_id
             and other.status = 'attended'
             and other.email <> mine.email
            where mine.email = ${email} and mine.status = 'attended'`,
        sql`select value from recap_meta where key = 'generated_at'`,
      ],
      { readOnly: true }
    )
  if (person.length === 0) return null
  return {
    name: (person[0].name as string | null) ?? null,
    generatedAt: (meta[0]?.value as string | undefined) ?? "",
    attendance: attendance as RecapAttendance[],
    events: events as RecapEventMeta[],
    communitySize: community[0].n as number,
    peopleMet: met[0].n as number,
  }
}

export type RecapCreditLine = {
  pool: string
  claimed: number
  allocated: number
}
export type RecapEventEntry = {
  id: string
  name: string
  start: string | null
  city: string | null
  country: string | null
  url: string | null
  credits: RecapCreditLine[]
}
/** Tools with a halftone mark in `src/lib/logo-dots.ts`. */
export type RecapTool =
  | "cursor"
  | "codex"
  | "openai"
  | "spacexai"
  | "elevenlabs"
  | "notion"
  | "claude"

/** Which tool an event was about, read from its name. */
const TOOL_PATTERNS: ReadonlyArray<[RecapTool, RegExp]> = [
  ["cursor", /cursor/i],
  ["codex", /codex/i],
  ["openai", /openai|devday/i],
  ["spacexai", /grok/i],
  ["elevenlabs", /eleven/i],
  ["notion", /notion/i],
  ["claude", /claude/i],
]

export type RecapStats = {
  eventsAttended: number
  eventsWaitlisted: number
  creditsClaimed: number
  creditsAllocated: number
  pools: RecapCreditLine[]
  firstEventStart: string | null
  lastEventStart: string | null
  topCity: string | null
  topCompany: string | null
  communitySize: number
  communityEvents: number
  /** Share of the community's events this person attended, 0 to 100. */
  participationPercent: number
  /** Distinct people who attended at least one of the same events. */
  peopleMet: number
  firstEvent: RecapEventHighlight | null
  biggestEvent: RecapEventHighlight | null
  busiestMonth: { month: string; events: number } | null
  /** Every dated community event in order; `mine` marks this member's. */
  timeline: Array<{ month: string; mine: boolean }>
  topTool: { id: RecapTool; events: number } | null
  /** Longest run of consecutive months with at least one event. */
  streakMonths: number
}
export type RecapEventHighlight = {
  name: string
  start: string | null
  attendees: number
}
export type MyRecap = {
  name: string | null
  generatedAt: string
  stats: RecapStats
  events: RecapEventEntry[]
}
export type RecapResult =
  | { status: "ok"; recap: MyRecap }
  | { status: "unauthenticated" }
  | { status: "not_found" }

const norm = (email: string) => email.trim().toLowerCase()

function monthAfter(month: string): string {
  const [year, m] = month.split("-").map(Number)
  return m === 12
    ? `${year + 1}-01`
    : `${year}-${String(m + 1).padStart(2, "0")}`
}

function personRecap(source: RecapSource): MyRecap {
  const eventsById = new Map(source.events.map((e) => [e.id, e]))
  const communityEvents = source.events.filter((e) => e.attendees > 0).length
  const attended = source.attendance.filter((a) => a.s === "attended")
  const waitlisted = source.attendance.filter((a) => a.s === "waitlist")

  const events: RecapEventEntry[] = attended
    .map((a) => {
      const meta = eventsById.get(a.e)
      return {
        id: a.e,
        name: meta?.name ?? "",
        start: meta?.start ?? null,
        city: meta?.city ?? null,
        country: meta?.country ?? null,
        url: meta?.url ?? null,
        credits: a.cr.map((cr) => ({
          pool: cr.p,
          claimed: cr.c,
          allocated: cr.a,
        })),
      }
    })
    .sort((a, b) => (a.start ?? "￿").localeCompare(b.start ?? "￿"))

  const dated = events.filter((e) => e.start)
  const poolTotals = new Map<string, RecapCreditLine>()
  let claimed = 0
  let allocated = 0
  // Attended events plus rows that only carry credits (replacement codes).
  const creditRows = source.attendance.filter(
    (a) => a.s === "attended" || a.cr.some((cr) => cr.c > 0)
  )
  for (const a of creditRows) {
    for (const cr of a.cr) {
      const cur = poolTotals.get(cr.p) ?? {
        pool: cr.p,
        claimed: 0,
        allocated: 0,
      }
      cur.claimed += cr.c
      cur.allocated += cr.a
      poolTotals.set(cr.p, cur)
      claimed += cr.c
      allocated += cr.a
    }
  }

  const cityCount = new Map<string, number>()
  const companyCount = new Map<string, number>()
  for (const a of attended) {
    const meta = eventsById.get(a.e)
    if (meta?.city)
      cityCount.set(meta.city, (cityCount.get(meta.city) ?? 0) + 1)
    if (a.co) {
      const key = a.co.trim().toLowerCase()
      // Registration answers include placeholders like "n/a"; skip them.
      if (key.length >= 3 && !/^(n\/?a|none|no|-)$/i.test(key)) {
        companyCount.set(key, (companyCount.get(key) ?? 0) + 1)
      }
    }
  }
  const topOf = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

  const participationPercent =
    attended.length === 0 || communityEvents === 0
      ? 0
      : Math.max(
          1,
          Math.min(100, Math.round((attended.length / communityEvents) * 100))
        )

  const mine = new Set(attended.map((a) => a.e))
  const timeline = source.events
    .filter((e) => e.start && e.attendees > 0)
    .sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""))
    .map((e) => ({ month: (e.start ?? "").slice(0, 7), mine: mine.has(e.id) }))

  const myEvents = attended
    .map((a) => eventsById.get(a.e))
    .filter((e): e is RecapEventMeta => Boolean(e))
  const toolCount = new Map<RecapTool, number>()
  for (const e of myEvents) {
    for (const [tool, pattern] of TOOL_PATTERNS) {
      if (pattern.test(e.name))
        toolCount.set(tool, (toolCount.get(tool) ?? 0) + 1)
    }
  }
  const topToolEntry = [...toolCount.entries()].sort(
    (a, b) => b[1] - a[1]
  )[0] as [RecapTool, number] | undefined
  const topTool = topToolEntry
    ? { id: topToolEntry[0], events: topToolEntry[1] }
    : null

  const months = [...new Set(dated.map((e) => (e.start ?? "").slice(0, 7)))]
  let streak = months.length > 0 ? 1 : 0
  let run = 1
  for (let i = 1; i < months.length; i++) {
    run = monthAfter(months[i - 1]) === months[i] ? run + 1 : 1
    streak = Math.max(streak, run)
  }

  const highlight = (id: string): RecapEventHighlight | null => {
    const meta = eventsById.get(id)
    return meta
      ? { name: meta.name, start: meta.start, attendees: meta.attendees }
      : null
  }
  const biggest = [...attended].sort(
    (a, b) =>
      (eventsById.get(b.e)?.attendees ?? 0) -
      (eventsById.get(a.e)?.attendees ?? 0)
  )[0] as RecapAttendance | undefined
  const firstDated = dated[0] as RecapEventEntry | undefined

  const monthCount = new Map<string, number>()
  for (const e of dated) {
    const key = (e.start ?? "").slice(0, 7)
    monthCount.set(key, (monthCount.get(key) ?? 0) + 1)
  }
  const busiest = [...monthCount.entries()].sort((a, b) => b[1] - a[1])[0] as
    [string, number] | undefined

  return {
    name: source.name,
    generatedAt: source.generatedAt,
    stats: {
      eventsAttended: attended.length,
      eventsWaitlisted: waitlisted.length,
      creditsClaimed: claimed,
      creditsAllocated: allocated,
      pools: [...poolTotals.values()].sort((a, b) => b.claimed - a.claimed),
      firstEventStart: dated[0]?.start ?? null,
      lastEventStart: dated[dated.length - 1]?.start ?? null,
      topCity: topOf(cityCount),
      topCompany: topOf(companyCount),
      communitySize: source.communitySize,
      communityEvents,
      participationPercent,
      peopleMet: source.peopleMet,
      firstEvent: firstDated ? highlight(firstDated.id) : null,
      biggestEvent: biggest ? highlight(biggest.e) : null,
      busiestMonth: busiest ? { month: busiest[0], events: busiest[1] } : null,
      timeline,
      topTool,
      streakMonths: streak,
    },
    events,
  }
}

export const getMyRecap = createServerFn({ method: "GET" }).handler(
  async (): Promise<RecapResult> => {
    if (!isRecapEnabled()) {
      return { status: "not_found" }
    }
    const { isAuthenticated, userId } = await auth()
    if (!isAuthenticated || !userId) {
      return { status: "unauthenticated" }
    }
    const client = clerkClient()
    const user = await client.users.getUser(userId)
    const emails = new Set(
      user.emailAddresses
        .filter((e) => e.verification?.status === "verified")
        .map((e) => norm(e.emailAddress))
    )
    const primary = user.primaryEmailAddress?.emailAddress
    if (primary) emails.add(norm(primary))
    if (emails.size === 0) {
      return { status: "not_found" }
    }
    const sql = database()
    const rows = await sql`select email from recap_people
      where email = any(${[...emails]}) limit 1`
    if (rows.length === 0) {
      return { status: "not_found" }
    }
    const source = await loadRecap(rows[0].email as string)
    return source
      ? { status: "ok", recap: personRecap(source) }
      : { status: "not_found" }
  }
)

/**
 * Dev-only preview for reviewing the deck without Clerk keys. Returns the
 * recap of `RECAP_PREVIEW_EMAIL`, or of the most active member when it is
 * unset. Outside `vite dev` it always answers "unavailable".
 */
export const getRecapPreview = createServerFn({ method: "GET" }).handler(
  async (): Promise<
    | { status: "ok"; recap: MyRecap }
    | { status: "unavailable" }
    | { status: "not_found" }
  > => {
    if (
      !import.meta.env.DEV ||
      !isRecapEnabled() ||
      !process.env.DATABASE_URL
    ) {
      return { status: "unavailable" }
    }
    let email = process.env.RECAP_PREVIEW_EMAIL?.trim().toLowerCase()
    if (!email) {
      const sql = database()
      const rows = await sql`select email from recap_attendance
        where status = 'attended'
        group by email order by count(*) desc, email limit 1`
      email = rows[0]?.email as string | undefined
    }
    const source = email ? await loadRecap(email) : null
    return source
      ? { status: "ok", recap: personRecap(source) }
      : { status: "not_found" }
  }
)

/* ---------- the journey ("Tu recorrido"): the figures the zoom story tells ---------- */

/**
 * Rough value of one claimed credit, in US dollars, per pool. Only the
 * signed-in person sees it and the shared video leaves it out. Owner to
 * confirm before launch.
 */
const POOL_USD: Record<string, number> = { CODEX: 50, OPENAI: 50, CURSOR: 20 }
const POOL_LINE: Record<string, string> = {
  CODEX: "Codex y OpenAI",
  OPENAI: "Codex y OpenAI",
  CURSOR: "Cursor",
}

/** The kind of room someone keeps coming back to, read from event names. */
const VIBES: ReadonlyArray<{ name: string; of: string; pattern: RegExp }> = [
  {
    name: "Modo hackatón",
    of: "hackatones o buildathons",
    pattern: /hackathon|buildathon|build week|zero to agent/i,
  },
  {
    name: "Café y laptop",
    of: "cafés o coworks",
    pattern: /cowork|caf[eé]|brew|commons/i,
  },
  {
    name: "Aprender haciendo",
    of: "talleres o labs",
    pattern: /\blab\b|lab:|workshop|session|road to|masterclass|referente/i,
  },
  { name: "Charla y networking", of: "meetups", pattern: /meetup/i },
]

/** Tools with a mark in the story, read from event names and credit pools. */
const JOURNEY_TOOLS: ReadonlyArray<[string, RegExp]> = [
  ["cursor", /cursor/i],
  ["codex", /codex|openai|devday/i],
  ["spacexai", /grok|xai/i],
  ["elevenlabs", /eleven/i],
  ["notion", /notion/i],
  ["devin", /devin|cognition/i],
]
const POOL_TOOL: Record<string, string> = {
  CODEX: "codex",
  OPENAI: "codex",
  CURSOR: "cursor",
}

export type RecapJourney = {
  /** First name only, as the story greets people. */
  name: string
  attended: number
  /** People whose first event came on a later day than this person's. */
  after: number
  /** Nobody in the community had an earlier first event. */
  founder: boolean
  /** Share of active members with as many events or more, 1 to 100. */
  top: number
  months: number
  /** Date in words, event name, people in the room. */
  first: [string, string, number]
  met: number
  /** Most events shared with one same person. */
  close: number
  vibe: { name: string; n: number; of: string } | null
  tools: string[]
  credits: { total: number; lines: Array<[string, number]> }
}
export type RecapJourneyResult =
  | { status: "ok"; journey: RecapJourney }
  | { status: "unauthenticated" | "not_found" | "no_events" | "unavailable" }

const longDate = new Intl.DateTimeFormat("es-SV", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/El_Salvador",
})

async function loadJourney(email: string): Promise<RecapJourneyResult> {
  const source = await loadRecap(email)
  if (!source) return { status: "not_found" }
  const sql = database()
  const [arrivals, rank, closest] = await sql.transaction(
    [
      sql`with firsts as (
            select a.email,
                   min((e.start::timestamptz at time zone 'America/El_Salvador')::date) as d
              from recap_attendance a
              join recap_events e on e.id = a.event_id
             where a.status = 'attended' and e.start is not null
             group by a.email)
          select count(*) filter (where f.d > m.d)::int as after,
                 count(*) filter (where f.d < m.d)::int as before
            from firsts f, (select d from firsts where email = ${email}) m`,
      sql`with counts as (
            select email, count(*)::int as n from recap_attendance
             where status = 'attended' group by email)
          select count(*) filter (
                   where n >= (select n from counts where email = ${email}))::int as at_least,
                 count(*)::int as active
            from counts`,
      sql`select count(*)::int as n
            from recap_attendance mine
            join recap_attendance other
              on other.event_id = mine.event_id
             and other.status = 'attended'
             and other.email <> mine.email
           where mine.email = ${email} and mine.status = 'attended'
           group by other.email
           order by n desc
           limit 1`,
    ],
    { readOnly: true }
  )

  const byId = new Map(source.events.map((e) => [e.id, e]))
  const attended = source.attendance
    .filter((a) => a.s === "attended")
    .map((a) => ({ a, e: byId.get(a.e) }))
    .filter((x): x is { a: RecapAttendance; e: RecapEventMeta } => Boolean(x.e))
    .sort((x, y) => (x.e.start ?? "￿").localeCompare(y.e.start ?? "￿"))
  if (attended.length === 0) return { status: "no_events" }

  const firstDated = attended.find((x) => x.e.start)?.e ?? attended[0].e
  const months = new Set(
    attended.filter((x) => x.e.start).map((x) => x.e.start!.slice(0, 7))
  ).size

  let vibe: RecapJourney["vibe"] = null
  if (attended.length >= 3) {
    const counted = VIBES.map((v) => ({
      ...v,
      n: attended.filter((x) => v.pattern.test(x.e.name)).length,
    })).sort((p, q) => q.n - p.n)[0]
    if (counted.n >= 2)
      vibe = { name: counted.name, n: counted.n, of: counted.of }
  }

  // In the order they first showed up in this person's events. Credits also
  // come from rows that are not attendance (replacement codes).
  const tools: string[] = []
  const lines = new Map<string, number>()
  const creditOnly = source.attendance.filter(
    (a) => a.s !== "attended" && a.cr.some((cr) => cr.c > 0)
  )
  for (const { a, e } of [
    ...attended,
    ...creditOnly.map((row) => ({ a: row, e: null })),
  ]) {
    for (const [tool, pattern] of JOURNEY_TOOLS) {
      if (e && pattern.test(e.name) && !tools.includes(tool)) tools.push(tool)
    }
    for (const cr of a.cr) {
      const tool = POOL_TOOL[cr.p]
      if (cr.c > 0 && tool && !tools.includes(tool)) tools.push(tool)
      const usd = (POOL_USD[cr.p] ?? 0) * cr.c
      const line = POOL_LINE[cr.p]
      if (usd > 0 && line) lines.set(line, (lines.get(line) ?? 0) + usd)
    }
  }
  const creditLines = [...lines.entries()].sort((p, q) => q[1] - p[1])

  const { at_least: atLeast, active } = rank[0] as {
    at_least: number
    active: number
  }
  return {
    status: "ok",
    journey: {
      name: (source.name ?? "").trim().split(/\s+/)[0] ?? "",
      attended: attended.length,
      after: (arrivals[0]?.after as number | undefined) ?? 0,
      founder: ((arrivals[0]?.before as number | undefined) ?? 1) === 0,
      top: active ? Math.max(1, Math.ceil((atLeast / active) * 100)) : 100,
      months,
      first: [
        firstDated.start ? longDate.format(new Date(firstDated.start)) : "",
        firstDated.name,
        firstDated.attendees,
      ],
      met: source.peopleMet,
      close: (closest[0]?.n as number | undefined) ?? 0,
      vibe,
      tools,
      credits: {
        total: creditLines.reduce((sum, [, v]) => sum + v, 0),
        lines: creditLines,
      },
    },
  }
}

/** The signed-in person's journey, looked up by every verified address on their account. */
export const getMyJourney = createServerFn({ method: "GET" }).handler(
  async (): Promise<RecapJourneyResult> => {
    if (!isRecapEnabled()) return { status: "unavailable" }
    const { isAuthenticated, userId } = await auth()
    if (!isAuthenticated || !userId) return { status: "unauthenticated" }
    const user = await clerkClient().users.getUser(userId)
    const emails = new Set(
      user.emailAddresses
        .filter((e) => e.verification?.status === "verified")
        .map((e) => norm(e.emailAddress))
    )
    if (emails.size === 0) return { status: "not_found" }
    const sql = database()
    const rows = await sql`select email from recap_people
      where email = any(${[...emails]}) limit 1`
    if (rows.length === 0) return { status: "not_found" }
    return loadJourney(rows[0].email as string)
  }
)

/**
 * Dev-only stand-in for the sign-in: the journey of `RECAP_PREVIEW_EMAIL`, or
 * of the most active member. Outside `vite dev` it answers "unavailable".
 */
export const getJourneyPreview = createServerFn({ method: "GET" }).handler(
  async (): Promise<RecapJourneyResult> => {
    if (!import.meta.env.DEV || !isRecapEnabled() || !process.env.DATABASE_URL)
      return { status: "unavailable" }
    let email = process.env.RECAP_PREVIEW_EMAIL?.trim().toLowerCase()
    if (!email) {
      const rows = await database()`select email from recap_attendance
        where status = 'attended'
        group by email order by count(*) desc, email limit 1`
      email = rows[0]?.email as string | undefined
    }
    return email ? loadJourney(email) : { status: "not_found" }
  }
)
