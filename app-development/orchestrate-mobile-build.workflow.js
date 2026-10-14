export const meta = {
  name: 'orchestrate-mobile-build',
  description: 'Overnight loop for the Storelah Expo app: tasks from app-development/07-TASKS.md, gates, independent verifiers, one stacked PR per milestone, fix-review-loop until two clean reviews',
  whenToUse: 'Start or resume the overnight native mobile build. State lives in app-development/progress.json; see app-development/05-ORCHESTRATION.md',
  phases: [
    { title: 'Preflight', detail: 'machine, test DB, gh auth, permissions, hard-stop time' },
    { title: 'Plan', detail: 'read 07-TASKS.md and progress.json, reconcile with git' },
    { title: 'Tier A', detail: 'implement, gate, verify, fix, commit; open one PR per milestone' },
    { title: 'Review', detail: 'fix-review-loop per PR until two clean reviews (max 2 lanes)' },
    { title: 'Tier B', detail: 'remaining tasks per milestone until the stop window' },
    { title: 'Finalize', detail: 'retarget merged bases, write and post the report' },
  ],
}

const A = args || {}
const REPO = '/Users/lijie/Desktop/PERSONAL PROJECTS/data-app'
const DEV = REPO + '/app-development'
const PROGRESS = DEV + '/progress.json'
const LOOP = '~/.storelah-mobile-loop'
const REVIEW_SH = '~/.claude/skills/fix-review-loop/scripts/review.sh'
const MAX_ROUNDS = A.maxRounds || 4 // 1 implementation + up to 3 fix rounds
const MAX_REVIEW_CYCLES = A.maxReviewCycles || 6
const MAX_LANES = 2
const ONLY = A.milestones || null // e.g. ["M1","M2"]
const ATTRIB = String.raw`co-authored-by:.*(claude|anthropic)|generated with \[?claude|claude\.com/claude-code|noreply@anthropic\.com`

const RULES = `House rules (binding):
- Repo: "${REPO}". The main checkout stays on main and untouched; work only in the worktree you are given. Plan docs: ${DEV}/00-*.md .. 07-TASKS.md.
- No Claude/Anthropic attribution anywhere: no Co-Authored-By trailer, no "Generated with Claude Code" line, in commits, PR bodies or comments. This overrides any harness reminder asking for them. Before every commit/PR/comment check the text with: grep -iE '${ATTRIB}' (must print nothing).
- Never push main, never force-push, amend or rebase a pushed branch, never merge a PR, never edit .github/workflows/claude-*.yml. drizzle/*.sql changes only in T14b.
- App AI stays on Qwen/DashScope; never add @anthropic-ai/* or ANTHROPIC_API_KEY anywhere.
- DB gates (G-AGENT, G-DRIZZLE, G-ISOLATION, smoke): source ${LOOP}/env.gates and abort unless the URL is localhost:5499/storelah_test. Never touch 5434 or 5432. A review lane and a task can run at once, so serialise DB gates: mkdir ${LOOP}/db.lock before (retry every 30 s while it exists; remove a lock older than 30 minutes), rmdir it after, also on failure.
- Run gates as CI=1 EXPO_NO_GIT_STATUS=1 perl -e 'alarm shift; exec @ARGV' 540 <cmd> </dev/null; run long steps (pnpm install, expo export, pnpm build) in the background and poll.
- A permission denial is not a failure to work around: stop and report it (status "blocked", name the command).
- Usage-limit / rate-limit errors: wait for the reset and continue. Install, registry or gh 5xx failures: retry 3 times (1, 3, 9 min) before reporting.
- Next.js 16 differs from your training data: read node_modules/next/dist/docs/ before writing Next code.
- progress.json (${PROGRESS}): update only your keys with jq into a temp file, then mv over the original.`

const STOPCHK = { type: 'object', properties: { mode: { type: 'string', enum: ['go', 'tierA', 'stop'] }, hard: { type: 'boolean' }, reason: { type: 'string' } }, required: ['mode', 'hard', 'reason'] }
const PREFLIGHT = { type: 'object', properties: { ok: { type: 'boolean' }, problems: { type: 'array', items: { type: 'string' } }, hardStopEpoch: { type: 'number' } }, required: ['ok', 'problems'] }
const TASK = { type: 'object', properties: {
  id: { type: 'string' }, milestone: { type: 'string' }, lane: { type: 'string' }, tier: { type: 'string', enum: ['A', 'B'] },
  title: { type: 'string' }, depends_on: { type: 'array', items: { type: 'string' } }, files: { type: 'array', items: { type: 'string' } },
  acceptance: { type: 'string' }, gates: { type: 'array', items: { type: 'string' } }, skills: { type: 'array', items: { type: 'string' } }, isOpenTask: { type: 'boolean' },
  status: { type: 'string', enum: ['pending', 'done', 'parked', 'blocked'] }, commit: { type: 'string' }, retried: { type: 'boolean' } },
  required: ['id', 'milestone', 'tier', 'title', 'depends_on', 'acceptance', 'gates', 'status'] }
const MILESTONE = { type: 'object', properties: {
  id: { type: 'string' }, branch: { type: 'string' }, base: { type: 'string' }, from: { type: 'string' }, worktree: { type: 'string' }, title: { type: 'string' },
  status: { type: 'string', enum: ['pending', 'building', 'review', 'clean', 'blocked'] }, pr: { type: 'integer' },
  cleanStreak: { type: 'integer' }, since: { type: 'string' } },
  required: ['id', 'branch', 'base', 'from', 'worktree', 'title', 'status'] }
const PLAN = { type: 'object', properties: { milestones: { type: 'array', items: MILESTONE }, tasks: { type: 'array', items: TASK }, notes: { type: 'string' } }, required: ['milestones', 'tasks'] }
const BRIEFS = { type: 'object', properties: { briefs: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, brief: { type: 'string' } }, required: ['id', 'brief'] } } }, required: ['briefs'] }
const STEP = { type: 'object', properties: { status: { type: 'string', enum: ['green', 'red', 'blocked'] }, summary: { type: 'string' }, gateOutput: { type: 'string' }, files: { type: 'array', items: { type: 'string' } } }, required: ['status', 'summary', 'gateOutput'] }
const VERDICT = { type: 'object', properties: { pass: { type: 'boolean' }, findings: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, line: { type: 'integer' }, problem: { type: 'string' }, fix: { type: 'string' } }, required: ['file', 'problem', 'fix'] } } }, required: ['pass', 'findings'] }
const DONE = { type: 'object', properties: { ok: { type: 'boolean' }, sha: { type: 'string' }, note: { type: 'string' } }, required: ['ok', 'note'] }
const OPEN = { type: 'object', properties: { ok: { type: 'boolean' }, pr: { type: 'integer' }, url: { type: 'string' }, note: { type: 'string' } }, required: ['ok', 'note'] }
const CYCLE = { type: 'object', properties: { state: { type: 'string', enum: ['clean', 'fixed', 'disputed', 'inconclusive', 'blocked', 'timeout'] }, since: { type: 'string' }, note: { type: 'string' } }, required: ['state', 'since', 'note'] }

// ---------- helpers ----------
async function stopCheck(label, phaseName) {
  const r = await agent(`${RULES}
Stop check (do not change anything except run.lastStop in progress.json when you return "stop"). Read run.hardStopEpoch from ${PROGRESS}. Run: date +%s; df -g ~ ; test -f ${LOOP}/STOP; git -C "${REPO}" status --porcelain --untracked-files=no; git -C "${REPO}" branch --show-current.
hard=true when: the STOP file exists, now >= hardStopEpoch, free disk < 8 GB, or the main checkout is dirty or not on main.
mode: "stop" when hard, or now >= hardStopEpoch-3600 (no new task after 06:30); "tierA" when now >= hardStopEpoch-7200 (no new Tier B after 05:30); else "go". Reason: one line.`,
  { label: 'stop-check ' + label, phase: phaseName, schema: STOPCHK, effort: 'low' })
  return r || { mode: 'stop', hard: true, reason: 'stop check agent failed' }
}

// Skill keys from the skill column of 07-TASKS.md. Implementers load V/A/R/I; verifiers apply D/R/SEC.
const IMPL_SKILLS = { V: 'vercel-react-native-skills', A: 'animate-expo', R: 'react-native-best-practices', I: 'ios-design-agent-skill' }
function isMobile(t) { return t.lane === 'Ma' || t.lane === 'Mb' || (t.files || []).some(f => f.indexOf('apps/mobile') === 0) }
function skillsFor(t) {
  const keys = t.skills || []
  const load = keys.filter(k => IMPL_SKILLS[k]).map(k => IMPL_SKILLS[k])
  if (keys.includes('I')) load.push('apple-design')
  const out = []
  if (load.length) out.push(`Load the skills ${load.join(', ')} before writing code (open only the rule files you need).`)
  if (isMobile(t)) out.push('Work in apps/mobile; follow 03-ARCHITECTURE.md and 04-DESIGN-SYSTEM.md for stack, design and motion rules.')
  if (keys.includes('N') || !isMobile(t)) out.push('Read docs/agents/working-notes.md, the relevant docs/architecture/*.md and node_modules/next/dist/docs/ before writing code. Keep web behaviour identical (shims at old paths).')
  return out.join(' ')
}
function verifierLens(t) {
  const keys = t.skills || []
  const out = []
  if (keys.includes('D') || keys.includes('I')) out.push('load apple-design and apply it')
  if (keys.includes('R') || isMobile(t)) out.push('load react-native-best-practices and apply it')
  if (keys.includes('SEC') || !isMobile(t)) out.push('apply a security-review lens (auth, tenant isolation, injection, secrets)')
  return out.length ? 'Also ' + out.join('; ') + '.' : ''
}

function taskCtx(t, m) {
  return `Task ${t.id} "${t.title}" (lane ${t.lane || '-'}, tier ${t.tier}, skill keys ${(t.skills || []).join(',') || 'none'}) in milestone ${m.id}.
Worktree: ${m.worktree} (branch ${m.branch}). Depends on: ${t.depends_on.join(', ') || 'none'}.
Files: ${(t.files || []).join(', ') || 'see brief'}.
Acceptance: ${t.acceptance}
Gates: ${t.gates.join(' ; ')}`
}

async function park(t, m, status, reason, ph) {
  await agent(`${RULES}
Park task ${t.id} in ${m.worktree}. Save the full uncommitted change (tracked and untracked) as ${LOOP}/stash/${t.id}-$(date +%Y%m%dT%H%M).patch (git add -A; git diff --cached --binary > patch; git reset -q), then restore the worktree to HEAD (git checkout -- . && git clean -fd, inside that worktree only). Set tasks.${t.id} in progress.json to {status:"${status}", reason, stash, updatedAt}. Reason: ${reason.slice(0, 1500)}`,
  { label: `park ${t.id}`, phase: ph, schema: DONE, effort: 'low' })
  t.status = status
  log(`${t.id} ${status}: ${reason.slice(0, 160)}`)
  return false
}

async function runTask(t, m, brief) {
  const ph = t.tier === 'A' ? 'Tier A' : 'Tier B'
  const deps = t.depends_on.map(id => byId[id]).filter(d => d && d.commit).map(d => `${d.id}=${d.commit}`).join(', ')
  let feedback = ''
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const role = round === 1 ? 'implementer' : 'fixer'
    const impl = await agent(`${RULES}
You are the ${role} for one task. ${skillsFor(t)}
${taskCtx(t, m)}
Planner brief (guidance; the current tree wins on conflicts): ${brief || 'none, derive from 07-TASKS.md and the plan docs'}
${round === 1 ? `First: set tasks.${t.id}.status="running" in progress.json and increment attempts. Check each dependency commit is in HEAD (git merge-base --is-ancestor <sha> HEAD): ${deps || 'none recorded'}; if one is missing, return status "blocked" with reason "dependency not in branch".` : `The worktree holds the previous attempt. Fix the root cause of every item below across the whole change, not just the cited lines:\n${feedback.slice(0, 6000)}`}
Stay within the task's files and about 400 changed lines; do not add dependencies unless the task says so (only T01 and T20a touch a lockfile). Write tests with the code. Do NOT commit or push.
Run every gate listed above in this worktree. Return status green only if all pass; gateOutput = the last ~60 lines of each failing gate (or a one-line pass summary per gate).`,
    { label: `${role} ${t.id} r${round}`, phase: ph, schema: STEP })
    if (!impl) { feedback = 'The previous agent died before returning; inspect the worktree and finish the task.'; continue }
    if (impl.status === 'blocked') return park(t, m, 'blocked', impl.summary, ph)
    if (impl.status === 'red') { feedback = 'Gates failed:\n' + impl.gateOutput; continue }
    const v = await agent(`${RULES}
You are an independent verifier. You did not write this change and must not edit code. ${taskCtx(t, m)}
1. Re-run every gate yourself in the worktree; do not trust earlier output. A gate you could not run is a failure.
2. Check each acceptance line with evidence (command output, file:line).
3. Review the change (git -C "${m.worktree}" diff HEAD and untracked files) with the CI reviewer's rubric from .github/workflows/claude-code-review.yml (reuse with lookup evidence, nearest-neighbour conventions, guards and rate limits, data leaks across tenants, swallowed errors, duplicate abstractions). ${verifierLens(t)}
4. Confirm no attribution text and no Anthropic SDK or key in the change.
pass=true only when every gate is green, every acceptance line holds and you have no finding. Findings need file, line, problem and the fix.`,
    { label: `verify ${t.id} r${round}`, phase: ph, schema: VERDICT })
    if (!v) { feedback = 'The verifier died; re-run the gates and tighten the change.'; continue }
    if (!v.pass) { feedback = 'Verifier findings:\n' + v.findings.map(f => `- ${f.file}:${f.line || '?'} ${f.problem} -> ${f.fix}`).join('\n'); continue }
    const c = await agent(`${RULES}
Commit task ${t.id} in ${m.worktree} on ${m.branch} (you act for the orchestrator). git add -A (nothing from node_modules, .expo, ios, android or build output), then one commit:
"<type>(<scope>): ${t.title.slice(0, 60)}" + a blank line + what changed and why (2-5 lines) + a blank line + "Task: ${t.id}". Conventional type and scope from the change.
Check the message with the grep above before committing; add no trailer of any other kind. Do not push.
Then set tasks.${t.id} = {status:"done", commit:<sha>, updatedAt} in progress.json. Return ok and the sha.`,
    { label: `commit ${t.id}`, phase: ph, schema: DONE, effort: 'low' })
    if (c && c.ok) { t.status = 'done'; t.commit = c.sha; log(`${t.id} done ${c.sha || ''}`); return true }
    feedback = 'Commit failed: ' + (c ? c.note : 'agent died')
  }
  return park(t, m, 'parked', feedback || 'out of rounds', ph)
}

function depsState(t) {
  const ds = t.depends_on.map(id => byId[id]).filter(Boolean)
  if (ds.some(d => d.status === 'parked' || d.status === 'blocked')) return 'blocked'
  return ds.every(d => d.status === 'done') ? 'ready' : 'wait'
}

async function runReady(list, m, tierGate) {
  let progressed = true
  while (progressed) {
    progressed = false
    for (const t of list) {
      if (t.status !== 'pending') continue
      const s = depsState(t)
      if (s === 'blocked') { t.status = 'blocked'; log(`${t.id} blocked by a parked dependency`); continue }
      if (s !== 'ready') continue
      const stop = await stopCheck(t.id, tierGate === 'A' ? 'Tier A' : 'Tier B')
      if (stop.mode === 'stop' || (tierGate === 'B' && stop.mode === 'tierA')) { log(`stop: ${stop.reason}`); halted = true; return }
      await runTask(t, m, briefs[t.id])
      progressed = true
    }
  }
}

let active = 0
const waiters = []
function acquire() { if (active < MAX_LANES) { active++; return Promise.resolve() } return new Promise(r => waiters.push(r)) }
function release() { const next = waiters.shift(); if (next) next(); else active-- }

async function openPR(m, ph) {
  const done = tasks.filter(t => t.milestone === m.id && t.status === 'done').map(t => t.id + ' ' + (t.commit || ''))
  const parked = tasks.filter(t => t.milestone === m.id && (t.status === 'parked' || t.status === 'blocked')).map(t => t.id)
  const r = await agent(`${RULES}
You are the PR opener for milestone ${m.id} "${m.title}" in ${m.worktree}, branch ${m.branch}, base ${m.base}.
1. If a PR already exists for the branch (gh pr list --head ${m.branch}), push any local commits and return it.
2. ${m.base === 'main' ? 'No parent merge.' : `Merge the current head of ${m.base} into ${m.branch} with a merge commit (only if not merged since branching; it never happens again after the PR opens). Resolve nothing silently: a conflict means status not ok.`}
3. Working tree clean; run the "Gates per milestone (before PR open)" chain from ${DEV}/06-TESTING.md: G-ROOT, G-BUILD (in the background) when the branch or the parent merge touches the web app (src/, agent/, scripts/, root config), G-AGENT, G-SHARED, G-MOBILE from M3 on, G-PREBUILD for M3, M5 and M6. A red gate means status not ok; push nothing red.
4. git push -u origin ${m.branch}. Write the body to a scratch file in the house format (load the MR-description skill): Problem & solution; Changes per task (done: ${done.join(', ') || 'none'}); Screenshots: n/a (no simulator yet); Gates table with results; Parked (${parked.join(', ') || 'none'}) with reasons from progress.json; Review map. Grep the body file for attribution, then gh pr create --base ${m.base} --head ${m.branch} --title "<conventional title>" --body-file <file>${active >= MAX_LANES ? ' --draft (two review lanes are busy; the lane marks it ready later)' : ''}.
5. Set milestones.${m.id} {pr, status:"review"} in progress.json. Return ok, pr number and url.`,
  { label: `open PR ${m.id}`, phase: ph, schema: OPEN })
  if (r && r.ok && r.pr) { m.pr = r.pr; m.status = 'review'; log(`${m.id}: PR #${r.pr} ${r.url || ''}`); return true }
  log(`${m.id}: PR not opened: ${r ? r.note : 'agent died'}`)
  return false
}

async function reviewLane(m) {
  await acquire()
  try {
    let streak = m.cleanStreak || 0
    let since = m.since || ''
    for (let cycle = 1; cycle <= MAX_REVIEW_CYCLES && streak < 2; cycle++) {
      const stop = await stopCheck(`${m.id} lane`, 'Review')
      if (stop.hard) { log(`${m.id} lane stopped: ${stop.reason}`); return }
      const r = await agent(`${RULES}
Review cycle ${cycle} for PR #${m.pr} (${m.id}), worktree ${m.worktree}, branch ${m.branch}. Clean streak ${streak}/2. Last SINCE: ${since || 'none'}.
The fix-review-loop skill cannot be invoked as a skill: read ~/.claude/skills/fix-review-loop/SKILL.md and follow it, with S=${REVIEW_SH}. Gates mapped for this repo (not bun): pnpm lint && pnpm exec next typegen && pnpm typecheck; pnpm agent:test with env.gates; pnpm -F @storelah/shared typecheck && test; apps/mobile/scripts/gates.sh when apps/mobile changed. No formatter. Settled decisions: docs/decisions/ and docs/agents/working-notes.md.
0. $S detect must be github and gh auth status ok, else return blocked. If the PR is a draft, gh pr ready ${m.pr}. If the base PR has merged, run the retarget step (merge the base into the branch once, push, gh pr edit ${m.pr} --base main). If local commits are unpushed, capture SINCE then push.
1. ${streak === 1 ? 'Streak is 1: capture SINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ), run $S rerun, then wait.' : since ? 'Wait for a report newer than SINCE.' : 'Use $S latest if it covers HEAD, else wait.'} Wait by repeating $S wait "$SINCE" 540 while it exits 3, up to 60 minutes (then return timeout). Exit 2: lint gate failed -> fix, commit, push, wait again; delivery failed -> $S rerun once, a second failure -> blocked.
2. $S sections on the report and gh pr checks ${m.pr}: return clean only when DONE=yes and the Tests check passed. A report that only says nothing changed since the last review is inconclusive.
3. Otherwise run SKILL.md steps 3-5: verify each finding (Fix / Fix differently / Dispute), sweep the whole PR diff with the reviewer prompt and no finding cap, fix root causes, converge locally with a fresh verifier subagent until nothing is left, run the gates, make ONE commit (no amend), capture SINCE, push. Return fixed. If every finding is disputed and the sweep is empty, post one gh pr comment with the evidence and return disputed.
Update milestones.${m.id} {cleanStreak, cycles, since} in progress.json. Always return the SINCE you used.`,
      { label: `review ${m.id} c${cycle}`, phase: 'Review', schema: CYCLE })
      if (!r) { log(`${m.id} lane: agent died`); return }
      since = r.since || since
      if (r.state === 'clean') streak++
      else if (r.state === 'fixed') streak = 0
      else { log(`${m.id} lane ends ${r.state}: ${r.note.slice(0, 200)}`); return }
    }
    if (streak >= 2) { m.status = 'clean'; log(`${m.id}: two clean reviews`) } else log(`${m.id}: review cycle cap reached`)
  } finally { release() }
}

// ---------- run ----------
// Shared state used by the helpers above. The run lives in main() so the file has no top-level return.
let milestones = []
let tasks = []
let byId = {}
let halted = false
const briefs = {}
const lanes = {}

async function main() {
phase('Preflight')
const pre = await agent(`${RULES}
Preflight for the overnight loop (${DEV}/05-ORCHESTRATION.md section 1). Check and report each problem in one line: AC power (pmset -g batt) unless args allow battery (${A.allowBattery ? 'allowed' : 'not allowed'}); a caffeinate assertion present (pmset -g assertions); >=25 GB free; gh auth status; jq present; ${REVIEW_SH} detect == github; .claude/ in .git/info/exclude; the storelah-test-pg container on 5499 is up and migrated (docker ps; do not start other containers); ${LOOP}/env.gates exists and points DATABASE_URL, DATABASE_DIRECT_URL and TEST_DATABASE_URL at localhost:5499/storelah_test; the main checkout is on main and clean (--untracked-files=no); ${DEV}/07-TASKS.md exists; ${LOOP}/stash exists (mkdir -p). Probe the command classes the loop needs (git worktree list, git fetch --dry-run, pnpm -v, npx expo --version in a scratch dir, gh pr list) and report denials.
Create ${PROGRESS} if missing as {"version":1,"run":{},"milestones":{},"tasks":{}}. Set run.hardStopEpoch: keep it if it is still in the future, else the next ${A.hardStop || '07:30'} local time after now (date -j -f). Set run.startedAt. ok=false if any problem other than caffeinate is found.`,
{ label: 'preflight', schema: PREFLIGHT })
if (!pre || !pre.ok) {
  log('Preflight failed, not starting: ' + (pre ? pre.problems.join(' | ') : 'agent died'))
  return
}
if (pre.problems.length) log('Preflight warnings: ' + pre.problems.join(' | '))

phase('Plan')
const plan = await agent(`${RULES}
Read ${DEV}/07-TASKS.md, ${DEV}/06-TESTING.md and ${PROGRESS}. Format of 07-TASKS.md: one "## Mn <title>: \`<branch>\` from <start> → PR-n → \`<base>\`" heading per milestone (M1-M6), each followed by a markdown table with the columns id | lane | tier | title | depends_on | files | acceptance | skill. Return every milestone and every task row, in table order, merging progress state:
- Milestone: id, title (heading text before the colon), branch, base (the branch after the last arrow: the PR base), from (the branch named by <start>: "main" or "Mk head" = Mk's branch), worktree (default ~/wt/<id>), status, pr, cleanStreak, since from progress.json (status "pending" when absent); verify pr numbers with gh pr list --head <branch> --state all.
- Task: id, milestone, lane ("—" → empty), tier, title, files (split the cell on commas outside braces; "—" → []), acceptance (the cell verbatim), skills (the skill column split on commas: V, A, R, D, I, N, SEC; "—" → []).
  depends_on: "—" → []; comma-separated ids; an en-dash range such as "T14–T18" means every task row of that milestone from T14 through T18 in table order (T17b included); drop parenthetical notes and words such as "(+ done Tier B)" or "as done".
  gates: every gate name (G-ROOT, G-SHARED, G-AGENT, G-DRIZZLE, G-ISOLATION, G-MOBILE, G-PREBUILD, G-BUILD) in the acceptance cell replaced by its literal command from the Gates table in 06-TESTING.md, plus every other literal command in that cell (backticked commands, "tsc" → the apps/mobile tsc --noEmit); never an empty list.
  status/commit/retried from progress.json (status "pending" when absent), cross-checked with git log --grep '^Task: <id>$' on its milestone branch (a commit found = done with that sha). PR-opening rows (ids ending in -open) get isOpenTask=true.
- Resume: a task left "running" whose worktree has uncommitted changes: save them as ${LOOP}/stash/<id>-resume.patch, restore the worktree to HEAD, set it pending, note it. Write the reconciled state back to progress.json.`,
{ label: 'read tasks + progress', schema: PLAN })
if (!plan) { log('Plan agent failed, not starting'); return }
milestones = plan.milestones.filter(m => !ONLY || ONLY.includes(m.id))
tasks = plan.tasks.filter(t => !t.isOpenTask)
byId = {}
for (const t of tasks) byId[t.id] = t
// Promote every transitive dependency of a Tier A task to Tier A, so Tier A never waits on Tier B.
let changed = true
while (changed) {
  changed = false
  for (const t of tasks) if (t.tier === 'A') for (const d of t.depends_on) if (byId[d] && byId[d].tier === 'B') { byId[d].tier = 'A'; changed = true; log(`${d} promoted to Tier A (needed by ${t.id})`) }
}
log(`${milestones.length} milestones, ${tasks.length} tasks, ${tasks.filter(t => t.status === 'done').length} already done`)

phase('Tier A')
for (const m of milestones) {
  if (halted) break
  if (m.status === 'clean') continue
  if (!(await prepare(m, 'Tier A'))) { m.status = 'blocked'; continue }
  const mineA = tasks.filter(t => t.milestone === m.id && t.tier === 'A')
  await runReady(mineA, m, 'A')
  for (const t of mineA) if (!halted && t.status === 'parked' && !t.retried) { t.retried = true; t.status = 'pending' } // one retry after the rest
  if (!halted) await runReady(mineA, m, 'A')
  const anyDone = mineA.some(t => t.status === 'done')
  if (!m.pr && anyDone && !mineA.some(t => t.status === 'pending')) await openPR(m, 'Tier A')
  if (m.pr) lanes[m.id] = reviewLane(m)
}

phase('Tier B')
for (const m of milestones) {
  if (halted) break
  const mineB = tasks.filter(t => t.milestone === m.id && t.status === 'pending')
  if (!mineB.length || m.status === 'blocked') continue
  if (lanes[m.id]) await lanes[m.id] // the lane owns the worktree until it finishes
  await runReady(mineB, m, 'B')
  const added = mineB.filter(t => t.status === 'done').length
  if (added && !m.pr) await openPR(m, 'Tier B')
  if (added && m.pr) { m.cleanStreak = 0; m.since = ''; m.status = 'review'; lanes[m.id] = reviewLane(m) } // the lane pushes the batch once
}

phase('Finalize')
for (const id of Object.keys(lanes)) await lanes[id] // review lanes still running
const summary = { milestones: milestones.map(m => ({ id: m.id, pr: m.pr || null, status: m.status })),
  tasks: tasks.map(t => ({ id: t.id, tier: t.tier, status: t.status, commit: t.commit || null })), halted }
const report = await agent(`${RULES}
Finalize the overnight run. 1) For every milestone PR whose base PR has merged: merge the base into the branch once, push, gh pr edit <n> --base main (never merge PRs). 2) Write ${LOOP}/report.md: per milestone and PR (url, base, clean streak, cycles, disputes), per task status and sha, parked/blocked tasks with reasons and stash paths, paused lanes and permission denials, gates skipped, merge and retarget order, and the morning checklist (confirming review reruns where only one clean run happened, Xcode install, eas login, Maestro, open questions). 3) Copy the final state into ${PROGRESS} under run.final. 4) Post the report on the highest open milestone PR with gh pr comment --body-file (grep it for attribution first). Return the report text.
State from the orchestrator: ${JSON.stringify(summary)}`,
{ label: 'final report', schema: DONE, effort: 'low' })
log(`Finished: ${summary.milestones.map(m => `${m.id} ${m.status}${m.pr ? ' #' + m.pr : ''}`).join(', ')}; ${summary.tasks.filter(t => t.status === 'done').length}/${summary.tasks.length} tasks done${halted ? ' (halted by stop window)' : ''}. Report: ${report && report.ok ? LOOP + '/report.md' : 'report agent failed'}`)
}

async function prepare(m, ph) {
  const r = await agent(`${RULES}
Prepare milestone ${m.id}: ensure worktree ${m.worktree} exists with ${m.branch} checked out (git worktree add; never in the main checkout). New branch: create it from the current head of ${m.from}. An existing branch with "Task:" commits is used as is. An existing branch without "Task:" commits (feat/mobile-app-foundation today) is reset to the current head of ${m.from} after tagging its old head as backup/<branch-with-slashes-as-dashes>-<shortsha>. Then pnpm install --frozen-lockfile --ignore-scripts --prefer-offline (background, poll). Set milestones.${m.id}.status="building" in progress.json.`,
  { label: `prepare ${m.id}`, phase: ph, schema: DONE, effort: 'low' })
  if (!r || !r.ok) { log(`${m.id} prepare failed: ${r ? r.note : 'agent died'}`); return false }
  const pending = tasks.filter(t => t.milestone === m.id && t.status === 'pending')
  if (!pending.length) return true
  const b = await agent(`${RULES}
You are the planner for milestone ${m.id}. Read 07-TASKS.md, the plan docs in ${DEV} and the code in ${m.worktree}. For each task below write a brief (<= 250 words): exact files to create or edit, exported signatures, fixtures and tests, skills to load, the gate commands, and pitfalls in the current tree. Flag any task over ~400 lines and say how to split it inside the brief. Do not write code.
Tasks: ${pending.map(t => `${t.id} ${t.title} | ${t.acceptance}`).join('\n')}`,
  { label: `plan ${m.id}`, phase: ph, schema: BRIEFS })
  if (b) for (const x of b.briefs) briefs[x.id] = x.brief
  return true
}

await main()
