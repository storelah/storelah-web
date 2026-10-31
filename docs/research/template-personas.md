# Featured templates: one persona each (Gym, Spending, To-do)

This research informed the 2026-10-31 featured-templates redesign: the three featured templates became Gym, Expenses (called Spending below) and To-do, each built around one persona, and the template page now tells that persona's story with a few "Say it like this" phrases in place of "What you'll store" and "What you'll see" (`src/lib/templates/defaults.ts`, `src/components/templates/TemplateAbout.tsx`). Line numbers in section 5 point at `defaults.ts` before that change.

Research for reworking Storelah's three featured templates. Written 31 Oct 2026.

How to read the evidence: app feature pages and help centres are reliable for what those apps do. Reddit evidence came mostly through mirror sites and search summaries, so treat it as anecdote. Some widely repeated statistics (IHRSA's "50% quit in 6 months", iDoneThis's "41% never done") are vendor or secondary numbers; I note where that is the case. I also read (did not change) the current template code, `src/lib/templates/defaults.ts`, so the proposals map onto the card kinds that exist today (`total`, `daily_bars`, `group_share`, `entries`, `open_items`, `item_board`, `week_bars`, `week_days`, `heatmap`, `top_values`, plus `chart`).

---

## 1. Gym (persona: Joe, as given)

### 1.1 What the research says

**What lifters actually use in loggers.**
- The feature people use most is *what I did last time*. Hevy shows a "Previous" column with your last numbers for each exercise during a live workout ([Hevy help](https://help.hevyapp.com/hc/en-us/articles/36011896355479)). Reddit praise for Strong comes down to this: it "stores history so you know what you did the last workout" ([GummySearch Reddit roundup](https://gummysearch.com/tools/best-products/workout-apps/)).
- Hevy's stats are built around **sets per muscle group** (by week, and as a body map) and a monthly report that covers workouts, records, workout days on a calendar, muscle split and top exercises ([sets per muscle](https://www.hevyapp.com/features/sets-per-muscle-group-per-week/), [muscle chart](https://www.hevyapp.com/features/muscle-group-workout-chart/), [monthly report](https://www.hevyapp.com/features/monthly-report/)).
- Hevy's streak counts **weeks** with at least one workout, not days, and the calendar shows "rest days since last workout" ([weekly streak](https://help.hevyapp.com/hc/en-us/articles/34467766576279), [calendar and streak](https://help.hevyapp.com/hc/en-us/articles/35380117933207)).
- Strong's main chart is estimated 1RM per exercise (Brzycki formula). Reviewers warn the estimate "will break down significantly" above about 12 reps ([SensAI review of Strong](https://www.sensai.fit/blog/strong-app-review-2026)). Strong also has a workouts-per-week widget ([App Store](https://apps.apple.com/my/app/id464254577)).
- Fitbod colours each muscle group by "recovery" and uses that to pick what to train next ([Fitbod help](https://help.fitbod.me/hc/en-us/articles/360006269014-Muscle-Recovery)). For Joe this answers "what should I train today?", which is the question his messed-up routine raises.
- JEFIT shows what goes wrong: complaints are about ads, a "dated and busy interface" and choice overload ([Garage Gym Reviews](https://www.garagegymreviews.com/equipment/jefit), [Play Store](https://play.google.com/store/apps/details?id=je.fit)).

**How progress is judged, and what normal gym-goers understand.**
- Coaches treat estimated 1RM as a trend line on the main lifts and volume load (weight x sets x reps) as a second measure. Both have caveats: e1RM is unreliable above 10 to 12 reps, and volume rewards light weight for many reps ([Wikipedia: one-repetition maximum](https://en.wikipedia.org/wiki/One-repetition_maximum), [Strive guide](https://strive-workout.com/2026/06/27/how-to-track-progressive-overload/)).
- Most lifters already think in "weight for reps" ("60 for 8") and progress by double progression: add reps up to the top of a range, then add weight ([FitBudd](https://www.fitbudd.com/academy/double-progression-definition-and-examples)). The heaviest set of the day, with its reps, is a number Joe already knows. A tonnage figure in the thousands of kg, or a calculated "max" he never lifted, needs explaining. That is my inference; I found no survey of what casual lifters understand.

**Volume per muscle group.** Weekly sets per muscle is the standard unit in research. Schoenfeld, Ogborn and Krieger's meta-analysis found more weekly sets gave more growth, in bands of under 5, 5 to 9, and 10+ sets a week ([paper](https://researchgate.net/profile/Brad-Schoenfeld/publication/305455324_Dose-response_relationship_between_weekly_resistance_training_volume_and_increases_in_muscle_mass_A_systematic_review_and_meta-analysis/links/59dc0269458515e9ab4527d6/Dose-response-relationship-between-weekly-resistance-training-volume-and-increases-in-muscle-mass-A-systematic-review-and-meta-analysis.pdf), [Stronger by Science commentary](https://www.strongerbyscience.com/?p=56687)). This is why "sets per group" is a better measure than "times per group".

**Why Joe's skipped days matter more than he thinks.** In a split like Joe's each muscle group gets one day a week, so skipping a day loses that group's whole week. People call it the "missed day penalty" ([4-day bro split guide](https://setgraph.app/ai-blog/4-day-bro-split), [blog](https://www.gxmmat.us/blogs/daily-news/why-a-one-body-part-a-day-workout-punishes-busy-home-lifters)). Reddit's usual fix is to push the rotation back one day rather than skip the day ([r/Fitness thread](https://lr.in.psf.lt/r/Fitness/comments/5i2te7/training_tuesday/db5nsov/?context=3)). Repeating his favourite day (usually chest) while legs slips is the common way people get this wrong. A chart of sets by group shows it straight away.

**Is the membership worth it.**
- DellaVigna and Malmendier: members paying over $70 a month went 4.3 times a month on average, which is more than $17 a visit, when a 10-visit pass cost $10 a visit. People sign up expecting to go more than they do ([paper](https://eml.berkeley.edu/~ulrike/Papers/gym.pdf), [AER record](https://econpapers.repec.org/RePEc:aea:aecrev:v:96:y:2006:i:3:p:694-719)).
- Cost per visit is simply fee divided by visits. The break-even point is fee divided by the walk-in price ([calculator](https://www.calculate.co.nz/gym-membership-break-even-calculator.php), [Gulf News example](https://gulfnews.com/uae/how-much-is-your-uae-gym-really-costing-you-if-you-skip-workouts-1.500668095)).
- Malaysian prices: chain memberships run about RM120 to RM390 a month ([Malaysia4u gym guide](https://malaysia4u.com/gym-guide)). A Celebrity Fitness / Fitness First 12-month plan is about RM280 a month ([CFA Society MY](https://www.cfasociety.org/malaysia/blogs/nurul-afiqah-najihah-marzuki/2026/02/10/member-benefits-offerings-exclusive-gym-membership)). Walk-in rates start around RM9 and are often RM20 to RM30 ([NST 2026](https://www.nst.com.my/amp/news/nation/2026/07/1480651/gym-group-wants-lower-licensing-selangor-watch), [TheSmartLocal KL](https://thesmartlocal.my/gyms-fitness-centres-kl/)). Joe's RM200 at 4 days a week (about 17 visits) is about RM12 a visit. At 8 visits it is RM25, more than walking in at many gyms. That one number changes behaviour.
- Drop-off: about half of new members are said to stop going within 6 months. This is an IHRSA figure that is only cited second-hand ([wod.guru compilation](https://wod.guru/blog/en/gym-membership-statistics/)).

**Weeks, not days.** In Lally et al., missing one day "did not materially affect" habit formation, but repeated misses did ([UCL summary](https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit)). That supports Hevy's weekly streak and a weekly target ("3 of 4") over a daily streak that a planned rest day breaks.

**Why people stop logging.** Fitness tracker users quit from boredom (19%) and because they "realised it wasn't useful" (15%) ([Gartner via the5krunner](https://the5krunner.com/2022/10/13/sport-tracker-watches-reasons-abandonment/)). Most people won't type data in every day ([same](https://the5krunner.com/2022/10/13/sport-tracker-watches-reasons-abandonment/)). Voice logging addresses the typing. The cards have to address "not useful".

**How lifters write it.** "3x8" means 3 sets of 8. "3x8@60" adds the weight. Some lifters write each set as "weight x reps" when the weight changes ([ClimbStrong notation](https://www.climbstrong.com/resource-posts/understanding-training-notation), [Starting Strength forum](https://startingstrength.com/resources/forum/general-q-and-a/36346-logging-notation-method-logging-notation-methods-5-print.html)). Gym slang: "a plate" means 60 kg on a bench bar (20 kg bar plus 20 kg each side), "two plates" means 100 kg, and "22s" means 22 kg dumbbells.

### 1.2 Joe's five wants: kept, challenged, missing

| Want | Verdict | Why |
|---|---|---|
| 1. Which muscle groups he trains most | **Keep**, count it in sets | Sets are the standard unit and show the imbalance his skips cause. "Times trained" hides a 20-set chest day vs a 6-set leg day. |
| 2. Days a week | **Keep** as "this week: 3 of 4" | The weekly target is how his split works. Count weeks, not a daily streak. |
| 3. Month heatmap | **Keep**, page only | It shows gaps and repeated days that a single number hides. It overlaps with want 2, so it gets no headline number of its own. |
| 4. Is RM200 worth it | **Keep**, as cost per visit | No strength app does this. It's the money version of attendance, and it is the one place the month's visit count appears. |
| 5. How heavy on one exercise over time | **Keep**, as the heaviest set per session | Joe already understands it. e1RM and volume need explaining and mislead at high reps. |

**Missing, and it would change what he does:**
- **"What did I lift last time?"** This is the most-used feature in every logger. It doesn't need a card: the Data view, newest first, already answers it, and so does asking "what did I bench last time?" The heaviest-set chart also shows the last point.
- **"Which group is behind / what's next?"** His routine breaks because he loses track. Add "last trained N days ago" to each bar of the muscle-group card rather than adding a sixth card (one fact, shown once).

**Redundant:** three of the five wants are attendance (week count, heatmap, cost per visit). They can all stay because each answers a different question (this week / the month's pattern / money), but each number may appear only once. Visits this month appears only on the cost card. The week count appears only on the week card. The heatmap is drawn with no total.

### 1.3 Proposal

**Name: Gym.** It's the plainest word, it's what Joe says ("going to the gym"), and the membership card only makes sense for a gym. "Exercise" is broader (runs, yoga) but vaguer. Someone who only runs would make a different app.

**Cards (ranked). Home = 1 and 2.**
1. **This week: "3 of 4 days"**, with Mon to Sun dots and the weekly streak. It turns Thursday's "2 of 4" into going today. (`week_days`, pointed at the exercise table, goal stated by Joe.) **Home.**
2. **Heaviest set: Bench press**, a line of the heaviest weight per session over 3 months, with the latest point labelled "55 kg x 8". Tap to pick another exercise. It tells him whether his training is working, and the last point is his number to beat. (New: a `chart` line of max weight by day, filtered to one exercise.) **Home.**
3. **Muscle groups this month**, sets per group (Chest 38, Back 30, Shoulders 22, Arms 20, Legs 9, Abs 6) with "last: 11 days ago" on each bar. Skipped legs show up as a short bar. (`group_share`, sum of sets. The "last trained" label is new.)
4. **Gym cost: "RM12.50 a visit"**, with "16 visits in October" under it. It makes a skipped visit cost money. (New kind: the stated fee divided by days with entries this month.)
5. **October heatmap**, days trained, shaded by sets that day, with no headline number. It shows the pattern: gaps, double days, weekends. (`heatmap`, sum of sets, not minutes.)

**Cut, and why:**
- The separate **Workouts** table, so each set isn't logged twice. A session is just a day with exercise rows. (Risk in today's code: "This week" counts the Workouts table and the heatmap sums `duration`. If Joe only says sets, both stay empty unless the agent also writes a workout row. Worth checking.)
- **Duration, Where, Workout name**: Joe doesn't say them. The muscle group already says "chest day".
- **Goals** table: not asked for, and it adds a table to manage.
- **Personal bests** list: the peak of the heaviest-set chart is the personal best, so the list says it twice.
- **Volume / tonnage, e1RM, rest timer, body weight, Recent workouts card**: these need explaining, mislead, or repeat the Data view.

**Fields.** One table, **Exercises**, one row per exercise per day:
- `date` (auto)
- `exercise`: a normalised name, "Bench press"
- `muscle_group`: select. Chest, Back, Legs, Shoulders, Arms, Abs, Cardio. Primary muscle only, chosen by the model.
- `sets`: number
- `reps`: number; the reps of the heaviest set if they vary
- `weight`: kg, the heaviest set. This is what the charts read.
- `weights`: text, the per-set weights as said, "45, 50, 55, 55, 55"
- `minutes`: cardio only
- `note`: optional

**Stated once** (in Settings, by voice):
- "My gym is RM200 a month." Re-saying it changes it. "Paid gym RM2,000 for the year" sets RM167 a month.
- "I go 4 days a week." This is the goal on card 1.
- Today both of these are constants in template code (goal 4). They should be the person's own values.

**Story (template page):**
> Joe trains four days a week: chest, back, legs, shoulders. Between sets he just says what he did, "bench, 3 sets of 8 at 60". The app counts the days he made it this week, shows which muscle groups got the most sets this month so a skipped leg day stands out, and lays the month out as a calendar. It tells him what each visit really cost out of his RM200, and he can pick any lift and watch his heaviest set climb.

**Example phrases** (short, as said):
1. "Bench, 5 sets of 8, 45, 50, then 55." Weight changes per set. If fewer weights are said than sets, the last one carries on.
2. "Squat 3x8 at 80." Shorthand.
3. "Pull-ups, 3 sets, 10, 8, 6." Reps change, no weight.
4. "Chest day: bench 4x8 at 60, incline dumbbell 3x10 with the 22s, cable fly 3x12 at 15, pushdowns 3x12 at 25." A whole session in one breath.
5. "Bench a plate for 8." Slang: 60 kg.
6. "Treadmill 20 minutes." Or "ran 5k in 28 minutes". Cardio counts as a day, with no muscle sets.
7. "Paid gym RM200." Or once: "my gym is RM200 a month".
8. "Back day, same as last time." Copies the last back session's rows. This one is a stretch, but lifters really say it.

Joe's own example, "5 sets of bench, 8 reps. 45kg then 50kg then 120kg", is a useful test. It gives three weights for five sets, and 120 after 50 is a 140% jump, probably a mishearing ("52.5"? "55"?). The field hint can tell the model the lifter convention (the last weight repeats). An implausible jump should be **held for a confirm** rather than fixed by a code rule.

---

## 2. Spending (persona: Aina)

### 2.1 Evidence behind the persona

- **Why people quit expense trackers: friction.** "The workflow eventually starts feeling like effort... too many forms, too many manual steps" ([Product Hunt thread](https://www.producthunt.com/p/vitmora/why-do-most-people-stop-using-expense-tracking-apps-after-a-few-weeks)). In a Reddit thread on quitting, people said tracking was "an incredible drudge", apps "require too much babysitting", categories "don't match how we shop", and "I was using someone else's system" ([r/personalfinance via mirror](https://reddit.sentinel-team.org/posts/1pp2tk7/snapshots/2025-12-20T11%3A10%3A57.037049Z)). Cash and small spends are the first to go missing ([Wallet Hacks, two years of tracking](https://wallethacks.com/i-tracked-my-expenses-for-two-years-heres-what-i-learned-plus-expert-advice/)). A popular tip: a habit that's 80% accurate beats a perfect one that lasted two weeks ([Freenance](https://freenance.io/budgeting/how-to-track-expenses-beginner-guide-2026/)).
- **YNAB is overkill for most people.** The common complaints are a steep learning curve ("budget" and "spent" mean something unexpected), needing to catch up after a lapse, and the price ([dev.to](https://dev.to/shahmeer/why-people-are-quietly-quitting-ynab-and-what-they-are-switching-to-1k9g), [PocketClear](https://pocketclear.app/blog/ynab-complaints-problems.html)). Per-category envelopes are the part that breaks for casual users.
- **Money Lover / Spendee / Wallet:** the complaints are sync failures, lost data after updates, and export locked behind premium ([AlternativeTo](https://alternativeto.net/software/money-lover/about), [JustUseApp reviews](https://justuseapp.com/en/app/486312413/money-lover-expense-manager/reviews), [Capterra: Spendee](https://www.capterra.com/p/238829/Spendee/reviews/)). What Reddit praises in simple apps is speed: "less than 10 seconds to log" ([GummySearch](https://gummysearch.com/tools/best-products/expense-tracking-app/)).
- **Malaysia has no bank sync to fall back on.** YNAB and Goodbudget don't sync Malaysian banks, Spendee's coverage is thin, and Wallet's is unverified ([Calculator Malaysia](https://calculatormalaysia.com/best-budgeting-app-malaysia/)). Open finance via PayNet starts around January 2027 at the earliest ([Brankas report](https://resources.brankas.com/open-finance-malaysia-report-2026-national-mandate)). So manual entry is the norm, and voice entry is a real step up.
- **How Malaysians pay.** Touch 'n Go is used by about 78 to 81% of e-wallet users. Food and drink is the fastest-growing e-wallet use, at 75% ([Ipsos via Malay Mail](https://malaymail.com/news/malaysia/2025/12/02/three-in-five-malaysians-now-use-digital-payments-ipsos-study-finds/200476)). Cashless payment makes people spend a bit more ([Prelec and Simester; Schomburgk et al. meta-analysis](https://www.wikipedia.org/wiki/Pain_of_paying)). Reloading an e-wallet is a transfer, not a spend: logging it double-counts. Only the 1% card-reload fee is a real cost ([RinggitPlus](https://ringgitplus.com/en/blog/e-wallet/tng-ewallet-to-categorise-all-credit-card-reloads-as-transferable-balance-1-fee-automatically-applied.html)). One Malaysian app even has "TNG reload" as a category ([RinggitWise](https://mwm.ai/apps/ringgitwise/6760920954)), which is exactly that mistake.
- **Money and month-end.** 47% of middle-income Malaysians live paycheck to paycheck ([RinggitPlus RMFLS 2025](https://ringgitplus.com/en/ringgitplus-malaysian-financial-literacy-survey-2025/)). Young KL workers end the month with "less than RM100 left" ([Newswav](https://newswav.com/article/exhausting-cycle-of-month-to-month-survival-A2602_QSy3sT)). Fresh graduates earn about RM3,000 to RM3,400 in KL ([EasyUni](https://www.easyuni.my/advice/fresh-graduate-salary-malaysia-3411/)). EPF's Belanjawanku guide gives a Klang Valley single on public transport about RM1,930 a month, RM610 of it food ([Yahoo](https://malaysia.news.yahoo.com/spending-guide-klang-valley-singles-230000430.html)). One writer who tracked against it went over on food (cafes, mamak, delivery) and on transport (Grab) ([WeirdKaya](https://weirdkaya.com/what-insights-did-epfs-belanjawanku-app-provide-into-my-spending-habits-here-are-my-thoughts-about-it)). The categories people underestimate are the small, frequent ones.
- **Split bills are normal.** DuitNow's request feature is pitched for splitting with friends ([Wise](https://wise.com/my/blog/what-is-duitnow)). Grab added "Split the bill" for group orders ([SAYS](https://says.com/my/tech/grab-new-feature-charges-each-person-on-group-orders)), and local wallets were built around it ([Vulcan Post: Bayar](https://vulcanpost.com/630838/bayar-malaysia-mobile-wallet-app-split-bill)).
- **Does tracking help?** Sticking with tracking goes with less discretionary spending and hitting budgets (Zhang 2023, real app data, [UW-Madison thesis](https://asset.library.wisc.edu/1711.dl/63XZYPDLKMY638S/R/file-908a3.pdf); I read it only through summaries). A caution: showing people spare room in their budget increased spending over time in one study ([Huang and Pocheptsova Ghosh poster](https://dlab.sauder.ubc.ca/sjdm/presentations/2018-Poster-Huang-Liang-Budget-Feedback-Spending~.pdf); the server refused my fetch, so this is from a summary).

### 2.2 Persona: Aina

**Aina, 26, marketing executive at an agency in Bangsar South, Kuala Lumpur.** She takes home about RM3,300 after EPF, and the salary lands on the 25th. She rents a room in Cheras for RM700, pays PTPTN RM200 and a RM58 phone plan, and sends her parents RM300 a month.

**Her week.** Weekdays: LRT to work, roti canai and teh tarik at the mamak (RM6), and lunch with colleagues (RM12 to RM18). One person pays by DuitNow and the rest "transfer later". She takes a Grab home when it rains or she works late (RM15 to RM25), and orders GrabFood two or three nights a week (RM25 to RM35 with fees). Weekends: a cafe brunch, a movie, a Shopee cart at payday sales. Almost everything goes on TNG QR, some on card, and a little cash at the pasar malam.

**What goes wrong.** Around the 18th her balance looks thin and she can't say where it went. She tried Money Lover and the bank app's spending tab. She quit after about two weeks because:
- typing every RM6 breakfast felt like admin;
- cash spends never got logged;
- TNG reloads made her totals wrong;
- she couldn't decide whether GrabFood was "Food" or "Transport".

She also pays for the table and forgets to collect, so RM80 to RM150 a month just evaporates.

**What she wants answered:**
1. How much have I spent this month, and how much is left before the 25th?
2. Where is it going: food, transport, shopping, bills?
3. Which small things keep adding up? (GrabFood, Grab rides, coffee)
4. Who still owes me money?
5. *(Optional)* Which days blew up? (payday weekend, a Shopee sale)

### 2.3 Proposal

**Name: Spending.** It's the plain consumer word and it says what you'll log. "Finance" sounds like loans and investing. "Expenses" sounds like an office claim form, though it would be fine as a second choice. "Money" covers money in and out, but it's vague on a tile.

**Cards (ranked). Home = 1 and 2.**
1. **Spent this month: "RM1,840 of RM2,500"**, with "RM660 left · 9 days" under it. This is the number that changes the last week of the month. (`total` with `limit` and the `left` and `days_left` captions, which already exist. The limit should come from what Aina said, not the RM3,000 constant.) **Home.**
2. **Where it goes**: categories this month (Food RM820, Transport RM310, Shopping RM260...). It shows which habit to change. (`group_share`.) **Home.**
3. **Adds up**: the things she buys most often this month, with count and total ("GrabFood 9x RM268 · Grab rides 11x RM190 · Coffee 14x RM126"). Small repeat spends are what people underestimate, and you can only act on them once you've seen them added up. (New: `top_values` grouped by item with sum and count; today it only does max.)
4. **Owed to you**: "RM86 · Mei RM18, Hafiz RM40, Wei RM28". The money she forgets to collect. Each line drops off when she says she's been paid back. The card hides when the list is empty. (An `entries`-style list filtered to open amounts.)
5. *(Optional)* **Last 7 days**: daily bars, to show the spikes. It's the only "when" view. Leave it off if five cards feel busy.

**Cut, and why:**
- **Budgets table** (a limit per category). This is YNAB-style complexity, and in today's code no card reads it (the limit is a constant). One monthly number is enough.
- **Payment method** (cash / card / e-wallet): it doesn't change what she does. It only matters for checking balances, and that is the bank's job.
- **Merchant**: fold it into "what" ("Starbucks latte").
- **Location**: never shown.
- **Reimbursable** yes/no: replaced by an owed amount.
- **Income categories** (5 choices for 1 or 2 entries a month): cut.
- **Recent transactions card**: the Data view already shows it.
- **Per-day limit status**: it over-explains.

**Fields.**
- **Spending** (one row per purchase):
  - `date` (auto)
  - `what`: text
  - `amount`: RM, **her own share**
  - `category`: select. Food, Transport, Bills, Shopping, Fun, Health, Family, Other.
  - `owed`: RM, empty unless others owe her
  - `owed_by`: text, names
  - `paid_back`: yes/no
  - `note`: optional
- **Money in** (one row per payment in): `date`, `what`, `amount`. It's used as the ceiling on card 1 when no budget has been set.
- **Stated once** (Settings):
  - "My budget is RM2,500 a month."
  - Optional: "I get paid on the 25th." This makes "this month" run from the 25th to the 24th, and the caption says "9 days to payday".

**Story (template page):**
> Aina gets paid on the 25th, and by the 18th she's wondering where it all went. Now she says each spend as she pays, "teh tarik 2.80", "Grab home 18", and the app files it. Her month shows what's gone and what's left, where it went, and which small things keep adding up. When she pays for the whole table, it remembers who owes her.

**Example phrases:**
1. "Nasi lemak RM8.50." Or "mamak 7.80". Amount first or last, "RM" or "ringgit" or nothing.
2. "Grab to office 14." Or "GrabFood McD 32". "Grab" alone is ambiguous: "to/from" means a ride, "Food" means food.
3. "Paid TNB 96." Or "Unifi 129", "PTPTN 200". Bills.
4. "Dinner 120, split 4, I paid." Stores her RM30 and RM90 owed. "Lunch 54 with Mei and Hafiz, I paid" adds names.
5. "Mei paid me back 18." Marks it paid.
6. "Gaji masuk 3,300." Or "salary in", "freelance 500", "duit raya 200". Money in.
7. "Shopee 89, shoes."
8. "Teh tarik 2.80, roti canai 1.80, parking 3." Several in one go.

Shorthand to handle:
- **Amounts:** "12 ringgit", "12 bucks", "5.50" with no currency, "seringgit" (RM1), "2k" (RM2,000).
- **Malay words:** "tapau" (takeaway), "belanja" (I treated them, so nothing is owed), "gaji" (salary).
- **"Reload TNG 100"**: this should not count as spending. The model can say so instead of storing it.

---

## 3. To-do (persona: Priya)

### 3.1 Evidence behind the persona

- **The overdue spiral.** The red overdue label makes the app itself feel bad, so you stop opening it and the items get more overdue ([Indie Hackers](https://www.indiehackers.com/post/i-stopped-opening-todo-apps-because-of-the-guilt-so-i-built-one-with-no-overdue-label-at-all-gEmxidjhiObz4OgDfPs4), [Indie Hackers 2](https://www.indiehackers.com/post/i-think-productivity-apps-accidentally-optimize-for-guilt-retention-a6049f01c8)). In Todoist overdue tasks pile up until you move them by hand. In Things, unfinished Today tasks just roll over ([Morgen comparison](https://www.morgen.so/blog-posts/todoist-vs-things-3)).
- **To-do bankruptcy is common enough that apps build it in.** In Todoist's case study, Rick's projects got "so overgrown... he stopped opening them" and he kept postponing the same tasks. He archived everything and started again ([Todoist](https://todoist.com/inspiration/todo-list-bankruptcy)). Any.do has a "declare bankruptcy" button ([Any.do](https://www.any.do/blog/?p=4439)).
- **Lists grow faster than they shrink.** In iDoneThis's (vendor) data, 41% of to-dos were never done, and 85% of what people did finish was never on the list ([iDoneThis](https://blog.idonethis.com/?p=1475), [Entrepreneur](https://www.entrepreneur.com/article/235440)). On r/productivity, people say adding is far easier than finishing, and that what helped was a short visible list of about three items ([mirror snapshot](https://reddit.sentinel-team.org/posts/1sm9l6b/snapshots/2026-04-15T17%3A51%3A23.47888Z)).
- **Capture still helps.** Writing a specific plan for an unfinished goal removed the intrusive thoughts about it, though it did not reduce anxiety ([Masicampo and Baumeister 2011](https://pubmed.ncbi.nlm.nih.gov/21688924/)). Capture is worth making effortless. The plan part ("when?") is what removes the nagging.
- **Feature bloat:** TickTick users hide the habit tracker, Pomodoro timer and matrix to cope ([Android Authority](https://www.androidauthority.com/keep-coming-back-to-ticktick-3719344/), [Capterra](https://www.capterra.com/p/170641/TickTick/reviews)). Google Tasks is loved for being "just like making a list with pen and paper" and criticised for little else ([Expert Reviews](https://www.expertreviews.co.uk/technology/software-services/google-tasks-review)).
- **Tasks that keep getting pushed:** Remember The Milk counts postponements, Amazing Marvin has a "procrastination count", and Taskitos sends a task to "Needs review" after 5 reschedules ([RTM](https://www.rememberthemilk.com/help/answer/basics-tasks-basics-postponetask), [Marvin](https://help.amazingmarvin.com/strategies/procrastination/procrastination-count), [Taskitos](https://www.taskitos.com/learn/power-features/auto-rescheduling)).
- **Done counts:** Todoist's Productivity view shows tasks done per day and week, with default goals of 5 a day and 25 a week, plus streaks and Karma points ([Todoist help](https://www.todoist.com/help/todoist/features/use-the-productivity-view-in-todoist-6S63uAa9), [Karma](https://todoist.com/help/articles/introduction-to-karma-OgWkWy)). Seeing what you finished works. Points and streaks are extra weight.
- **Repeats come in two kinds:** a fixed date ("every 25th") or a set time after you finish it ("every 3 months after done"). Picking the wrong one is the usual bug ([Todoist recurring](https://todoist.com/help/articles/introduction-to-recurring-due-dates-YUYVJJAV)). People type "tmrw", "next week", "in 3 days" ([Carly guide](https://www.usecarly.com/blog/how-to-use-natural-language-in-todoist/)).
- **Life admin** is the "homework of life": bills, appointments, renewals ([Elizabeth Emens, NPR](https://www.npr.org/763605807)). A commissioned UK survey put it at about 8 hours 48 minutes a week ([Brightpearl via inkl](https://www.inkl.com/news/how-much-time-do-uk-adults-spend-doing-life-admin)).

### 3.2 Persona: Priya

**Priya, 31, HR executive at a logistics firm in Petaling Jaya.** She lives with her husband in a Puchong apartment. Her work tasks live in Outlook and Teams. Her *life* admin has no home.

**Her week.** Things come to her on the LRT, in meetings and in the shower:
- pay TNB and Unifi;
- renew road tax and car insurance before the month ends;
- book the dentist;
- return a Shopee parcel;
- buy a farewell gift for a colleague;
- send the car for its 10,000 km service;
- do e-Filing by end of April;
- collect her mum's prescription on Saturday;
- call the aircon guy.

She sends them to herself on WhatsApp or drops them in Google Keep, and they sink.

**What goes wrong.** She has tried Todoist and TickTick. The first week went well. Then the list passed 40 items, 15 of them red, and she stopped opening the app. Twice she deleted everything and started over. Tasks with no date sink. Tasks with hopeful dates go red and get pushed again and again. Repeating things (the water filter every 3 months, the monthly bills) are remembered only when they're late.

**What she wants answered:**
1. What do I have to do today?
2. What's coming up this week (bills, appointments, deadlines)?
3. What have I been putting off the longest?
4. Am I actually getting things done this week?
5. *(Covered by 1 and 2, no card of its own)* When is each repeating thing next due?

### 3.3 Proposal

**Name: To-do.** It's the word people say ("my to-do list"), and it's short on a tile. "To-do list" is fine too. "Tasks" sounds like work, and "Reminders" is Apple's word, which suggests alarms.

**Cards (ranked). Home = 1 and 4.**
1. **Today**: the few things due today. Anything overdue rolls in quietly with a grey "from Tue" tag, not a red count. A short list gets started; a red pile gets avoided. (`open_items`, with the overdue status shown as a gentle tag.) **Home.**
2. **Tasks**: the full list grouped Today / This week / Later / No date. Repeating tasks appear when they're due. This is where "coming up" lives. (`item_board`, as today, on the page.)
3. **Putting off**: the 3 open tasks that are oldest or have been moved most, e.g. "Renew road tax · added 23 days ago · moved 3 times". Each offers three actions: do today, pick a day, drop it. The stuck items cause the guilt; naming them forces a decision. This is the only place stuck items are surfaced. (New: open tasks sorted by age or moves.)
4. **Done this week**: bars per day, "12 done". Unplanned things she says she did count too. Proof of progress beats an overdue count, and most of what people get done was never on the list. (`week_bars`, as today.) **Home.** Optional caption: "12 done · 9 added".

Four cards. A fifth would repeat something.

**Cut, and why:**
- **Lists** table: one list is enough for life admin, and a second table is one more thing to manage. If needed later, add a `list` choice field.
- **Priority, labels, subtasks, time estimates**: people mark everything top priority. That's TickTick-style bloat.
- **Karma, points, daily goals, streaks**: gamification. "Done this week" is enough.
- **Red overdue badge and counter**: it drives avoidance. Overdue items carry into Today instead.

**Fields.** One table, **Tasks**:
- `task`: text
- `due`: date or date and time, optional. Empty means "Later".
- `done`: yes/no
- `done_at`: auto
- `repeats`: text, "every month on the 25th" / "every 3 months after done"
- `added`: auto, the created date
- `moved`: number, auto-incremented when the due date is pushed. Nice to have. Without it, "Putting off" sorts by `added`.
- `note`: optional

Nothing has to be stated once.

**Story (template page):**
> Priya keeps her life admin in her head until it falls out: the road tax, the dentist, the parcel to return. Now she says it the moment she thinks of it, and the app files it under the day she gave, or under Later if she didn't. Each morning she sees just today's short list and what she finished this week. The few things she keeps pushing back are named in one place, so she can do them, give them a day, or let them go.

**Example phrases:**
1. "Dentist tmr 10am." Due time.
2. "Pay TNB by Fri." Due day.
3. "Done, paid TNB." Or just "paid the TNB bill". This marks it done. If it wasn't on the list, it's logged as a done task.
4. "Pay rent every 25th." Or "change the water filter every 3 months". Repeating.
5. "Buy cat food, return the Shopee parcel, email the landlord, book car service." A quick dump of several. Each becomes its own task.
6. "Push the dentist to next week." Moves it and counts the move.
7. "Esok ambil ubat mak." Malay ("tomorrow, collect mum's medicine"). Mixed-language input is normal here.
8. "Someday fix the wardrobe door." No date, so it goes to Later.

Shorthand to handle: "tmr", "tmrw", "esok", "tonight", "by Fri", "next Mon", "end of month", "this weekend", "after lunch", "lepas kerja" (after work), "lepas gaji" (after payday), "before raya", "every 25th", "every other week".

---

## 4. Tensions between insight and simplicity, and how to resolve them

1. **Per-set detail vs one row per exercise (Gym).** One row per set gives exact data but floods the Data view (20+ rows a session). Use **one row per exercise**: a `weight` number (heaviest) for charts, and a `weights` text holding what was said. The two overlap a little, on purpose. The number is what the charts read, and the text is the record.
2. **Accuracy vs understandable (Gym).** e1RM is more correct when reps vary, but needs explaining. Show the **heaviest set with its reps** ("55 kg x 8"). Joe keeps reps around 8, so heaviest weight tracks strength well. e1RM can be an option later, not the default.
3. **Three attendance cards (Gym).** Each answers a different question (now / pattern / money). Keep all three, but **each number once**: the week count on card 1, the month's visits only on the cost card, and no total on the heatmap.
4. **Muscle-group detail.** Bench works chest and triceps. Count the **primary group only** and accept a little blur. Six groups match how people talk. The choices are editable.
5. **Messy voice input (Gym, Spending).** "45 then 50 then 120" for 5 sets, or "Grab 20" (ride or food?). Put conventions in the **field hints** for the model: the last weight carries on, "Grab to/from" is a ride. When something doesn't fit, **hold and ask** rather than adding code rules that rewrite numbers.
6. **"Left to spend" can license spending (Spending).** Show spent of budget and days left. Don't show a per-day allowance or celebrate slack. Evidence is thin either way, so keep it to one plain caption.
7. **What counts as spent on a split bill.** Store **her share** as the amount and the rest as owed. The month total stays true, and "Owed to you" is its own fact.
8. **Calendar month vs pay cycle.** Malaysians think "until gaji". Default to the calendar month. If she states a payday once, the month runs payday to payday. That's one setting, no extra card.
9. **Overdue honesty vs guilt (To-do).** Hiding overdue tasks loses them; a red count drives people away. Overdue tasks **roll into Today** with a grey tag, and only the worst three show in **Putting off**, each with a way out (do, date, drop).
10. **Capture everything vs a short list (To-do).** Capture must be effortless, but undated items go to **Later** and never count against today.
11. **Stated-once values are hard-coded today.** The RM3,000 budget and "4 workouts a week" are constants in `defaults.ts`, and the Finance **Budgets** table is not read by any card. Values the person says once should live where they can say them, and change them by saying them again (Settings). Otherwise the cards measure against someone else's numbers.

## 5. Notes on today's templates (read-only look at `src/lib/templates/defaults.ts`)

- **Exercise** (lines 938 to 1025): two tables (Workouts, Exercises) plus Goals. "This week" and the heatmap read **Workouts** (the heatmap sums `duration`), so a set-by-set voice log may leave both empty. Personal bests is a 30-day max list, which overlaps with a progress chart.
- **Finance** (lines 283 to 375): a 7-option category select, payment method, merchant, location, reimbursable and note on every spend. Plus Income with 5 kinds, and a Budgets table the cards don't read. The cards use the `FINANCE_BUDGET` constant.
- **To-do list** (lines 671 to 716): a Lists table, a Today card with overdue status, the Tasks board and Done this week. Closest to the proposal already. Changes needed: drop Lists, add `repeats`/`added`/`moved`, add "Putting off", and soften overdue.
