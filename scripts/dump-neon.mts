import { neon } from "@neondatabase/serverless"
import { writeFileSync } from "node:fs"

const sql = neon(process.env.DATABASE_URL!)

const events = await sql`
  select id, name, slug, product::text as product, active, "startsAt", "endsAt",
         venue, "creditLink", "deletedAt", "createdAt"
  from "Event" order by "createdAt"`

const eligible = await sql`
  select "eventId", email from "EligibleEmail"`

const redemptions = await sql`
  select id, "eventId", email, "clerkUserId", "createdAt" from "Redemption"`

const promoCodes = await sql`
  select id, "eventId", "redemptionId", pool::text as pool, code,
         "claimedAt", "allocatedAt", "exportedAt", "expiresAt", "createdAt"
  from "PromoCode"`

writeFileSync(
  ".recap/neon-dump.json",
  JSON.stringify({ events, eligible, redemptions, promoCodes })
)
console.log(
  "events",
  events.length,
  "eligible",
  eligible.length,
  "redemptions",
  redemptions.length,
  "promoCodes",
  promoCodes.length
)
