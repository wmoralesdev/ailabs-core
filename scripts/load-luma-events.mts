/**
 * Loads a Luma export of past events (fecha, evento, inscritos, event_id, url)
 * into `recap_luma_events`, to cross with `recap_events`. Event level only:
 * no guest data. Rows are upserted by Luma id, so a newer export updates the
 * counts; `pnpm recap:load` never touches this table.
 *
 *   pnpm tsx --env-file=.env scripts/load-luma-events.mts path/to/export.csv
 *
 * `fecha` is local time in El Salvador (UTC-6, no DST).
 */
import { readFileSync } from "node:fs"
import { basename } from "node:path"
import { neon } from "@neondatabase/serverless"

const url = process.env.DATABASE_URL
if (!url) throw new Error("DATABASE_URL is not set")
const file = process.argv[2]
if (!file) throw new Error("Pass the CSV path")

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

const [header, ...lines] = readFileSync(file, "utf8").trim().split(/\r?\n/)
if (header.trim() !== "fecha,evento,inscritos,event_id,url")
  throw new Error(`Unexpected header: ${header}`)

const rows = lines.map((line) => {
  const [fecha, evento, inscritos, id, link] = parseLine(line)
  const registered = Number(inscritos)
  if (!id.startsWith("evt-") || !Number.isInteger(registered))
    throw new Error(`Bad row: ${line}`)
  return {
    id,
    starts_at: `${fecha.replace(" ", "T")}:00-06:00`,
    name: evento,
    registered,
    url: link || null,
  }
})

const sql = neon(url)
const source = basename(file)
await sql.transaction([
  sql`create table if not exists recap_luma_events (
    id text primary key,
    starts_at timestamptz,
    name text not null,
    registered integer not null,
    url text,
    source text,
    loaded_at timestamptz not null default now()
  )`,
  sql`insert into recap_luma_events (id, starts_at, name, registered, url, source)
    select id, starts_at, name, registered, url, ${source}
    from json_to_recordset(${JSON.stringify(rows)}::json)
      as r(id text, starts_at timestamptz, name text, registered integer, url text)
    on conflict (id) do update set
      starts_at = excluded.starts_at,
      name = excluded.name,
      registered = excluded.registered,
      url = excluded.url,
      source = excluded.source,
      loaded_at = now()`,
])

const [counts] = await sql`select
  (select count(*) from recap_luma_events)::int as luma,
  (select count(*) from recap_luma_events l join recap_events e on e.id = l.id)::int as matched`
console.log(counts, "from", source)
