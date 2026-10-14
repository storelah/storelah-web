# 05 · Overnight orchestration

How the native app gets built overnight by a multi-agent loop. The loop is the Claude Code Workflow script
[`orchestrate-mobile-build.workflow.js`](./orchestrate-mobile-build.workflow.js). It works through the milestones and tasks in
[`07-TASKS.md`](./07-TASKS.md), keeps its state in `~/.storelah-mobile-loop/progress.json`, and can be killed and resumed at any point.

`app-development/` is not on `main` while #30 is open, so the loop never reads it from the main checkout: it runs from a
copy of the script in `~/.storelah-mobile-loop/`, and its preflight snapshots `app-development/` from
`origin/feat/mobile-app-foundation` (`origin/main` once #30 merged) into `~/.storelah-mobile-loop/plan/`. Lane M0's edits to
#30 therefore never change the running script or its plan; they take effect at the next start.

Baseline: PR #30 (`feat/mobile-app-foundation`: workspace, `packages/shared` skeleton, `apps/mobile` scaffold, gates,
`mobile.yml`, these docs) stays **open** overnight; you approve every PR in the morning. M1 branches from
`origin/feat/mobile-app-foundation` and its PR targets that branch, so the whole stack sits on #30. A review lane (M0) takes
#30 itself to two clean reviews, committing its fixes on `feat/mobile-app-foundation` in `~/wt/M0`; the parent → child
merge cascade (§4) carries them down the stack. Tasks #30 already satisfies are marked `**done in #30**` in `07-TASKS.md`.
If #30 has merged by run start, the loop falls back to `main` as M1's start and base.

The loop never merges a PR, never pushes `main`, never force-pushes and never adds Claude or Anthropic attribution to a
commit, PR body or comment.

---

## 1. Start it

**Before you go to sleep** (the preflight refuses to start if a hard check fails):

1. Plug in AC power and keep the lid open. In a terminal of your own, run `caffeinate -dimsu &`. The loop is not allowed to
   start it, so preflight only warns when the assertion is missing.
2. At least 25 GB free (102 GB at last check). Optional: `git worktree remove` the stale worktrees under `.claude/worktrees` (about 14 GB), then `git worktree prune`.
3. Start the throwaway test Postgres and migrate it. Every DB gate refuses any host:port other than `localhost:5499`.
   ```sh
   docker run -d --name storelah-test-pg -p 5499:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=storelah_test postgres:17
   DATABASE_URL=postgres://postgres:postgres@localhost:5499/storelah_test DATABASE_DIRECT_URL=postgres://postgres:postgres@localhost:5499/storelah_test pnpm db:migrate
   # both: scripts/migrate.ts:41 prefers DATABASE_DIRECT_URL, and .env sets it to the dev DB on 5434
   ```
4. Write `~/.storelah-mobile-loop/env.gates`: your `.env` keys, with `DATABASE_URL`, `DATABASE_DIRECT_URL` and
   `TEST_DATABASE_URL` pointing at 5499 and a throwaway `BETTER_AUTH_SECRET`. Then `mkdir -p ~/.storelah-mobile-loop/stash`.
5. Leave PR #30 open with everything pushed to `origin/feat/mobile-app-foundation` and its `mobile` check green (preflight
   refuses a failing check and warns on a pending one). Remove any other worktree that has `feat/mobile-app-foundation`
   checked out (for example under `.claude/worktrees`; `git worktree list`), so the loop can use it in `~/wt/M0`. Keep the main
   checkout (`/Users/lijie/Desktop/PERSONAL-PROJECTS/data-app`; never a path with spaces) on `main` and clean; add `.claude/`
   to `.git/info/exclude` until #30 (whose `.gitignore` ignores `/.claude/`) is on `main`.
6. Make sure `gh auth status` passes and that `git push` and `gh pr create --draft` run without a prompt.
7. Add allow rules for the command classes the loop uses: `git worktree add/remove/list`, `git merge`, `git fetch`,
   `pnpm install`, `pnpm lint/typecheck/agent:test/build/-F`,
   `npx expo export/install/prebuild/lint/start`, `npx jest`, `pod install`, `xcodebuild`, `xcrun simctl`,
   `~/.maestro/bin/maestro`, `lsof`, `kill`, `perl`, `jq`, `gh pr create/edit/checks/comment/ready/view/list`,
   `gh run list`, `docker ps`, `pmset -g`, `df`, and `cp/rm/mkdir` under `~/wt`, `~/.storelah-mobile-loop` and the scratchpad. A denial pauses that piece of
   work and is reported. It never counts as a failure, and the agents never work around it.
8. Optional: `eas login`. Xcode 27, the iPhone 18 Pro (iOS 27) simulator, Maestro 2.11 and `openjdk@17` are installed; the
   simulator gates (G-SIM, G-E2E) skip with a note if the simulator is unavailable.

**Then** copy the script out of #30 (refresh it this way before every start or resume):

```sh
mkdir -p ~/.storelah-mobile-loop && git -C /Users/lijie/Desktop/PERSONAL-PROJECTS/data-app fetch origin && git -C /Users/lijie/Desktop/PERSONAL-PROJECTS/data-app show origin/feat/mobile-app-foundation:app-development/orchestrate-mobile-build.workflow.js > ~/.storelah-mobile-loop/orchestrate-mobile-build.workflow.js
```

and in Claude Code at the repo root say:

```
run the workflow at /Users/lijie/.storelah-mobile-loop/orchestrate-mobile-build.workflow.js
```

That makes Claude call the Workflow tool with the absolute
`{ scriptPath: "/Users/lijie/.storelah-mobile-loop/orchestrate-mobile-build.workflow.js" }`. Optional `args`: a JSON object,
or just a hard-stop string such as `"06:45"`. A given `hardStop` overrides the `hardStopEpoch` stored in `progress.json`.

| arg | default | meaning |
|---|---|---|
| `milestones` | all | run only these, e.g. `["M1","M2"]`; include `"M0"` to keep the #30 review lane |
| `hardStop` | `"07:30"` | local hard stop; no new Tier B after hardStop−2h, no new task after hardStop−1h (the first log line prints the resulting times) |
| `maxRounds` | `4` | 1 implementation plus up to 3 fix rounds per task, then the task is parked |
| `maxReviewCycles` | `6` | review cycles per PR lane in one run |
| `allowBattery` | `false` | let the preflight pass without AC power |

**To resume** after a kill, a crash or the next evening, refresh the copy and run the same sentence. The plan agent rebuilds everything from
`progress.json` and git. If you still have the previous run id, `{ scriptPath, resumeFromRunId }` also replays the cached
agent results that are unchanged.

**To stop it cleanly**, `touch ~/.storelah-mobile-loop/STOP`. Work in flight finishes, nothing red is pushed, and the
report is still written.

The script returns no value (it has no top-level `return`, so `node --check` passes on a `.mjs` copy). Its last log line
summarises milestones, PRs, tasks and the agent-call count; the full result is `~/.storelah-mobile-loop/report.md` and
`run.final` in `progress.json`. Past 900 agent calls the run halts (no new task or lane agent) and still writes the report;
a crashed lane or build step is logged and never skips the report.

---

## 2. Roles

Every role is a fresh subagent. The script itself is the orchestrator: it holds the control flow, and agents do every file,
git and `gh` action.

| Role | Does | Never |
|---|---|---|
| **Orchestrator** (the script) | runs preflight, reads the plan, picks the next ready task, runs the task cycle, decides when to park, open PRs and start review lanes, limits review lanes to 2, enforces the stop window | edits code; merges PRs |
| **Stop checker** (cheap, before every task and review cycle) | checks the `STOP` file, the hard-stop time, free disk below 8 GB, and that the main checkout is dirty or not on `main` | changes anything except `run.lastStop` |
| **Plan reader** (once per run) | parses `07-TASKS.md` (milestone headings, task tables, skill keys, gate names expanded from `06-TESTING.md`) and merges `progress.json` and git | starts work |
| **Planner** (one per milestone) | writes a brief of 250 words or fewer for each pending task: files, signatures, fixtures, skills, gate commands, pitfalls, and how to split anything over about 400 lines | writes code |
| **Implementer** (round 1 of each task) | checks that dependency commits are in `HEAD`, implements with tests, runs the task's gates in the milestone worktree | commits, pushes, adds dependencies (only T13 touches the lockfile) |
| **Independent verifier** (every round) | re-runs every gate itself, checks each acceptance line with evidence, reviews the diff with the CI reviewer's rubric plus the lenses from the task's skill keys (D/I `apple-design`, R or any mobile task `react-native-best-practices`, SEC or any non-mobile task a security lens) | fixes code; trusts the implementer's output |
| **Fixer** (rounds 2..N) | fixes the root causes behind failing gates or verifier findings across the whole change | commits |
| **Committer** (acts for the orchestrator) | makes one conventional commit per task with a `Task: Txx` trailer, checks the message for attribution, records the sha | pushes |
| **Parker** | saves the diff to `~/.storelah-mobile-loop/stash/Txx-<ts>.patch`, resets the worktree, records the reason | deletes work |
| **Syncer** (prepare, PR opener, every review cycle) | runs the parent → child merge cascade step for one branch (§4) | rebases, force-pushes, resolves conflicts silently |
| **PR opener** | syncs from the parent (cascade), merges the PR base head before opening, runs the per-milestone gate chain from `06-TESTING.md` (G-ROOT, G-BUILD when web-touching, G-AGENT, G-SHARED, G-MOBILE from M3, G-PREBUILD for M3/M5/M6, G-SIM from M3 and G-E2E when flows exist, both skippable), pushes, opens the PR in the house format against its parent branch | opens a PR against the wrong base |
| **Review-loop runner** (one agent per CI review cycle; lanes M0 = #30 and M1..M6) | syncs from the parent (cascade), runs `~/.claude/skills/fix-review-loop` against the CI Claude reviewer, retargets to `main` when the base PR has merged | amends, rebases, force-pushes, merges |
| **Reporter** | retargets PRs whose base has merged, writes `~/.storelah-mobile-loop/report.md`, posts it on the top open PR | merges |

Skills the agents load come from each task's skill column in `07-TASKS.md`: implementers load V
`vercel-react-native-skills`, A `animate-expo`, R `react-native-best-practices` and I `ios-design-agent-skill` +
`apple-design`; N (and every non-mobile task) means reading `docs/agents/working-notes.md`, `docs/architecture/*.md` and
`node_modules/next/dist/docs/`. D and SEC are verifier lenses. The PR opener loads `MR-description`. Because
`fix-review-loop` is `disable-model-invocation`, the runner reads its `SKILL.md` and follows it; it does not invoke the skill.

---

## 3. Per-task cycle

```
stop check → mode "stop" (or "tierA" during Tier B): halt the pass
round 1: implementer  → gates red?  → round 2 (fixer gets the gate output)
                      → blocked?    → park as "blocked" (permission denial, dependency not in branch)
         verifier     → findings?   → round 2 (fixer gets the findings with file:line)
         committer    → one commit "<type>(<scope>): <title>" … "Task: Txx"; tasks.Txx = done + sha
rounds 2..maxRounds: fixer → verifier → committer, same rules
out of rounds → park: diff to stash/, worktree reset to HEAD, reason in progress.json
```

- A task runs only when every task in `depends_on` is `done`. If a dependency is parked or blocked, the dependent task
  becomes `blocked`.
- Before the overnight passes start, every transitive dependency of a Tier A task is promoted to Tier A (for example T08b,
  because T30a needs it), so Tier A never waits on Tier B work.
- After the rest of a milestone, each parked Tier A task is retried once. If it fails again, it goes under "Parked" in the
  PR body.
- Tasks inside a milestone run one at a time, in the order of `07-TASKS.md`, in the milestone's worktree. That is the safe
  default. Parallelism comes from review lanes running alongside the next milestone's build.
- Gates run with `CI=1 EXPO_NO_GIT_STATUS=1 perl -e 'alarm shift; exec @ARGV' 540 … </dev/null` (this Mac has no
  `timeout`). Long steps run in the background and are polled. DB gates source `env.gates` and abort unless the URL is
  `localhost:5499/storelah_test`. Because a review lane and the next milestone's task can run at the same time, DB gates
  are serialised with a `~/.storelah-mobile-loop/db.lock` directory (a lock older than 30 minutes counts as stale).

## 4. Per-milestone cycle

One branch and one PR per milestone, stacked in order on #30:

| Milestone | Branch | PR base |
|---|---|---|
| M0 baseline (#30, review lane only, no tasks) | `feat/mobile-app-foundation` (exists) | `main` |
| M1 shared | `feat/mobile-m1-shared`, from `origin/feat/mobile-app-foundation` | `feat/mobile-app-foundation` (`main` if #30 merged) |
| M2 backend | `feat/mobile-m2-backend` | `feat/mobile-m1-shared` |
| M3 mobile foundation | `feat/mobile-m3-foundation`, from the M1 head | `feat/mobile-m2-backend` |
| M4 app page | `feat/mobile-m4-app-page` | `feat/mobile-m3-foundation` |
| M5 capture | `feat/mobile-m5-capture` | `feat/mobile-m4-app-page` |
| M6 build, templates, voice, polish | `feat/mobile-m6-build-voice` | `feat/mobile-m5-capture` |

```
prepare: worktree ~/wt/Mn on its branch (created from the "from" head in the 07 heading: M1 from
         origin/feat/mobile-app-foundation, M(n-1) otherwise, except M3 from M1; an existing branch is used as is, never
         reset) → sync from parent (cascade) → pnpm install → planner briefs
Tier A tasks (task cycle) → retry parked once
all Tier A done or parked → PR opener: sync from parent, merge PR base head → per-milestone gates (06) → push → gh pr create --base <parent>
                            (draft when two review lanes are busy; the lane marks it ready later)
start review lane Rn in the background → move on to M(n+1), which branches from Mn's head
(M6 has no Tier A: its PR opens in the Tier B pass)
```

After every milestone has had its Tier A pass, the **Tier B pass** walks the milestones in order. It waits for that
milestone's review lane to finish (the lane owns the worktree), syncs from the parent, runs the remaining tasks, then starts a new lane. The lane
pushes the whole batch at once and the clean streak goes back to 0.

### Parent → child merge cascade

Stacked pairs: #30 → M1, M1 → M2, M1 → M3 until PR-3 opens then M2 → M3, M3 → M4, M4 → M5, M5 → M6. A parent gets new
commits from its own review lane (fixes) or from a merge it took itself, so every sync below pulls them one level down, and
the next sync of the grandchild takes them further:

```
sync(child) in the child's own worktree, by whoever owns it at that moment (builder or its lane, never both):
  P = child's "from" branch until its PR opens, then its PR base (#30's branch for M1; nothing for M0)
  git fetch origin; take the newer of local P and origin/P (the one that contains the other)
  already an ancestor of HEAD → nothing to do
  else git merge --no-ff --no-edit P  (a merge commit; never rebase, amend or force-push)
  conflict → git merge --abort, note it in progress.json and the report, carry on; the next sync retries
when: prepare (Tier A and Tier B), PR opener (before its gates), step 0 of every review-lane cycle (the merge rides that
      cycle's gates and its one push, so the child's clean streak restarts only through the normal cycle)
```

Order matters only for latency: #30's lane fixes reach M6 after one sync per level. The diff of a child PR does not change
when it merges its base (GitHub diffs against the base), but the push restarts that PR's CI review.

### Review lane (fix-review-loop against the CI reviewer)

The run starts lane M0 on PR #30 (worktree `~/wt/M0`, branch `feat/mobile-app-foundation`, gates as below) before M1's
Tier A pass, and a lane per milestone PR as each opens. Lanes share the limit of 2.

Each cycle is one agent. The script tracks the clean streak.

```
cycle: stop check (hard only) → runner:
  detect == github, gh auth ok; draft → gh pr ready; sync from parent (cascade); base PR merged → merge base, push,
  gh pr edit --base main
  streak 1 → SINCE, review.sh rerun, wait     | otherwise latest-or-wait for a report newer than SINCE
  wait = repeat `review.sh wait "$SINCE" 540` (exit 3) for up to 60 min; exit 2 → lint fix or one rerun
  DONE=yes and the `Tests` workflow checks (`agent-test`, `checks`, `upgrade-path`) are green → clean (streak+1)
  else SKILL.md steps 3-5: verify findings (Fix / Fix differently / Dispute), sweep the whole diff with no finding cap,
       fix root causes, converge locally with a fresh verifier, run the gates, ONE commit, SINCE, push → fixed (streak 0)
exit: streak 2 (two clean reviews in a row) → milestone "clean"; disputed / inconclusive / blocked / timeout → lane ends,
      noted in the report; maxReviewCycles reached → lane ends
```

Repo-mapped gates for the runner: `pnpm lint && pnpm exec next typegen && pnpm typecheck`, `pnpm agent:test` (with
`env.gates`), `pnpm -F @storelah/shared typecheck && pnpm -F @storelah/shared test`, and `apps/mobile/scripts/gates.sh`
when `apps/mobile` changed. There is no formatter. Settled decisions live in `docs/decisions/` and
`docs/agents/working-notes.md`.

**Never merge, retarget instead.** You merge PRs on GitHub in the morning: #30 first, then PR-1 … PR-6. Each lane cycle
and the final reporter check whether a PR's base PR has merged. If it has, they merge the base into the branch, push, and
run `gh pr edit <n> --base main`. A child merged into a dead base never reaches `main`, so retarget before merging it.
Children take parent commits only through the cascade and this retarget, always as merge commits.

## 5. progress.json

`~/.storelah-mobile-loop/progress.json` is the resume source. Writers hold the `~/.storelah-mobile-loop/progress.lock` directory (mkdir lock, stale after 5 minutes). Git is the second source: `git log --grep '^Task: Txx$'` and
`gh pr list --head`. Agents update only their own keys with `jq` into a temp file followed by `mv`.

```json
{
  "version": 1,
  "run": { "startedAt": "…", "hardStopEpoch": 1760398200, "lastStop": null, "final": null },
  "milestones": {
    "M1": { "branch": "feat/mobile-m1-shared", "base": "main", "worktree": "~/wt/M1",
            "status": "pending|building|review|clean|blocked", "pr": null, "cleanStreak": 0, "cycles": 0, "since": null }
  },
  "tasks": {
    "T01": { "status": "pending|running|done|parked|blocked", "attempts": 0, "commit": null,
             "reason": null, "stash": null, "retried": false, "updatedAt": "…" }
  }
}
```

On resume, the plan agent re-reads `07-TASKS.md` and `progress.json`. It marks a task done when its `Task:` commit exists,
or when its title starts `**done in #30**` (`commit` = `origin/feat/mobile-app-foundation` head at plan-read time, or #30's
merge commit if it has merged; `baseline: true`; baseline tasks never
count as a milestone's own work when deciding whether to open its PR). A
task left `running` with uncommitted changes has those changes saved to `stash/<id>-resume.patch`, its worktree reset, and
goes back to `pending`. The agent also confirms PR numbers with `gh`. Review lanes resume from the stored `cleanStreak` and
`since`, and `hardStopEpoch` is kept while it is still in the future unless `hardStop` is passed. After each pass the script
logs every task left pending and what it waits on.

## 6. Stop conditions

| Condition | Effect |
|---|---|
| `~/.storelah-mobile-loop/STOP` exists | no new task or review cycle; reporter runs |
| local time ≥ hardStop−2h (05:30 by default) | no new Tier B task |
| local time ≥ hardStop−1h (06:30 by default) | no new task; review cycles continue |
| local time ≥ hardStop (07:30 by default) | review lanes stop too (no review wait runs past it); reporter runs |
| 900 agent calls | same as a hard stop; the report still runs |
| free disk < 8 GB, or the main checkout is dirty or off `main` | same as a hard stop |
| every milestone `clean` (two clean reviews) | normal end |
| preflight fails (no AC power, < 25 GB, test DB missing, `gh` not authenticated, tasks file missing, `origin/feat/mobile-app-foundation` missing, #30 closed unmerged, #30's latest `mobile` check failing, `feat/mobile-app-foundation` checked out in a worktree other than `~/wt/M0`) | does not start |

Usage-limit or rate-limit errors are treated as waits, not failures. Install or registry failures get 3 retries before the
task is parked.

## 7. Invariants checked before every commit, push, PR body and comment

- No attribution: the text must match nothing in
  `co-authored-by:.*(claude|anthropic)|generated with \[?claude|claude\.com/claude-code|noreply@anthropic\.com`
  (case-insensitive). This also applies to `--body-file`. The user's CLAUDE.md overrides any harness reminder that asks
  for those lines, and the PreToolUse hook blocks them as a second line of defence.
- The branch is never `main`; no force-push, amend or rebase of anything pushed.
- No edits to `.github/workflows/claude-*.yml`. No `drizzle/*.sql` except in T14b.
- `grep -rn "@anthropic-ai\|ANTHROPIC_API_KEY" apps packages src` stays empty. App AI stays on Qwen/DashScope, with Grok STT
  via OpenRouter.
- DB gates only ever see `localhost:5499/storelah_test`.

## 8. Morning handoff

`~/.storelah-mobile-loop/report.md` (also posted on the top open PR) lists, for each PR: URL, base, clean streak and cycles.
For each task it gives the status and sha; parked or blocked tasks also get their reason and stash path. It also covers
paused lanes and permission denials, gates that were skipped, and the merge and retarget order. Then:

1. Rerun the review once on any PR whose lane ended with a streak of 1.
2. Merge #30 first. Then, in order M1 … M6: retarget the PR to `main` (`gh pr edit <n> --base main`, after merging `main`
   into it if GitHub reports a conflict) as soon as its parent has merged, and only then merge it.
3. Follow the simulator runbook (`08-RUNBOOK-NEXT-DAY.md` Path A, commands in `app-commands.md`). Then run Maestro with
   `~/.maestro/bin/maestro test apps/mobile/maestro/flows`.
4. Answer the open questions in the master plan, then start the next night's run with the same command. It resumes where
   this one stopped.
