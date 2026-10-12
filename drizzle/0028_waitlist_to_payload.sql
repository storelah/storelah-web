-- The waitlist moves to the Payload admin (collection "waitlist", table payload.waitlist). Its rows cannot be copied
-- here: this runs before `payload migrate` (pnpm release), so payload.waitlist does not exist yet on this deploy. So the
-- old table is handed to payload_cms instead of dropped, and Payload's migration 20261012_100311_waitlist (src/payload/migrations) copies every
-- row into payload.waitlist and then drops it. payload_cms still has no rights on any other app table.
-- (drizzle-kit generated a plain DROP TABLE here; it was replaced on purpose so no address is lost.)
ALTER TABLE IF EXISTS "waitlist" OWNER TO payload_cms;
