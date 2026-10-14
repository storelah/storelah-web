# 05 · Overnight orchestration

How the native app gets built overnight by a multi-agent loop. The loop is the Claude Code Workflow script
[`orchestrate-mobile-build.workflow.js`](./orchestrate-mobile-build.workflow.js). It works through the milestones and tasks in
[`07-TASKS.md`](./07-TASKS.md), keeps its state in `app-development/progress.json`, and can be killed and resumed at any point.

The loop never merges a PR, never pushes `main`, never force-pushes and never adds Claude or Anthropic attribution to a
commit, PR body or comment.

---

## 1. Start it

**Before you go to sleep** (the preflight refuses to start if a hard check fails):

1. Plug in AC power and keep the lid open. In a terminal of your own, run `caffeinate -dimsu &`. The loop is not allowed to
   start it, so preflight only warns when the assertion is missing.
2. Free at least 25 GB (`git worktree remove` each of the 17 stale worktrees under `.claude/worktrees`, about 14 GB, then `git worktree prune`; `prune` alone frees nothing while the directories exist).
3. Start the throwaway test Postgres and migrate it. Every DB gate refuses any host:port other than `localhost:5499`.
   ```sh
   docker run -d --name storelah-test-pg -p 5499:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=storelah_test postgres:17
   DATABASE_URL=postgres://postgres:postgres@localhost:5499/storelah_test DATABASE_DIRECT_URL=postgres://postgres:postgres@localhost:5499/storelah_test pnpm db:migrate
   # both: scripts/migrate.ts:41 prefers DATABASE_DIRECT_URL, and .env sets it to the dev DB on 5434
   ```
4. Write `~/.storelah-mobile-loop/env.gates`: your `.env` keys, with `DATABASE_URL`, `DATABASE_DIRECT_URL` and
   `TEST_DATABASE_URL` pointing at 5499 and a throwaway `BETTER_AUTH_SECRET`. Then `mkdir -p ~/.storelah-mobile-loop/stash`.
5. Add `.claude/` to `.git/info/exclude`. Leave the main checkout on `main` and clean.
6. Make sure `gh auth status` passes and that `git push` and `gh pr create --draft` run without a prompt.
7. Add allow rules for the command classes the loop uses: `git worktree add/remove/list`, `git merge`, `git fetch`,
   `git branch -f`, `git tag`, `pnpm install`, `pnpm lint/typecheck/agent:test/build/-F`,
   `npx expo export/install/prebuild/lint`, `npx jest`, `perl`, `jq`, `gh pr create/edit/checks/comment/ready/view/list`,
   `gh run list`, `docker ps`, `pmset -g`, `df`, and `cp/rm/mkdir` under `~/wt`, `~/.storelah-mobile-loop` and the scratchpad. A denial pauses that piece of
   work and is reported. It never counts as a failure, and the agents never work around it.
8. Optional: `eas login`, and start the Xcode download.

**Then, in Claude Code at the repo root:**

```
run the workflow at app-development/orchestrate-mobile-build.workflow.js
```

That makes Claude call the Workflow tool with
`{ scriptPath: "app-development/orchestrate-mobile-build.workflow.js" }`. Optional `args`, passed as a JSON object:

| arg | default | meaning |
|---|---|---|
| `milestones` | all | run only these, e.g. `["M1","M2"]` |
| `hardStop` | `"07:30"` | local hard stop; no new Tier B after hardStop−2h, no new task after hardStop−1h |
| `maxRounds` | `4` | 1 implementation plus up to 3 fix rounds per task, then the task is parked |
| `maxReviewCycles` | `6` | review cycles per PR lane in one run |
| `allowBattery` | `false` | let the preflight pass without AC power |

**To resume** after a kill, a crash or the next evening, run the same sentence. The plan agent rebuilds everything from
`progress.json` and git. If you still have the previous run id, `{ scriptPath, resumeFromRunId }` also replays the cached
agent results that are unchanged.

**To stop it cleanly**, `touch ~/.storelah-mobile-loop/STOP`. Work in flight finishes, nothing red is pushed, and the
report is still written.

The script returns no value (it has no top-level `return`, so `node --check` passes on a `.mjs` copy). Its last log line
summarises milestones, PRs and tasks; the full result is `~/.storelah-mobile-loop/report.md` and `run.final` in
`progress.json`.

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
| **Implementer** (round 1 of each task) | checks that dependency commits are in `HEAD`, implements with tests, runs the task's gates in the milestone worktree | commits, pushes, adds dependencies (only T01 and T20a touch the lockfile) |
| **Independent verifier** (every round) | re-runs every gate itself, checks each acceptance line with evidence, reviews the diff with the CI reviewer's rubric plus the lenses from the task's skill keys (D/I `apple-design`, R or any mobile task `react-native-best-practices`, SEC or any non-mobile task a security lens) | fixes code; trusts the implementer's output |
| **Fixer** (rounds 2..N) | fixes the root causes behind failing gates or verifier findings across the whole change | commits |
| **Committer** (acts for the orchestrator) | makes one conventional commit per task with a `Task: Txx` trailer, checks the message for attribution, records the sha | pushes |
| **Parker** | saves the diff to `~/.storelah-mobile-loop/stash/Txx-<ts>.patch`, resets the worktree, records the reason | deletes work |
| **PR opener** | merges the parent milestone head (once, before opening), runs the per-milestone gate chain from `06-TESTING.md` (G-ROOT, G-BUILD when web-touching, G-AGENT, G-SHARED, G-MOBILE from M3, G-PREBUILD for M3/M5/M6), pushes, opens the PR in the house format against its parent branch | opens a PR against the wrong base |
| **Review-loop runner** (one agent per CI review cycle) | runs `~/.claude/skills/fix-review-loop` against the CI Claude reviewer, retargets to `main` when the base PR has merged | amends, rebases, force-pushes, merges |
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

One branch and one PR per milestone, stacked in order:

| Milestone | Branch | PR base |
|---|---|---|
| M1 shared | `feat/mobile-m1-shared` | `main` |
| M2 backend | `feat/mobile-m2-backend` | `feat/mobile-m1-shared` |
| M3 mobile foundation | `feat/mobile-app-foundation`, from the M1 head (the existing branch has no `Task:` commits, so it is reset there after its old head is tagged `backup/…`) | `feat/mobile-m2-backend` |
| M4 app page | `feat/mobile-m4-app-page` | `feat/mobile-app-foundation` |
| M5 capture | `feat/mobile-m5-capture` | `feat/mobile-m4-app-page` |
| M6 build, templates, voice, polish | `feat/mobile-m6-build-voice` | `feat/mobile-m5-capture` |

```
prepare: worktree ~/wt/Mn on its branch (created from the "from" head in the 07 heading: M(n-1), except M3 from M1),
         pnpm install, planner briefs
Tier A tasks (task cycle) → retry parked once
all Tier A done or parked → PR opener: merge parent head once → per-milestone gates (06) → push → gh pr create --base <parent>
                            (draft when two review lanes are busy; the lane marks it ready later)
start review lane Rn in the background → move on to M(n+1), which branches from Mn's head
(M6 has no Tier A: its PR opens in the Tier B pass)
```

After every milestone has had its Tier A pass, the **Tier B pass** walks the milestones in order. It waits for that
milestone's review lane to finish (the lane owns the worktree), runs the remaining tasks, then starts a new lane. The lane
pushes the whole batch at once and the clean streak goes back to 0.

### Review lane (fix-review-loop against the CI reviewer)

Each cycle is one agent. The script tracks the clean streak.

```
cycle: stop check (hard only) → runner:
  detect == github, gh auth ok; draft → gh pr ready; base PR merged → merge base once, push, gh pr edit --base main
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

**Never merge, retarget instead.** You merge PRs on GitHub in the morning, PR-1 first. Each lane cycle and the final
reporter check whether a PR's base PR has merged. If it has, they merge the base into the branch once, push, and run
`gh pr edit <n> --base main`. Children never merge their parent again after their PR opens, except for this retarget.

## 5. progress.json

`app-development/progress.json` is the resume source. Git is the second source: `git log --grep '^Task: Txx$'` and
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

On resume, the plan agent re-reads `07-TASKS.md` and `progress.json`. It marks a task done when its `Task:` commit exists. A
task left `running` with uncommitted changes has those changes saved to `stash/<id>-resume.patch`, its worktree reset, and
goes back to `pending`. The agent also confirms PR numbers with `gh`. Review lanes resume from the stored `cleanStreak` and
`since`, and `hardStopEpoch` is kept while it is still in the future.

## 6. Stop conditions

| Condition | Effect |
|---|---|
| `~/.storelah-mobile-loop/STOP` exists | no new task or review cycle; reporter runs |
| local time ≥ hardStop−2h (05:30) | no new Tier B task |
| local time ≥ hardStop−1h (06:30) | no new task; review cycles continue |
| local time ≥ hardStop (07:30) | review lanes stop too; reporter runs |
| free disk < 8 GB, or the main checkout is dirty or off `main` | same as a hard stop |
| every milestone `clean` (two clean reviews) | normal end |
| preflight fails (no AC power, < 25 GB, test DB missing, `gh` not authenticated, tasks file missing) | does not start |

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
2. Merge PR-1 through PR-6 in order. Retarget any child the loop did not retarget with `gh pr edit --base main`.
3. Install Xcode and follow the simulator runbook in the plan (Path A). Then run Maestro with
   `maestro test apps/mobile/maestro/flows`.
4. Answer the open questions in the master plan, then start the next night's run with the same command. It resumes where
   this one stopped.
