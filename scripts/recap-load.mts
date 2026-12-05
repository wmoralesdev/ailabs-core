/**
 * Loads the recap snapshot written by `pnpm recap:build` into Neon, where
 * `src/server/recap.ts` reads it per request. The snapshot holds community
 * emails, so it stays in the gitignored `.recap/` folder.
 *
 *   pnpm recap:load            # reads .recap/recap.json, needs DATABASE_URL
 */
import { readFileSync } from "node:fs"
import { neon } from "@neondatabase/serverless"

type Dataset = {
  generatedAt: string
  events: Array<{
    id: string
    name: string
    start: string | null
    city: string | null
    country: string | null
    url: string | null
    attendees: number
  }>
  people: Array<{
    email: string
    name: string | null
    events: Array<{
      e: string
      s: "attended" | "waitlist" | "other"
      co?: string | null
      cr: Array<{ p: string; c: number; a: number }>
    }>
  }>
}

const url = process.env.DATABASE_URL
if (!url) throw new Error("DATABASE_URL is not set")
const file = process.argv[2] ?? ".recap/recap.json"
const data = JSON.parse(readFileSync(file, "utf8")) as Dataset
const sql = neon(url)

const people = data.people.map((p) => ({
  email: p.email.trim().toLowerCase(),
  name: p.name,
}))
const attendance = data.people.flatMap((p) =>
  p.events.map((a) => ({
    email: p.email.trim().toLowerCase(),
    event_id: a.e,
    status: a.s,
    company: a.co ?? null,
    credits: a.cr,
  }))
)

await sql.transaction([
  sql`create table if not exists recap_events (
    id text primary key,
    name text not null,
    start text,
    city text,
    country text,
    url text,
    attendees integer not null default 0
  )`,
  sql`create table if not exists recap_people (
    email text primary key,
    name text
  )`,
  sql`create table if not exists recap_attendance (
    email text not null references recap_people (email) on delete cascade,
    event_id text not null references recap_events (id) on delete cascade,
    status text not null check (status in ('attended', 'waitlist', 'other')),
    company text,
    credits jsonb not null default '[]',
    primary key (email, event_id)
  )`,
  sql`create index if not exists recap_attendance_event_idx
    on recap_attendance (event_id) where status = 'attended'`,
  sql`create table if not exists recap_meta (
    key text primary key,
    value text not null
  )`,
  sql`truncate recap_attendance, recap_people, recap_events`,
  sql`insert into recap_events
    select * from json_populate_recordset(null::recap_events, ${JSON.stringify(data.events)}::json)`,
  sql`insert into recap_people
    select * from json_populate_recordset(null::recap_people, ${JSON.stringify(people)}::json)`,
  sql`insert into recap_attendance
    select * from json_populate_recordset(null::recap_attendance, ${JSON.stringify(attendance)}::json)`,
  sql`insert into recap_meta (key, value) values ('generated_at', ${data.generatedAt})
    on conflict (key) do update set value = excluded.value`,
])

const [counts] = await sql`select
  (select count(*) from recap_events)::int as events,
  (select count(*) from recap_people)::int as people,
  (select count(*) from recap_attendance)::int as attendance`
console.log(counts, "snapshot", data.generatedAt)
