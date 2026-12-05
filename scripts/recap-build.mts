/**
 * Builds the recap dataset from Luma scrapes + Neon dump.
 *
 * Input:
 *   .recap/luma.json, .recap/luma-walter.json  (browser scrape)
 *   .recap/neon-dump.json                      (scripts/dump-neon.mts)
 *
 * Output: .recap/recap.json. Everything here holds emails, so it all stays
 * in the gitignored `.recap/`.
 *
 * Canonical event = Luma event api_id when a DB Event maps to one;
 * otherwise a synthetic `db:<Event.id>`.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { lumaEvents as repoLumaEvents } from "../src/content/luma-events"

type LumaGuest = {
  e: string | null
  n: string | null
  s: string | null // approval_status
  r: string | null // registered_at
  c: string | null // checked_in_at
  j: boolean // has_joined_event
  city: string | null
  country: string | null
  co: string | null // company
}
type LumaEventMeta = {
  event: string
  name: string
  start: string
  end?: string
  url?: string
  guests?: number
  tz?: string
  city?: string
  country?: string
}
type LumaDump = {
  events: Record<string, LumaEventMeta[]>
  guests: Record<string, LumaGuest[] | { error: string }>
}
type Neon = {
  events: Array<Record<string, any>>
  eligible: Array<{ eventId: string; email: string }>
  redemptions: Array<Record<string, any>>
  promoCodes: Array<Record<string, any>>
}

const lumaFiles = [".recap/luma.json", ".recap/luma-walter.json"].filter(
  existsSync
)
const neon: Neon = JSON.parse(readFileSync(".recap/neon-dump.json", "utf8"))

// ---- collect luma events & guests -------------------------------------
const lumaEvents = new Map<string, LumaEventMeta & { calendar: string }>()
const lumaGuests = new Map<string, LumaGuest[]>()
for (const file of lumaFiles) {
  const dump = JSON.parse(readFileSync(file, "utf8"))
  if (Array.isArray(dump.events)) continue
  // shape A: { events: {cal: [meta]}, guests: {id: [...]} }  (calendar scrape)
  // shape B: { events: {id: meta}, guests: {id: [...]} }     (per-event scrape)
  const evEntries = Object.entries(dump.events)
  const isShapeB =
    evEntries.length > 0 &&
    typeof evEntries[0][1] === "object" &&
    !Array.isArray(evEntries[0][1])
  if (isShapeB) {
    for (const [id, e] of evEntries as [string, any][]) {
      if (!lumaEvents.has(id))
        lumaEvents.set(id, {
          event: id,
          name: e.name,
          start: e.start,
          end: e.end,
          url: e.url,
          guests: e.guests ?? undefined,
          tz: e.tz,
          city: e.city,
          country: e.country,
          calendar: e.calendar ?? "unknown",
        })
    }
  } else {
    for (const [cal, evs] of Object.entries(dump.events) as [
      string,
      LumaEventMeta[],
    ][]) {
      for (const e of evs) {
        if (!lumaEvents.has(e.event))
          lumaEvents.set(e.event, { ...e, calendar: cal })
      }
    }
  }
  for (const [id, g] of Object.entries(dump.guests ?? {}) as [
    string,
    LumaGuest[] | { error: string },
  ][]) {
    if (Array.isArray(g)) {
      const prev = lumaGuests.get(id) ?? []
      const seen = new Set(prev.map((x) => x.e).filter(Boolean))
      lumaGuests.set(id, prev.concat(g.filter((x) => !x.e || !seen.has(x.e))))
    }
  }
}

// metadata fallback from the repo's merged Luma list (covers events the
// current session cannot admin, e.g. Walter-only managed events)
for (const e of repoLumaEvents) {
  if (!lumaEvents.has(e.id)) {
    lumaEvents.set(e.id, {
      event: e.id,
      name: e.name,
      start: e.startAt,
      end: e.endAt,
      url: e.href,
      tz: e.timezone,
      city: e.place?.cityEs,
      country: e.place?.countryEs,
      calendar: "repo",
    })
  }
}

// ---- DB event -> canonical event mapping --------------------------------
// Filled after both Luma accounts are scraped. Key: Event.slug, value: luma api_id | null (db-only) | "skip"
const DB_EVENT_MAP: Record<string, string | null> = {
  "smoke-test-event": "skip",
  "openai-build-week-san-salvador": "evt-r5Ak33PlxTQ7GI5",
  "codex-workshop-ues": "evt-0uK2cVtgcpvYxCk",
  "6f5pesd7ky6z8b": "skip", // empty junk row (0 eligible/redemptions/codes)
  "codex-workshop-ues-2": "evt-0uK2cVtgcpvYxCk", // same physical event, 2nd credit batch
  "devday-exchange-ss": "evt-FMtRD1aVMzGSzu4",
  "devday-exchange-ss-reserva": "evt-FMtRD1aVMzGSzu4", // reserve batch, same event
  "cowork-2026-10-30": "evt-AgmyKqTQ3Ge5KFG",
  "credits-replacement": null, // not an event: see CREDIT_ONLY_SLUGS
  "devin-cowork": "evt-rzpkv4r0ciJSWJW",
  cowork: "evt-bn5TIVzumz2tiyZ",
  "cowork-2026-11-13": "evt-zpGOGSmpeT2e46y",
  "codex-cowork-2026-07-31": "evt-7p3tlFGDDfX9u8e",
  "cursor-cowork-07-24": "evt-2K6L6aK8GGIWBOy",
  "code-brew-san-salvador": "evt-TnTqUM2UcEr4WaH",
  "astra-commons": "evt-8ixbt5nrqgCSKOI",
  // Codex Community Build Meetup of 24 Sep (credits claimed that night)
  "ai-builders-after-office": "evt-zOqLNDmvxeHF0SA",
  "ai-builders-after-office-sg": "evt-zOqLNDmvxeHF0SA",
  // credits for the Guatemala workshop of 2 Oct: 68 of 69 eligible are its guests
  "grok-bot-meetup": "evt-ONy8WG9KLkPDT0y",
  "grok-bot-workshop": "PENDING", // deletedAt set; maybe same as -meetup?
}

const norm = (e: string) => e.trim().toLowerCase()

// ---- build canonical events --------------------------------------------
const events = new Map<
  string,
  {
    id: string
    name: string
    start: string | null
    end?: string | null
    url?: string | null
    city?: string | null
    country?: string | null
    calendar?: string | null
    dbEventIds: string[]
    dbNames: string[]
  }
>()

for (const e of neon.events) {
  if (e.deletedAt) continue
  const map = DB_EVENT_MAP[e.slug]
  if (map === "skip") continue
  const id = map && map !== "PENDING" ? map : `db:${e.id}`
  const cur = events.get(id) ?? {
    id,
    name: "",
    start: null,
    end: null,
    url: null,
    city: null,
    country: null,
    calendar: null,
    dbEventIds: [],
    dbNames: [],
  }
  cur.dbEventIds.push(e.id)
  cur.dbNames.push(e.name)
  if (map && map !== "PENDING") {
    const lm = lumaEvents.get(map)
    if (lm) {
      cur.name = lm.name
      cur.start = lm.start
      cur.end = lm.end ?? null
      cur.url = lm.url ?? null
      cur.city = lm.city ?? null
      cur.country = lm.country ?? null
      cur.calendar = lm.calendar
    }
  }
  events.set(id, cur)
}

// luma-only events (no DB row) — only when guest data exists, otherwise
// they would be empty shells in the recap
for (const [id, lm] of lumaEvents) {
  if (!events.has(id) && lumaGuests.has(id)) {
    events.set(id, {
      id,
      name: lm.name,
      start: lm.start,
      end: lm.end ?? null,
      url: lm.url ?? null,
      city: lm.city ?? null,
      country: lm.country ?? null,
      calendar: lm.calendar,
      dbEventIds: [],
      dbNames: [],
    })
  }
}

// In-person events whose guest list we do not have, only Luma's approved
// count. They count in the community totals (event count, the year's rings)
// and never in anyone's own recap. Virtual ambassador AMAs and syncs stay out.
const COUNT_ONLY_EVENTS: Array<{
  id: string
  name: string
  start: string
  end: string
  url: string
  city: string | null
  country: string | null
  attendees: number
}> = [
  {
    id: "evt-AkR9Th1suyxggZQ",
    name: "San Salvador, El Salvador - Supabase Meetup",
    start: "2025-11-22T14:00:00.000Z",
    end: "2025-11-22T18:00:00.000Z",
    url: "nofajtjk",
    city: "San Salvador",
    country: "SV",
    attendees: 67,
  },
  {
    id: "evt-IN6h6dRqMa7pAWx",
    name: "Cursor Co-work | Ciudad de Guatemala",
    start: "2026-04-30T20:00:00.000Z",
    end: "2026-05-01T00:00:00.000Z",
    url: "emte6pxr",
    city: "Ciudad de Guatemala",
    country: "GT",
    attendees: 25,
  },
  {
    id: "evt-ZIqBYxdxnOBZePh",
    name: "Cursor Guatemala: Build Night #1",
    start: "2026-08-15T01:00:00.000Z",
    end: "2026-08-15T05:00:00.000Z",
    url: "6bp6yn90",
    city: "Ciudad de Guatemala",
    country: "GT",
    attendees: 124,
  },
  {
    id: "evt-HGnDNbkbbak6vI3",
    name: "Cafe Cursor Guatemala",
    start: "2026-09-04T16:00:00.000Z",
    end: "2026-09-04T22:00:00.000Z",
    url: "cursor-sa02",
    city: "Ciudad de Guatemala",
    country: "GT",
    attendees: 85,
  },
  {
    id: "evt-W0PNGc6iyYDR4dQ",
    name: "Lanzamiento de la comunidad Linux en El Salvador",
    start: "2026-11-27T22:00:00.000Z",
    end: "2026-11-28T00:00:00.000Z",
    url: "ekczejsu",
    city: "San Salvador",
    country: "SV",
    attendees: 51,
  },
]
const countOnly = new Map<string, number>()
for (const { attendees, ...e } of COUNT_ONLY_EVENTS) {
  if (events.has(e.id)) continue // a guest list arrived; use that instead
  countOnly.set(e.id, attendees)
  events.set(e.id, {
    ...e,
    calendar: "count-only",
    dbEventIds: [],
    dbNames: [],
  })
}

// name fallback for db-only events
for (const ev of events.values()) {
  if (!ev.name && ev.dbNames.length) ev.name = ev.dbNames[0]
}

// ---- attendance ---------------------------------------------------------
// person email -> Map(eventId -> {source, status})
type Attendance = {
  eventId: string
  source: "luma" | "db"
  lumaStatus?: string | null
  registeredAt?: string | null
  checkedInAt?: string | null
  joined?: boolean
  company?: string | null
  city?: string | null
  country?: string | null
}
const people = new Map<
  string,
  { email: string; name?: string; events: Map<string, Attendance> }
>()

function person(email: string) {
  const k = norm(email)
  let p = people.get(k)
  if (!p) {
    p = { email: k, events: new Map() }
    people.set(k, p)
  }
  return p
}

// luma guests: count approved (+waitlist flagged) as attendance
for (const [eventId, guests] of lumaGuests) {
  const seen = new Set<string>()
  for (const g of guests) {
    if (!g.e) continue
    const k = norm(g.e)
    if (seen.has(k)) continue
    seen.add(k)
    // keep the "best" status if duplicated across calendars
    const existing = person(k).events.get(eventId)
    const rank = (s?: string | null) =>
      s === "approved"
        ? 3
        : s === "waitlist"
          ? 2
          : s === "pending_approval"
            ? 1
            : 0
    if (existing?.source === "luma" && rank(existing.lumaStatus) >= rank(g.s))
      continue
    person(k).events.set(eventId, {
      eventId,
      source: "luma",
      lumaStatus: g.s,
      registeredAt: g.r,
      checkedInAt: g.c,
      joined: g.j,
      company: g.co,
      city: g.city,
      country: g.country,
    })
    if (g.n && !people.get(k)!.name) people.get(k)!.name = g.n
  }
}

// db eligible emails -> attendance on mapped canonical event
const dbEventToCanonical = new Map<string, string>()
for (const ev of events.values()) {
  for (const dbId of ev.dbEventIds) dbEventToCanonical.set(dbId, ev.id)
}
// Credit batches that are not events (replacement codes). Their rows keep
// the credits but are never attendance, so they add no event, room or rank.
const CREDIT_ONLY_SLUGS = new Set(["credits-replacement"])
const creditOnly = new Set(
  neon.events
    .filter((e) => CREDIT_ONLY_SLUGS.has(e.slug))
    .map((e) => dbEventToCanonical.get(e.id))
    .filter((id): id is string => Boolean(id))
)
for (const row of neon.eligible) {
  const canon = dbEventToCanonical.get(row.eventId)
  if (!canon) continue
  const p = person(row.email)
  if (!p.events.has(canon)) {
    p.events.set(canon, { eventId: canon, source: "db" })
  }
}

// ---- credits -------------------------------------------------------------
// redemption -> promoCodes claimed/allocated per pool per canonical event
const redById = new Map(neon.redemptions.map((r) => [r.id, r]))
const codesByRedemption = new Map<string, typeof neon.promoCodes>()
for (const pc of neon.promoCodes) {
  if (!pc.redemptionId) continue
  const arr = codesByRedemption.get(pc.redemptionId) ?? []
  arr.push(pc)
  codesByRedemption.set(pc.redemptionId, arr)
}

type Credit = { pool: string; claimed: number; allocated: number }
const credits = new Map<string, Map<string, Credit[]>>() // person -> event -> credits
function creditFor(email: string, eventId: string) {
  const k = norm(email)
  let m = credits.get(k)
  if (!m) {
    m = new Map()
    credits.set(k, m)
  }
  let arr = m.get(eventId)
  if (!arr) {
    arr = []
    m.set(eventId, arr)
  }
  return arr
}

for (const red of neon.redemptions) {
  const canon = dbEventToCanonical.get(red.eventId)
  if (!canon) continue
  const codes = codesByRedemption.get(red.id) ?? []
  const byPool = new Map<string, Credit>()
  for (const pc of codes) {
    const c = byPool.get(pc.pool) ?? { pool: pc.pool, claimed: 0, allocated: 0 }
    if (pc.claimedAt) c.claimed++
    if (pc.allocatedAt) c.allocated++
    byPool.set(pc.pool, c)
  }
  if (byPool.size) creditFor(red.email, canon).push(...byPool.values())
}

// ---- report ---------------------------------------------------------------
const out = {
  generatedAt: new Date().toISOString(),
  lumaFiles,
  stats: {
    lumaEvents: lumaEvents.size,
    canonicalEvents: events.size,
    people: people.size,
    peopleWithCredits: credits.size,
    guestRecords: [...lumaGuests.values()].reduce(
      (a, g) => a + (Array.isArray(g) ? g.length : 0),
      0
    ),
  },
  events: [...events.values()].sort((a, b) =>
    (a.start ?? "").localeCompare(b.start ?? "")
  ),
  people: [...people.values()].map((p) => ({
    email: p.email,
    name: p.name,
    events: [...p.events.values()].map((a) => ({
      ...a,
      credits: credits.get(p.email)?.get(a.eventId) ?? [],
    })),
  })),
}

// ---- runtime payload -------------------------------------------------------
// Compact shape loaded by scripts/recap-load.mts. Approval is not presence:
// where the door used check-in, an approved guest without it is "other".
// Where it did not, approval is all there is, so the guest counts but stays
// unverified (`v` false). Credits keep claimed vs allocated per pool.
const CHECKIN_MIN_SHARE = 0.25
const usedCheckIn = new Set(
  [...lumaGuests].flatMap(([id, guests]) => {
    const approved = guests.filter((g) => g.s === "approved")
    const present = approved.filter((g) => g.c).length
    return approved.length > 0 && present / approved.length >= CHECKIN_MIN_SHARE
      ? [id]
      : []
  })
)
type RuntimeEvent = {
  e: string // event id
  s: "attended" | "waitlist" | "other"
  v: boolean // presence seen: checked in, joined or claimed a code there
  co?: string | null // company from Luma registration questions
  cr: Array<{ p: string; c: number; a: number }>
}
const runtimePeople = out.people.map((p) => ({
  email: p.email,
  name: p.name ?? null,
  events: p.events.map((a) => {
    const v =
      Boolean(a.checkedInAt) ||
      Boolean(a.joined) ||
      a.credits.some((cr) => cr.claimed > 0)
    const approved = a.source === "db" || a.lumaStatus === "approved"
    const s = creditOnly.has(a.eventId)
      ? "other"
      : v || (approved && !usedCheckIn.has(a.eventId))
        ? "attended"
        : a.lumaStatus === "waitlist"
          ? "waitlist"
          : "other"
    return {
      e: a.eventId,
      s,
      v,
      ...(a.company ? { co: a.company } : {}),
      cr: a.credits.map((cr) => ({
        p: cr.pool,
        c: cr.claimed,
        a: cr.allocated,
      })),
    } satisfies RuntimeEvent
  }),
}))

// Community-wide aggregates so the recap can show "you vs the community"
// without shipping every guest record.
const eventAttendees = new Map<string, number>()
for (const p of runtimePeople) {
  for (const a of p.events) {
    if (a.s === "attended")
      eventAttendees.set(a.e, (eventAttendees.get(a.e) ?? 0) + 1)
  }
}
const runtime = {
  generatedAt: out.generatedAt,
  events: out.events.map((e) => ({
    id: e.id,
    name: e.name,
    start: e.start,
    city: e.city ?? null,
    country: e.country ?? null,
    url: e.url ?? null,
    attendees: eventAttendees.get(e.id) ?? countOnly.get(e.id) ?? 0,
  })),
  people: runtimePeople,
}

writeFileSync(".recap/recap.json", JSON.stringify(runtime, null, 1) + "\n")
console.log(JSON.stringify(out.stats, null, 2))
// sanity: top people
const ranked = out.people
  .map((p) => ({
    email: p.email,
    n: p.events.length,
    c: p.events.reduce(
      (a, e) => a + e.credits.reduce((x, cr) => x + cr.claimed, 0),
      0
    ),
  }))
  .sort((a, b) => b.n - a.n || b.c - a.c)
console.log("top:", ranked.slice(0, 8))
const pend = out.events.filter(
  (e) => e.id.startsWith("db:") && e.name === e.dbNames[0]
)
console.log(
  "unmapped db events:",
  out.events
    .filter((e) => e.dbEventIds.length && !e.start)
    .map((e) => ({ id: e.id, names: e.dbNames }))
)
