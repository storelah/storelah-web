# app-development: Storelah native companion app

Plan and runbook for the Expo / React Native app (`apps/mobile`, iOS first, Android-ready) plus `packages/shared`, built by an overnight multi-agent loop against the existing backend. Facts checked 2026-10-14 against `main` at `6bec917`; machine and simulator facts 2026-10-15. Baseline: PR #30 (`feat/mobile-app-foundation`: workspace, shared skeleton, Expo scaffold, gates, these docs) is merged; M1 starts from `main`. Every PR targets `main` (no stacked PRs); a milestone may branch from the previous one's head, and parent commits reach it through the parent → child merge cascade. Supersedes `todo-for-web-to-app-migration.md`.

## Docs

| File | Contents | Read when |
|---|---|---|
| `00-MASTER-PLAN.md` | objective, principles, architecture summary, milestones, definition of done | first |
| `01-BACKEND-CONTRACT.md` | 30 routes reused, additions, native auth, shared package contents, streaming contracts | backend or API work |
| `02-FEATURE-PARITY.md` | web → native matrix with priority and acceptance | scoping a screen |
| `03-ARCHITECTURE.md` | pinned stack, workspace edits, folder layout, navigation, data/state, outbox, theming | any mobile work |
| `04-DESIGN-SYSTEM.md` | tokens, type, motion, haptics, HIG/Material, a11y, lint rules | any UI work |
| `05-ORCHESTRATION.md` | how the overnight loop runs: start/resume/stop, roles, task and milestone cycles, review lanes, `progress.json`, stop conditions | before starting or resuming the loop |
| `orchestrate-mobile-build.workflow.js` | the loop itself (Claude Code Workflow script) | run it, don't edit it mid-run |
| `06-TESTING.md` | gates, per-task/per-milestone gates, pyramid, Maestro flows | before committing |
| `07-TASKS.md` | task graph (ids, depends_on, files, acceptance, skill) | **the loop consumes this** |
| `08-RUNBOOK-NEXT-DAY.md` | simulator / device / emulator / EAS testing, merge order, submission checklist | next morning |
| `app-commands.md` | canonical commands to build, start and shut down the iOS simulator (no `expo run:ios`) | daily; G-SIM |
| `09-RISKS-AND-DECISIONS.md` | decisions, risks, open questions with defaults | before sleep; when blocked |

## Skills and when agents load them

Installed under `~/.claude/skills/` (resolve to `~/.agents/skills/`).

| Skill | Loaded by | For |
|---|---|---|
| `vercel-react-native-skills` | every mobile implementer | screens, lists, images, styling, navigation, state, monorepo deps; open `rules/<area>.md`, never the whole `AGENTS.md` |
| `react-native-best-practices` | mobile implementers on lists, chat, recorder, outbox; UI verifiers | FlashList v2, re-renders, Hermes, memory leaks, bundle |
| `animate-expo` | implementers of any motion, gesture, sheet, haptics; T47 | motion gate, Reanimated 4, springs/curves, `RECIPES.md` |
| `apple-design` | UI verifiers (always-load set + `references/cross-platform.md`, ≤12 files); T48 | HIG, a11y, navigation, permissions, AI UX |
| `ios-design-agent-skill` | T48 polish pass (skill key I) | five pillars translated from SwiftUI to RN |

Shared and backend implementers read `docs/agents/working-notes.md`, relevant `docs/architecture/*.md` and `node_modules/next/dist/docs/` (per `AGENTS.md`). Backend verifiers use the CI review prompt brief (`.github/workflows/claude-code-review.yml`) with no finding cap plus a security-review lens. `fix-review-loop` is `disable-model-invocation`; the review-loop runner reads its `SKILL.md` and calls `scripts/review.sh` directly.

## Tools on this machine

| Tool | State |
|---|---|
| node 24, pnpm 10 (`packageManager: pnpm@10.34.7`) | installed |
| watchman | installed |
| eas-cli 24 | installed, not logged in |
| VS Code extensions: Expo Tools, React Native Tools | installed |
| Xcode 27, iPhone 18 Pro (iOS 27) simulator, window app DeviceHub | installed; `npx expo run:ios` broken, use `app-commands.md` |
| Maestro 2.11 (`~/.maestro/bin/maestro`) + `openjdk@17` (`JAVA_HOME=/opt/homebrew/opt/openjdk@17`) | installed |
| Docker | running; for `storelah-test-pg` on 5499 |
| gh | authenticated |
| Disk | 102 GB free |

## Starting the overnight run

Pre-sleep checklist (full version in `05-ORCHESTRATION.md` §1; preflight refuses to start on a failure, and only warns about `caffeinate`):

1. AC power plugged in, lid open; run `caffeinate -dimsu &` in your own terminal (the loop may not start it).
2. ≥25 GB free (102 GB at last check; removing the stale `.claude/worktrees` is optional).
3. Add allow rules for the command classes in `05-ORCHESTRATION.md` §1 step 7 (at planning time `pnpm install`, `pnpm lint/typecheck/agent:test`, `npx expo` and `git worktree/merge/fetch` were denied). The preflight probes them and reports denials.
4. Start the test DB: `docker run -d --name storelah-test-pg -p 5499:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=storelah_test postgres:17`, then `pnpm db:migrate` with both `DATABASE_URL` and `DATABASE_DIRECT_URL` pointed at 5499 (`scripts/migrate.ts:41` prefers the direct URL, which `.env` sets to the dev DB on 5434). Write `~/.storelah-mobile-loop/env.gates` and `mkdir -p ~/.storelah-mobile-loop/stash`.
5. Main checkout (`/Users/lijie/Desktop/PERSONAL-PROJECTS/data-app`) on `main` and clean.
6. Confirm `git push` and `gh pr create --draft` work non-interactively; `gh auth status` green.
7. Answer Q7 and Q8 in `09-RISKS-AND-DECISIONS.md` (defaults apply otherwise).
8. Optional: `eas login`.

Then copy the script out of `main`: `mkdir -p ~/.storelah-mobile-loop && git -C /Users/lijie/Desktop/PERSONAL-PROJECTS/data-app fetch origin && git -C /Users/lijie/Desktop/PERSONAL-PROJECTS/data-app show origin/main:app-development/orchestrate-mobile-build.workflow.js > ~/.storelah-mobile-loop/orchestrate-mobile-build.workflow.js`. In a Claude Code session at the repo root on `main`, say `run the workflow at /Users/lijie/.storelah-mobile-loop/orchestrate-mobile-build.workflow.js` (Workflow tool, absolute `scriptPath`; optional `args`, e.g. a hard stop `"06:45"`, in `05-ORCHESTRATION.md` §1). Running from that copy means plan edits on `main` cannot change the script mid-run; the preflight snapshots `app-development/` from `origin/main` into `~/.storelah-mobile-loop/plan/`. It keeps `progress.json`, the plan snapshot, stashes, `env.gates` and `report.md` in `~/.storelah-mobile-loop/`, works in `~/wt/` (never the main checkout), and stops at the hard stop (07:30 unless `hardStop` is given; no new Tier B 2 h before, no new task 1 h before) or on `touch ~/.storelah-mobile-loop/STOP`. Resume the next night by refreshing the copy and saying the same sentence; it rebuilds from `progress.json` and git history.

House rules the loop enforces: no Claude/Anthropic attribution in commits or PRs; every pushed branch gets an open PR, always with base `main` (`gh pr create --base main`, checked via `baseRefName`; a stray base is fixed with `gh api -X PATCH repos/storelah/storelah-web/pulls/<n> -f base=main`); the loop never merges; app AI stays on Qwen, no Claude API key or SDK.

## Testing next day

1. Read `~/.storelah-mobile-loop/report.md`.
2. Run one confirming `review.sh rerun` on any PR whose review lane ended with a clean streak of 1 (the loop aims for two clean reviews in a row).
3. Morning merge order: M1 … M6 in milestone order. Every PR already targets `main`; a child's diff includes its parent's commits until the parent merges, then GitHub shows fewer commits.
4. Follow `08-RUNBOOK-NEXT-DAY.md`: Path A (simulator, `app-commands.md`), Path B (physical iPhone via dev build + tunnel or dev session link), Path C (Android emulator), Path D (EAS).
5. Record one real clip and commit it as `agent/tests/fixtures/ios-sim.wav`; `pnpm agent:test`.
6. `JAVA_HOME=/opt/homebrew/opt/openjdk@17 ~/.maestro/bin/maestro test -e SESSION_URL="$(pnpm tsx --tsconfig tsconfig.json scripts/mobile-e2e-seed.ts)" apps/mobile/.maestro`.
