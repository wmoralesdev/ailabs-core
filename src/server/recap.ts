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
  for (const e of events) {
    for (const cr of e.credits) {
      const cur = poolTotals.get(cr.pool) ?? {
        pool: cr.pool,
        claimed: 0,
        allocated: 0,
      }
      cur.claimed += cr.claimed
      cur.allocated += cr.allocated
      poolTotals.set(cr.pool, cur)
      claimed += cr.claimed
      allocated += cr.allocated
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
      participationPercent:
        attended.length === 0 || communityEvents === 0
          ? 0
          : Math.max(
              1,
              Math.min(
                100,
                Math.round((attended.length / communityEvents) * 100)
              )
            ),
      peopleMet: source.peopleMet,
      firstEvent: firstDated ? highlight(firstDated.id) : null,
      biggestEvent: biggest ? highlight(biggest.e) : null,
      busiestMonth: busiest ? { month: busiest[0], events: busiest[1] } : null,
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
