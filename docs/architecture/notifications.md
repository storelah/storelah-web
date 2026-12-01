# Notifications: rules a template declares

Status: built, 2026-11-10. Terms are in [`CONTEXT.md`](../../CONTEXT.md); the template spec is
[template-foundation.md](template-foundation.md) section 1, and the stored lines are its section 6's `notices`.

The founder's ask: templates notify a person systematically, on certain agendas such as a threshold passed or a timely
trigger, without overwhelming them. So a template declares **rules as data** in its spec, and one shared evaluator works
them out. A new template gets notifications by adding rules, never by adding a code path.

```mermaid
flowchart LR
  spec["Template spec<br/>notify.rules, layout.home.card"] -->|adoption, upgrade| config["apps.config<br/>(frozen copy)"]
  config --> plan["notifyReads<br/>(the rules' reads)"]
  plan --> pg[("Postgres<br/>blockReads, the money engine's facts")]
  pg --> eval["evaluateApp<br/>packages/shared/src/notify/evaluate.ts"]
  config --> eval
  eval -->|"due now (live)"| home["GET /api/home/now<br/>Home's apps page: list and cards"]
  eval -->|"notice drafts"| calm["planNotices<br/>dedupe, caps, quiet hours"]
  calm -->|"scheduled job, as actor app"| notices[("notices<br/>reminder, threshold")]
  notices --> feed["GET /api/notifications<br/>Notifications"]
  notices -.->|"after commit, not sent yet"| push["push hook<br/>src/lib/notify/push.ts"]
```

## The rule shape

`notify` on `TemplateSpec` (`packages/shared/src/notify/rules.ts`, checked with the spec by `checkTemplateSpec`):

```json
{
  "emoji": "📝",
  "rules": [
    { "id": "overdue", "kind": "due", "from": { "tables": ["work", "personal"], "date": "date", "time": "time", "done": "done" },
      "when": "overdue", "subject": "{item.what}", "detail": ["{item.list}"] },
    { "id": "today", "kind": "due", "from": { "tables": ["work", "personal"], "date": "date", "time": "time", "done": "done" },
      "when": "today", "subject": "{item.what}", "detail": ["{item.list}"], "notice": { "at": "08:00", "text": "{due.today} due today" } },
    { "id": "tomorrow", "kind": "due", "from": { "tables": ["work", "personal"], "date": "date", "time": "time", "done": "done" },
      "when": "tomorrow", "unless": ["today"], "subject": "{item.what}", "detail": ["{item.list}"] }
  ]
}
```

Each rule has an `id`, a `kind`, what it reads, when it holds, and its words. `emoji` stands for the app on its rows
in Home's list.

**Words** are text with holes, as a card's are: `{item.what}` (the subject: a row's values, a select by its label, and
`list`, its table's name), `{now.limit|rm}` (the money engine's figures for today, in ringgit) and `{due.today}` (how
many a rule holds now). Formats are the cards' (`blocks/bind.ts` `formatValue`). `detail` is up to four parts joined by
" · ", an empty one left out. When something is due is worded by the evaluator, the same for every template: "13 Nov"
for an overdue one (in red), its time ("8 pm") or "Today", "Tomorrow, 8 pm" or "Tomorrow"; a threshold says "Today".

**The checks** (`checkNotify`): ids are unique; `unless` names a rule before it; every table, date field (a date),
time field (text), done field (a yes or no) and hole points at something; `now` and `threshold` need the money engine,
and a figure must be one it gives for today (`money.today`, a money or number value); a commitment is never `overdue`.
The same checks cover Home's card.

## The two kinds

| Kind | Holds | Reads | Stores |
| --- | --- | --- | --- |
| `due` | `overdue` (dated before today, still to do), `today`, or `tomorrow`; `unless` waits until the named rules hold nothing, so tomorrow's show only once today is clear | the app's tables (`from.tables`, each row a subject, still to do while `done` isn't yes), or the engine's `commitments`, each on the day it leaves | with `notice`, one line a day from `at` (08:00 on the app's clock) while it holds anything: "4 due today" |
| `threshold` | an engine figure for today (`value`) past `over` (another figure or a number), by more than `byPct` percent when given | `money.today` | with `notice`, one line per `per` period (`day`, or the `payMonth` under way) when it's crossed, never again until the period resets |

A `due` rule that reads tables is one rows read per table over its days (`notifyReads`): dated, still to do, soonest
first by day then time, at most 24 and how many match. A rule's count (`{due.x}`) is the read's count, so a list cut
short still says how many. Home shows a day's threshold while it holds, and a pay month's only on the day it's crossed
(the day its notice was written, or now if it isn't yet).

## Calm by default

`packages/shared/src/notify/calm.ts`, pure:

- **Once.** A notice's dedupe key is (rule, subject, period): `notify:<rule>:all:<period>`, where the period is the day
  or `pm<index>`. The job skips a key the app already holds, and `notices`' unique (`app_id`, `dedupe_key`) is the
  backstop when two runs race.
- **Few.** At most **3 stored notices a day from one app** (`PER_APP_A_DAY`) and **5 a day per account**
  (`PER_ACCOUNT_A_DAY`), counted on the app's clock. What the caps leave out is gone for that day; nothing queues.
- **Quiet.** Nothing is written from **22:00 to 08:00** on the app's clock (`QUIET_HOURS`). Nothing queues either: the
  rules are worked out again on the first run after 08:00, so a notice falls due at quiet hours' end only if it still
  applies then. A to-do ticked at midnight never says it's due, and yesterday's limit passed at 23:30 is dropped.
- **Live, not stored.** Home's list is worked out on each read, so a ticked or deleted subject is gone from it at once
  (the phone also takes the line off as the tick is made, and puts it back if the server refuses).
- **No push yet.** See [Push](#push).

## Where it runs

- **The evaluator**, `packages/shared/src/notify/evaluate.ts`: pure (no React, no `node:*`), so the server, a preview
  and the tests run the same code. `evaluateApp` takes an app's rules, card, the moment (its day and time on the app's
  clock), the reads' rows, the engine's facts and the days its notices were stored, and returns what's due now (each a
  line for Home), the notice drafts, each rule's count and the card. `orderEntries` puts every app's lines in Home's
  order: overdue first, oldest first, then by day and time, timed ones first, apps and rules as given otherwise.
- **The server**, `src/lib/notify/now.ts` `appsNow`: each app's frozen `notify` and `layout.home.card` from
  `apps.config` (runtime never reads the template), the planned reads run by `blockReads` on Postgres, and the money
  engine's facts (`loadMoney`) for an app that runs it. One app's failure leaves its lines out and its card with only
  its name, never figures it didn't read, logged by code.
- **Home's route**, `GET /api/home/now` (`homeNow` in the shared contracts, `src/app/api/home/now/route.ts`):
  `{ day, entries, cards }`, every app's lines in one list and each app's card in Home's order (GET /api/apps'). A
  line about a row names it and its table (`recordId`, `collectionId`), so Home ticks it without asking which.
- **The scheduled job**, `src/lib/notify/tick.ts`, beside the payday job in the same web service, started from
  `src/instrumentation.ts` with its own switch, `NOTIFY_TICK_DISABLED`; 15 s after boot, then every 5 minutes
  (`NOTIFY_TICK_FIRST_MS`, `NOTIFY_TICK_MS`), on unref'd timers. In quiet hours a run reads nothing. Otherwise it finds
  the tenants with an app that has rules (owner connection), works out only the rules that store a notice and those
  their `unless` names (`noticeRules`), and in one transaction per tenant as actor `app`, under the tenant's advisory
  lock (busy: left to the next run), reads today's counts and the drafts' keys, keeps what `planNotices` allows and
  writes them with `onConflictDoNothing`. Notice kinds `reminder` and `threshold` (`NOTICE_KINDS`), payload
  `{ rule, text }`; `noticeText` reads `text`, so Notifications shows the line as the template worded it. A text kind
  needs no migration.

At scale the job works out every rule-bearing app every 5 minutes. Past a few thousand apps it should keep each app's
next due time (the next 08:00, or the next write to a table a threshold reads) and work out only those.

## How a new template adds rules

1. Add `notify` to its spec (and `layout.home.card` for Home's apps page): an `emoji`, and its rules over its own tables
   or the engine's figures. No new code, unless it needs a kind or an engine list that doesn't exist yet.
2. `checkTemplateSpec` refuses a rule that points at nothing, so `templates:seed` won't publish a broken one.
3. Bump the spec's `revision`. `appConfigOf` copies `notify` into `apps.config`, so `pnpm templates:upgrade` brings
   existing apps their rules in place (template-foundation.md section 2, "Upgrading an app").

A new kind or a new engine list is code: its schema in `rules.ts`, its checks in `checkNotify`, its evaluation in
`evaluate.ts`, with tests; and this page.

## The two templates

| Template | Rule | Kind | Stored |
| --- | --- | --- | --- |
| To-do | `overdue`: each to-do still to do from before today | due | no |
| | `today`: each to-do due today, by its time | due | "4 due today", once from 08:00 |
| | `tomorrow`: tomorrow's, only once today's are all done | due, `unless: ["today"]` | no |
| Expenses | `leaving`: each commitment leaving today | due, the engine's `commitments` | no |
| | `over_today`: today's spending past today's limit | threshold, `per: "day"` | once a day |
| | `over_plan`: this pay month's spending before today more than 10% past what the plan allows by now | threshold, `byPct: 10`, `per: "payMonth"` | once a pay month |

A to-do's detail is just its list, "Work" or "Personal": an overdue one says so only in its red date. Home's cards:
To-do's figure is `{due.today}` "due today" with "1 overdue" or "Nothing overdue"; Expenses' is what was spent today
(revision 11, board round 84: `$now.spentToday`, `rmShort`, its sen when there are any, "RM 9.50 spent today") with how
many days to payday, which the poster leaves out.

## Push

Nothing is sent yet. The hook is designed so sending is one change in one place:

- `src/lib/notify/push.ts` `PushHook`, called by the job once for each notice it has just written, **after its
  transaction commits**: only a line that passed the dedupe, the caps and quiet hours reaches it, and never one that was
  rolled back. Today's hook, `noPush`, does nothing; a failing hook is logged and changes nothing.
- Sending would add a table of each signed-in device's Expo push token (registered by the phone after it asks), a hook
  that posts the notice's `text` with the app's name as its title to Expo's push service, and a tap that opens the app.
- A failed send is never retried into a second line: Notifications already holds it.

## Tests

- `packages/shared/test/notify.test.ts`: the rules checked with the spec; each kind; overdue, today, tomorrow only when
  today is clear; the engine's commitments; a threshold once a day, once a pay month and by its margin; dedupe, caps
  and quiet hours; Home's order and cards; the two templates' own rules (`TODO_NOTIFY`, `EXPENSES_NOTIFY`).
- `agent/tests/notify.test.ts` (Postgres): Home's body from an adopted To-do, matching its contract, live after a tick
  and a delete, tomorrow's once today's are done, another tenant's empty; a money app's commitment and threshold; the
  job's run finding the tenant and writing the 08:00 line and the threshold once, nothing before 08:00 or in quiet
  hours, nothing past an app's cap of the day, and the feed's line.
