/**
 * Turns a Luma CSV export (one row per guest per event) into the per-event
 * scrape shape that `pnpm recap:build` reads, so a second Luma account can
 * be added without a browser scrape. It holds emails: write it into the
 * gitignored `.recap/` only.
 *
 *   pnpm tsx scripts/luma-csv.mts <guests.csv> <events.csv> [.recap/luma-walter.json]
 *
 * guests.csv: fecha_evento,evento,event_id,nombre,email,estado_aprobacion,
 *             check_in,fecha_registro   (check_in is "no" or a time)
 * events.csv: fecha,evento,inscritos,event_id,url   (for each event's link)
 *
 * Export times are local to the event; every calendar here is UTC-6 with no
 * DST. City and country come from Luma's public event endpoint.
 */
import { readFileSync, writeFileSync } from "node:fs"

const [guestsFile, eventsFile, outFile = ".recap/luma-walter.json"] =
  process.argv.slice(2)
if (!guestsFile || !eventsFile)
  throw new Error("Usage: luma-csv.mts <guests.csv> <events.csv> [out.json]")
if (!outFile.startsWith(".recap/"))
  throw new Error("The output holds emails; keep it in .recap/")

function parseLine(line: string) {
  const out: Array<string> = []
  let cur = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ",") {
      out.push(cur)
      cur = ""
    } else cur += ch
  }
  out.push(cur)
  return out
}

function readCsv(file: string, header: string) {
  const [head, ...lines] = readFileSync(file, "utf8").trim().split(/\r?\n/)
  if (head.trim() !== header)
    throw new Error(`${file}: unexpected header ${head}`)
  const width = header.split(",").length
  return lines.map((line) => {
    const cells = parseLine(line)
    if (cells.length !== width) throw new Error(`${file}: bad row`)
    return cells
  })
}

/** "2026-11-26 14:00[:ss]" local (UTC-6) to ISO UTC. */
const iso = (local: string) =>
  new Date(
    `${local.trim().replace(" ", "T")}${local.trim().length === 16 ? ":00" : ""}-06:00`
  ).toISOString()

const links = new Map(
  readCsv(eventsFile, "fecha,evento,inscritos,event_id,url").map((r) => [
    r[3],
    r[4].replace(/^https?:\/\/(lu\.ma|luma\.com)\//, ""),
  ])
)

type Guest = {
  e: string
  n: string | null
  s: string
  r: string | null
  c: string | null
  j: boolean
  city: null
  country: null
  co: null
}
type Meta = {
  name: string
  start: string
  url?: string
  tz?: string
  city?: string
  country?: string
}
const events: Record<string, Meta> = {}
const guests: Record<string, Array<Guest>> = {}

for (const [
  fecha,
  evento,
  id,
  nombre,
  email,
  estado,
  checkIn,
  registro,
] of readCsv(
  guestsFile,
  "fecha_evento,evento,event_id,nombre,email,estado_aprobacion,check_in,fecha_registro"
)) {
  if (!id.startsWith("evt-")) throw new Error(`Bad event id ${id}`)
  events[id] ??= { name: evento, start: iso(fecha), url: links.get(id) }
  ;(guests[id] ??= []).push({
    e: email.trim().toLowerCase(),
    n: nombre.trim() || null,
    s: estado,
    r: registro ? iso(registro) : null,
    c: checkIn && checkIn !== "no" ? iso(checkIn) : null,
    j: false,
    city: null,
    country: null,
    co: null,
  })
}

// Place per event from Luma's public endpoint (event level, no guest data).
for (const [id, meta] of Object.entries(events)) {
  if (!meta.url) continue
  try {
    const res = await fetch(
      `https://api.lu.ma/url?url=${encodeURIComponent(meta.url)}`
    )
    const body = (await res.json()) as {
      data?: {
        event?: {
          api_id?: string
          timezone?: string
          geo_address_info?: { city?: string; country_code?: string }
        }
      }
    }
    const ev = body.data?.event
    if (ev?.api_id !== id) continue
    meta.tz = ev.timezone
    meta.city = ev.geo_address_info?.city
    meta.country = ev.geo_address_info?.country_code
    // A venue without a city still says which country by its timezone.
    if (!meta.city && ev.timezone === "America/Guatemala") {
      meta.city = "Ciudad de Guatemala"
      meta.country = "GT"
    }
  } catch {
    console.warn("no place for", id)
  }
}

writeFileSync(outFile, JSON.stringify({ events, guests }) + "\n", {
  mode: 0o600,
})
const rows = Object.values(guests).reduce((n, g) => n + g.length, 0)
const placeless = Object.entries(events).filter(([, m]) => !m.city)
console.log(
  `${Object.keys(events).length} events, ${rows} guest rows -> ${outFile}`,
  placeless.length ? { placeless: placeless.map(([id]) => id) } : ""
)
