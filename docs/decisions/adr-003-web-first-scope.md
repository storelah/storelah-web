# ADR-003: Web first, foundation before features

Status: accepted 2026-10-01.

Decision: build the full flow as a Next.js App Router web app first (prompt to app, voice/text capture, rendering). Mobile, offline sync, photo capture, auth and config editing come after the data foundation is proven.

Why: the user's stated first priority is a sound database structure (how components are stored, how they render, how user intent is kept, how fields stay dynamic per table).

Consequences: `currentTenantId()` returns a seeded tenant until auth exists; the browser uploads audio through the API (no CORS setup); presigned uploads are implemented but unused until mobile.
