# ADR-004: Components are stored data built from approved blocks

Status: accepted 2026-11-03.

Decision: a template's and an app's components are saved as data, in the server-driven UI style. Each one lists the blocks it shows, what they read and what a tap does. The apps ship the blocks; storage never supplies code. The Expenses template's cards are built this way from the start, so the system is proven by a real template. Templates are config, and a person or an AI can later change a component by editing its data, checked against the same rules.

Why: the founder wants endless templates that feel customisable, and eventually people or AI adjusting each component to how they manage things. Today a new widget kind touches about 13 places in the code, so that can't scale. The alternatives were three hard-coded cards with settings, which would have to be rebuilt later, and stored executable UI, which means running code from a database inside the app. The second carries a security risk, and could run into Apple's rules, which weren't researched.

Consequences: a completely new kind of block still needs an app release, so older builds must cope with blocks they don't know. Reads, tap actions and periods such as the pay month become part of the stored vocabulary and need versioning and validation. Web isn't redesigned now: it keeps working, applies the same server rules and draws what it can. ADR-003's web-first scope no longer describes this work, which leads on the phone. Extends ADR-001.
