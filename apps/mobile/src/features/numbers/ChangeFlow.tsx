// "Change your numbers" (docs/design/expenses-template/README.md, `poc.html` pickChange and its screens): Money every
// month and its sheets, and the step kinds setup runs, with what a step's `change` key says differently, each opened from
// a tile on the app's Settings (open-change.ts). Each ends in one command to the engine, which works it out again on save,
// and goes back to Settings, or to the Data table Data's "+" or pencil came from (settings-hub.ts). Back ends that errand.
import { useRouter } from "expo-router";
import { randomUUID } from "expo-crypto";
import { useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { currentPm, pmOf, shownStart } from "@storelah/shared/money/calendar";
import { applyCommand, previewChange, type ChangeDraft, type CommandFacts } from "@storelah/shared/money/commands";
import {
  commitmentDraft,
  nextLandingLine,
  sourceAmount,
  stopWheel,
  whenWheel,
  type DraftCommitment,
  type WheelFor,
} from "@storelah/shared/money/draft";
import { nameKey, type RepeatSource } from "@storelah/shared/money/schedule";
import { currencyOf, senWriters, type CurrencyCode } from "@storelah/shared/money/currency";
import { dayMonth, dayWord, type MonthDay, type Ymd } from "@storelah/shared/money/ymd";
import { setupText, setupValue, setupValues, type ListRow, type SetupScope } from "@storelah/shared/templates/setup";
import type {
  TemplateLayout,
  TemplateSetup,
  TemplateSpec,
  SetupStep,
  TemplateEngine,
} from "@storelah/shared/templates/spec";

import { AmountField, DateField, DayField, Drawer, Field, FilledInput } from "@/features/setup/Drawer";
import {
  amountDigits,
  onlyDigits,
  pipeWords,
  type ListStep,
  type MoneyStep,
  type SaveStep,
} from "@/features/setup/flow";
import { Cta, DottedTip, FlowScreen, Hint, NotHere, Question, Tally, useFlowText } from "@/features/setup/parts";
import { DayScreen, ListScreen, MoneyScreen, SaveScreen } from "@/features/setup/steps";
import { Wheel } from "@/features/setup/Wheel";
import { failureText } from "@/lib/api/client";
import { useAppBundle } from "@/lib/api/queries/apps";
import { useMoneyFacts, useNumbers, type MoneyCommand } from "@/lib/api/queries/money";
import { CurrencyContext, currencyOfApp } from "@/lib/currency";
import { leaveHub, takeHubReturn } from "@/features/app/settings-hub";
import { LINKS } from "@/lib/links";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { FONTS, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useNumbersDraft } from "./draft";
import { useFlowToast } from "./FlowToast";

/** What an app keeps of its template, frozen at adoption (`appConfigOf`). */
type Frozen = {
  setup?: TemplateSetup;
  change?: TemplateSpec["change"];
  engine?: TemplateEngine;
  layout?: TemplateLayout;
};

const sen = (ringgit: number) => Math.round(ringgit * 100);
const ringgit = (amount: number) => amount / 100;
const toRows = (list: readonly DraftCommitment[]): ListRow[] =>
  list.map((c) => ({ what: c.what, amount: ringgit(c.amount), day: c.day, ...(c.until ? { until: c.until } : {}) }));
const fromRows = (rows: readonly ListRow[]): DraftCommitment[] =>
  rows.map((r) => ({
    what: String(r.what),
    amount: sen(Number(r.amount)),
    day: r.day as MonthDay,
    until: typeof r.until === "string" ? r.until : null,
  }));

/** A flow's screen with the app's frozen config and its facts, or a way to try again. */
function Loaded({ slug, children }: { slug: string; children: (config: Frozen, facts: CommandFacts) => ReactNode }) {
  const bundle = useAppBundle(slug);
  const money = useMoneyFacts(slug);
  const themed = useThemedStyles(makeThemed);
  const config = bundle.data?.app.config as Frozen | null | undefined;
  // Every amount in the app's currency (round 64): its prefix, its fields' names, its words.
  if (config && money.data)
    return (
      <CurrencyContext.Provider value={currencyOfApp(money.data.state, bundle.data?.collections)}>
        {children(config, money.data)}
      </CurrencyContext.Provider>
    );
  const failed = bundle.isError || money.isError;
  return (
    <View style={[styles.loading, themed.page]} testID="numbers-loading">
      {failed ? (
        <Banner
          tone="bad"
          title="This did not load"
          message="Check your connection, then try again."
          action={{
            label: "Try Again",
            onPress: () => {
              void bundle.refetch();
              void money.refetch();
            },
          }}
        />
      ) : (
        <Skeleton height={68} />
      )}
    </View>
  );
}

/**
 * Saving ends a change, saying so: back to Settings, where its tile is (`poc.html` finishChange); or, when Data's "+" or
 * pencil began it, to Data on the table it changed (with nothing changed, the one it began on), its rows tinted.
 */
function useFinish(slug: string, config: Frozen) {
  const router = useRouter();
  const say = useFlowToast((s) => s.say);
  return (message: string, table?: keyof TemplateEngine["tables"]) => {
    say(message);
    const from = takeHubReturn(slug);
    const key = table ? config.engine?.tables[table] : undefined;
    router.dismissTo(from ? LINKS.app(slug, "data", key ?? from) : LINKS.app(slug, "structure"));
  };
}

/** Back, from a step or a sheet: ends the errand Data's "+" began (`poc.html` act "back"). */
function useBack() {
  const router = useRouter();
  return () => {
    leaveHub();
    router.back();
  };
}

/** Sends one command, keeping its refusal on screen in the engine's words. */
function useSend(slug: string) {
  const numbers = useNumbers(slug);
  const [error, setError] = useState("");
  // One at a time: a second tap while one is on its way sends nothing, and doesn't navigate again.
  const busy = useRef(false);
  const send = (command: MoneyCommand, done: () => void) => {
    if (busy.current) return;
    busy.current = true;
    setError("");
    numbers.mutate(command, {
      onSuccess: () => {
        haptic.success();
        done();
      },
      onError: (e) => {
        haptic.error();
        setError(failureText(e));
      },
      onSettled: () => {
        busy.current = false;
      },
    });
  };
  return { send, error, sending: numbers.isPending };
}

/** A `.picks` row: its title (and a line under it), and a chevron or a plus. Also "Where should this go?"'s rows. */
export function PickRow({
  title,
  sub,
  onPress,
  icon = "chevronRight",
  last = false,
  testID,
}: {
  title: string;
  sub?: string;
  onPress: () => void;
  icon?: "chevronRight" | "add";
  last?: boolean;
  testID: string;
}) {
  const themed = useThemedStyles(makeThemed);
  const flow = useFlowText();
  return (
    <PressableScale
      onPress={onPress}
      feedback="opacity"
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
      style={[styles.pick, last ? null : [styles.pickLine, themed.line]]}
      testID={testID}
    >
      <View style={styles.pickText}>
        <Text style={flow.body}>{title}</Text>
        {sub ? <Text style={[styles.pickSub, themed.secondary]}>{sub}</Text> : null}
      </View>
      <Icon name={icon} size={20} tone="ink3" />
    </PressableScale>
  );
}

/** One screen of a change, by its name. */
export function ChangeScreen({ slug, screen }: { slug: string; screen: string }) {
  return (
    <Loaded slug={slug}>
      {(config, facts) => {
        if (screen === "monthly") return <Monthly slug={slug} config={config} facts={facts} />;
        if (screen === "amount") return <NewAmount slug={slug} config={config} facts={facts} />;
        if (screen === "day") return <NewDay slug={slug} config={config} facts={facts} />;
        if (screen === "stopped") return <Stopped slug={slug} config={config} facts={facts} />;
        if (screen === "when") return <When slug={slug} config={config} facts={facts} />;
        if (screen === "fix") return <FixCommitment slug={slug} config={config} facts={facts} />;
        const step = config.setup?.steps.find((s) => s.id === screen);
        if (step?.kind === "list") return <Commitments slug={slug} config={config} facts={facts} step={step} />;
        if (step?.kind === "save") return <Savings slug={slug} config={config} facts={facts} step={step} />;
        return <Gone />;
      }}
    </Loaded>
  );
}

type Body = { slug: string; config: Frozen; facts: CommandFacts };

/** A screen, source or row that isn't there any more, with a way back. */
function Gone() {
  const back = useBack();
  return <NotHere onBack={back} />;
}

/** Back through a change. Its steps count the screens it has. */
function useChrome(here: string) {
  const back = useBack();
  const path = useNumbersDraft((s) => s.path);
  const at = path.indexOf(here);
  return { onBack: back, step: path.length > 1 && at >= 0 ? at + 1 : 0, steps: pipeWords(path) };
}

/** Money every month: each source, and "Add another". */
function Monthly({ slug, config, facts }: Body) {
  const router = useRouter();
  const back = useBack();
  const forSource = useNumbersDraft((s) => s.forSource);
  const [sheet, setSheet] = useState<RepeatSource | null>(null);
  const [adding, setAdding] = useState(false);
  const themed = useThemedStyles(makeThemed);
  const on = (s: RepeatSource) => (s.day === "last" ? "on the last day" : `on the ${dayWord(s.day)}`);
  const act = (screen: "amount" | "day" | "stopped") => {
    if (!sheet) return;
    forSource(sheet.id, sheet.day, screen === "amount" ? ["amount", "when"] : [screen]);
    setSheet(null);
    router.push(LINKS.numbers(slug, screen));
  };
  return (
    <FlowScreen onBack={back} testID="numbers-monthly">
      <Question title="Money every month" />
      <View style={[styles.picks, themed.picks]}>
        {facts.sources.map((s, i) =>
          s.until ? (
            <View
              key={s.id}
              style={[styles.pick, styles.pickLine, themed.line, styles.pickOff]}
              testID={`source-${i}-off`}
            >
              <Text style={[styles.pickOffWords, themed.secondary]}>{s.name}</Text>
              <Text style={[styles.pickSub, themed.secondary]}>Stopped</Text>
            </View>
          ) : (
            <PickRow
              key={s.id}
              title={s.name}
              sub={`${senWriters(facts.state.currency).exact(sourceAmount(facts, s))} ${on(s)}`}
              onPress={() => setSheet(s)}
              testID={`source-${i}`}
            />
          ),
        )}
        <PickRow title="Add another" icon="add" onPress={() => setAdding(true)} last testID="source-add" />
      </View>
      {sheet ? (
        <Drawer title={sheet.name} onClose={() => setSheet(null)} testID="source-sheet">
          <View style={[styles.picks, themed.picks]}>
            <PickRow title="New amount" onPress={() => act("amount")} testID="source-amount" />
            <PickRow title="New day" onPress={() => act("day")} testID="source-day" />
            <PickRow title="This stopped" onPress={() => act("stopped")} last testID="source-stopped" />
          </View>
        </Drawer>
      ) : null}
      {adding ? <AddAnother slug={slug} config={config} facts={facts} onClose={() => setAdding(false)} /> : null}
    </FlowScreen>
  );
}

/** "Add another": a source with its name, amount, day and first date. A name that's already active is refused. */
function AddAnother({ slug, facts, onClose }: Body & { onClose: () => void }) {
  const say = useFlowToast((s) => s.say);
  const { send, error, sending } = useSend(slug);
  const [what, setWhat] = useState("");
  const [digits, setDigits] = useState("");
  const [day, setDay] = useState<MonthDay>(15);
  const [from, setFrom] = useState<Ymd>(facts.today);
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);

  const save = () => {
    const name = what.trim();
    if (!name) return setProblem({ field: "what", text: "Say what it is." });
    if (digits === "" || Number(digits) < 1)
      return setProblem({ field: "amount", text: `Enter an amount in ${currencyOf(facts.state.currency).unit}.` });
    const command = { kind: "addSource" as const, id: randomUUID(), name, amount: sen(Number(digits)), day, from };
    // The engine's own check, so the words come before the network does.
    const tried = applyCommand(facts, command, "person");
    if (!tried.ok) {
      const field = facts.sources.some((s) => !s.until && nameKey(s.name) === nameKey(name)) ? "what" : "from";
      return setProblem({ field, text: tried.refusal });
    }
    setProblem(null);
    send(command, () => {
      onClose();
      say(`${name} added`);
    });
  };
  return (
    <Drawer title="Add another" onClose={onClose} testID="add-source">
      <Field label="What">
        <FilledInput
          value={what}
          onChangeText={setWhat}
          maxLength={24}
          placeholder="Tutoring"
          autoComplete="off"
          autoFocus
          bad={problem?.field === "what"}
          testID="add-source-what"
        />
      </Field>
      <Field label="Amount">
        <AmountField
          digits={digits}
          onChange={setDigits}
          bad={problem?.field === "amount"}
          testID="add-source-amount"
        />
      </Field>
      <DayField label="On" day={day} onChange={setDay} testID="add-source-day" />
      {/* Round 93, the board's From: none before the first pay month's start, as addSource refuses. */}
      <DateField
        label="From"
        value={from}
        around={facts.today}
        min={shownStart(facts.state, 0)}
        onChange={(d) => setFrom(d ?? facts.today)}
        bad={problem?.field === "from"}
        testID="add-source-from"
      />
      <Hint text={problem?.text ?? error} bad testID="add-source-hint" />
      <Cta label="Save" paper onPress={save} loading={sending} testID="add-source-save" />
    </Drawer>
  );
}

/** New amount: the money step, on what the source shows now. A source that isn't the salary asks in its own name. */
function NewAmount({ slug, config, facts }: Body) {
  const router = useRouter();
  const chrome = useChrome("amount");
  const { sourceId, set } = useNumbersDraft();
  const source = facts.sources.find((s) => s.id === sourceId);
  const openedOn = onlyDigits(String(Math.round(ringgit(source ? sourceAmount(facts, source) : 0))));
  const [digits, setDigits] = useState(openedOn);
  const step = config.setup?.steps.find((s): s is MoneyStep => s.kind === "money");
  if (!source || !step) return <Gone />;
  const main = source.startsPayMonth;
  return (
    <MoneyScreen
      chrome={chrome}
      title={main ? (step.change?.title ?? step.title) : `How much is ${source.name} now?`}
      sub={main ? (step.change?.sub ?? step.sub) : undefined}
      step={main ? step : { ...step, min: 1, hint: undefined }}
      digits={digits}
      onDigits={setDigits}
      label={`${source.name} in ${currencyOf(facts.state.currency).unit}`}
      onNext={(amount) => {
        // This pad has no sen: left as it opened, she hasn't changed the amount, so it stays what's stored.
        set({ amount: digits === openedOn ? sourceAmount(facts, source) : sen(amount) });
        router.push(LINKS.numbers(slug, "when"));
      }}
    />
  );
}

/** New day: the day wheel, and when the next row lands. It applies to rows still to come. */
function NewDay({ slug, config, facts }: Body) {
  const chrome = useChrome("day");
  const finish = useFinish(slug, config);
  const { sourceId, day, set } = useNumbersDraft();
  const { send, error, sending } = useSend(slug);
  const source = facts.sources.find((s) => s.id === sourceId);
  const step = config.setup?.steps.find((s) => s.kind === "dayWheel");
  if (!source) return <Gone />;
  const line = nextLandingLine(facts, source, day);
  return (
    <DayScreen
      chrome={chrome}
      title={step && "title" in step ? step.title : "When does it come in?"}
      day={day}
      onDay={(d) => set({ day: d })}
      line={line}
      cta="Save"
      loading={sending}
      error={error}
      onNext={() =>
        send({ kind: "newDay", sourceId: source.id, day }, () =>
          finish(line.replace(/\*\*/g, "").split(".")[0], "moneyIn"),
        )
      }
    />
  );
}

/** This stopped: when it last came in, or, if it never has, removing it. */
function Stopped({ slug, config, facts }: Body) {
  const chrome = useChrome("stopped");
  const finish = useFinish(slug, config);
  const sourceId = useNumbersDraft((s) => s.sourceId);
  const { send, error, sending } = useSend(slug);
  const source = facts.sources.find((s) => s.id === sourceId);
  const wheel = useMemo(() => (source ? stopWheel(facts, source.id) : []), [facts, source]);
  const [at, setAt] = useState(0);
  if (!source) return <Gone />;
  if (wheel.length === 0) {
    const first = source.steps[0]?.from;
    return (
      <FlowScreen
        {...chrome}
        testID="numbers-not-yet"
        foot={
          <Cta
            label="Remove it"
            loading={sending}
            onPress={() =>
              send({ kind: "removeSource", sourceId: source.id }, () => finish(`${source.name} removed`, "moneyIn"))
            }
            testID="flow-next"
          />
        }
      >
        <Question
          title={`${source.name} hasn't come in yet`}
          sub={first ? `It starts on ${dayMonth(first)}.` : undefined}
        />
        {error ? <Hint text={error} bad center testID="flow-error" /> : null}
      </FlowScreen>
    );
  }
  return (
    <FlowScreen
      {...chrome}
      testID="numbers-stopped"
      foot={
        <Cta
          label="Save"
          loading={sending}
          onPress={() =>
            send({ kind: "stopSource", sourceId: source.id, last: wheel[at].natural }, () =>
              finish(`${source.name} stopped`, "moneyIn"),
            )
          }
          testID="flow-next"
        />
      }
    >
      <Question title="When did it last come in?" />
      <Wheel
        labels={wheel.map((o) => o.label)}
        start={0}
        onPick={setAt}
        label="When it last came in"
        testID="wheel-stop"
      />
      <Hint text={error || wheel[at].changes} bad={!!error} center testID="flow-past" />
    </FlowScreen>
  );
}

const scopeOf = (
  setup: TemplateSetup | undefined,
  base: { moneyIn: number } | null,
  rows: readonly ListRow[],
  commitsAnswer: string,
  salaryAnswer: string,
  saveAnswer: string,
  save: number,
  currency: CurrencyCode,
): SetupScope => {
  const answers = {
    [salaryAnswer]: ringgit(base?.moneyIn ?? 0),
    [commitsAnswer]: [...rows],
    [saveAnswer]: ringgit(save),
  };
  return {
    answers,
    values: setup ? setupValues(setup, answers) : {},
    money: { next: { in: ringgit(base?.moneyIn ?? 0) } },
    // Its words write amounts in the app's currency, as setup's did: "How much of the S$1,270…", not "RM 1,270".
    currency,
  };
};

const answerOf = (steps: readonly SetupStep[], kind: SetupStep["kind"], fallback: string) => {
  const step = steps.find((s) => s.kind === kind);
  return step && "answer" in step ? step.answer : fallback;
};

/** The change's words read what she's been told so far, in the app's currency (Loaded provides it). */
function useChangeScope(config: Frozen) {
  const { base, commits, save } = useNumbersDraft();
  const currency = useContext(CurrencyContext);
  const steps = config.setup?.steps ?? [];
  return scopeOf(
    config.setup,
    base,
    toRows(commits),
    answerOf(steps, "list", "commitments"),
    answerOf(steps, "money", "salary"),
    answerOf(steps, "save", "save"),
    save,
    currency,
  );
}

/** Commitments: the setup's list, tallied against next pay month's money in. Going on works out what really changed. */
function Commitments({ slug, config, facts, step }: Body & { step: ListStep }) {
  const router = useRouter();
  const chrome = useChrome(step.id);
  const finish = useFinish(slug, config);
  const { base, commits, set, focus } = useNumbersDraft();
  const { send, error, sending } = useSend(slug);
  const scope = useChangeScope(config);
  const words = step.change;
  // Opened from a commitment's preview: its own sheet, over the list (round 93).
  const [opened] = useState(() => (focus ? commits.findIndex((c) => nameKey(c.what) === nameKey(focus)) : -1));
  return (
    <ListScreen
      chrome={chrome}
      opened={opened}
      title={setupText(words?.title ?? step.title, scope)}
      sub={words?.sub ?? step.sub}
      rows={toRows(commits)}
      onRows={(rows) => set({ commits: fromRows(rows) })}
      noName={words?.hint ?? step.hint ?? "Give it a name."}
      ends
      around={facts.today}
      tally={{
        from: Number(setupValue(words?.tallyFrom ?? step.tally?.from, scope) ?? 0),
        firstLabel: words?.firstLabel ?? step.tally?.firstLabel ?? "",
        label: step.tally?.label ?? "Balance",
        shortLabel: step.tally?.shortLabel ?? "Short by",
      }}
      allowShort={words?.allowShort ?? false}
      loading={sending}
      error={error}
      onNext={() => {
        const change = commitmentDraft(base?.commits ?? [], commits);
        if (!change.rows.length && !change.removed.length && !change.ends.length) return finish("Nothing changed");
        if (!change.rows.length && !change.removed.length)
          return send({ kind: "changeEnds", ends: change.ends }, () => finish("Saved", "commitments"));
        router.push(LINKS.numbers(slug, "when"));
      }}
    />
  );
}

/** Planned savings: setup's amounts, from what's left of next pay month after its commitments. */
function Savings({ slug, config, step }: Body & { step: SaveStep }) {
  const router = useRouter();
  const chrome = useChrome(step.id);
  const finish = useFinish(slug, config);
  const { base, save, set, fixId, path } = useNumbersDraft();
  const { send, error, sending } = useSend(slug);
  // A row that has started can only have its amount corrected, so that's all there is to ask.
  const fixesHere = !!fixId && path.length === 1;
  const scope = useChangeScope(config);
  const left = Math.max(0, Number(setupValue(step.left, scope) ?? 0));
  return (
    <SaveScreen
      chrome={chrome}
      title={setupText(step.change?.title ?? step.title, scope)}
      sub={setupText(step.change?.sub ?? step.sub ?? "", scope) || undefined}
      left={left}
      shares={step.shares}
      save={Number.isFinite(save) ? ringgit(save) : null}
      onSave={(amount) => set({ save: amount === null ? Number.NaN : Math.round(amount * 100) })}
      cta={fixesHere ? "Save" : "Next"}
      loading={sending}
      error={error}
      onNext={() => {
        if (fixesHere) return send({ kind: "fixPlan", id: fixId!, save }, () => finish("Fixed", "plan"));
        if (!fixId && save === base?.save) return finish("Nothing changed");
        router.push(LINKS.numbers(slug, "when"));
      }}
    />
  );
}

/** "Fix this row" on a commitment: every value of the row, corrected where it stands. */
function FixCommitment({ slug, config, facts }: Body) {
  const back = useBack();
  const finish = useFinish(slug, config);
  const fixId = useNumbersDraft((s) => s.fixId);
  const { send, error, sending } = useSend(slug);
  const row = facts.commitments.find((c) => c.id === fixId);
  const [what, setWhat] = useState(row?.what ?? "");
  // A stored amount with sen shows them, and is kept exactly unless it's edited.
  const stored = row?.amount == null ? null : ringgit(row.amount);
  const [digits, setDigits] = useState(stored == null ? "" : amountDigits(stored));
  const [day, setDay] = useState<MonthDay>(row?.day ?? 1);
  const [from, setFrom] = useState<Ymd | null>(row?.from ?? null);
  const [until, setUntil] = useState<Ymd | null>(row?.until ?? null);
  const [problem, setProblem] = useState<{ field: string; text: string } | null>(null);
  if (!row) return <Gone />;
  const save = () => {
    const name = what.trim();
    if (!name) return setProblem({ field: "what", text: "Give it a name." });
    if (digits === "" || Number(digits) < 1)
      return setProblem({ field: "amount", text: `Enter an amount in ${currencyOf(facts.state.currency).unit}.` });
    if (!from) return setProblem({ field: "from", text: "Pick the day it starts." });
    if (until && until < from) return setProblem({ field: "until", text: "It can't end before it starts." });
    setProblem(null);
    const amount = stored != null && digits === amountDigits(stored) ? row.amount : sen(Number(digits));
    send({ kind: "fixCommitment", id: row.id, what: name, amount, day, from, until }, () =>
      finish("Fixed", "commitments"),
    );
  };
  return (
    <FlowScreen
      onBack={back}
      scroll
      testID="numbers-fix"
      foot={<Cta label="Save" loading={sending} onPress={save} testID="fix-save" />}
    >
      <Question title={`Fix ${row.what}`} />
      <Field label="What">
        <FilledInput
          value={what}
          onChangeText={setWhat}
          maxLength={24}
          autoComplete="off"
          bad={problem?.field === "what"}
          accessibilityLabel="What"
          testID="fix-what"
        />
      </Field>
      <Field label="Amount">
        <AmountField
          digits={digits}
          onChange={setDigits}
          decimal={stored != null && !Number.isInteger(stored)}
          bad={problem?.field === "amount"}
          testID="fix-amount"
        />
      </Field>
      <DayField label="Due" day={day} onChange={setDay} testID="fix-day" />
      <DateField
        label="From"
        value={from}
        around={facts.today}
        onChange={setFrom}
        bad={problem?.field === "from"}
        testID="fix-from"
      />
      <DateField
        label="Ends"
        value={until}
        around={facts.today}
        onChange={setUntil}
        ongoing
        bad={problem?.field === "until"}
        testID="fix-until"
      />
      <Hint text={problem?.text ?? error} bad testID="fix-hint" />
    </FlowScreen>
  );
}

/** When does this start? The wheel, and what each date does by the engine's own preview. */
function When({ slug, config, facts }: Body) {
  const chrome = useChrome("when");
  const finish = useFinish(slug, config);
  const { base, commits, save: saving, sourceId, amount, path, fixId, when } = useNumbersDraft();
  const { send, error, sending } = useSend(slug);
  const savesHere = config.setup?.steps.find((s) => s.id === path[0])?.kind === "save";
  const kind: WheelFor = sourceId ? "money" : savesHere ? "plan" : "commitments";
  const wheel = useMemo(() => whenWheel(facts, kind), [facts, kind]);
  const next = currentPm(facts.state, facts.today) + 1;
  // A fix opens on the row's own month; a spoken change on the month it was heard to start from, when the wheel has it.
  const fixing = fixId ? facts.plan.find((p) => p.id === fixId) : undefined;
  const heardPm = when ? pmOf(facts.state, when) : null;
  const opensOn = fixing
    ? (pmOf(facts.state, fixing.from) ?? next)
    : heardPm !== null && wheel.some((o) => o.pm === heardPm)
      ? heardPm
      : next;
  const start = Math.max(
    0,
    wheel.findIndex((o) => o.pm === opensOn),
  );
  const [at, setAt] = useState(start);
  const themed = useThemedStyles(makeThemed);
  const draft: ChangeDraft = sourceId
    ? { kind: "newAmount", sourceId, amount }
    : fixing
      ? { kind: "fixPlan", id: fixing.id, save: saving }
      : kind === "plan"
        ? { kind: "changeSave", save: saving }
        : { kind: "changeCommitments", ...commitmentDraft(base?.commits ?? [], commits) };
  const preview = previewChange(facts, draft, wheel[at].pm);
  const save = () =>
    send({ ...draft, from: preview.from } as MoneyCommand, () =>
      finish(
        fixing ? "Fixed" : `Saved. Counts from ${dayMonth(preview.from)}`,
        sourceId ? "moneyIn" : kind === "plan" ? "plan" : "commitments",
      ),
    );
  return (
    <FlowScreen
      {...chrome}
      scroll
      testID="numbers-when"
      foot={<Cta label="Save" disabled={preview.same} loading={sending} onPress={save} testID="when-save" />}
    >
      <Question title="When does this start?" />
      {preview.tally.length ? <Tally rows={preview.tally} testID="when-tally" /> : null}
      <Wheel
        labels={wheel.map((o) => o.label)}
        start={start}
        onPick={setAt}
        label="When this starts"
        testID="wheel-when"
      />
      <View style={styles.was}>
        <Text style={[styles.now, themed.ink]} tabular testID="when-now">
          {senWriters(facts.state.currency).whole(preview.perDay)}
        </Text>
        {preview.perDayWas !== null ? (
          <Text style={[styles.old, themed.secondary]} tabular testID="when-was">
            {senWriters(facts.state.currency).whole(preview.perDayWas)}
          </Text>
        ) : null}
        <DottedTip words={preview.perDayLabel} tip={preview.tip} testID="when-tip" />
      </View>
      <Hint text={preview.until} center testID="when-until" />
      <Hint text={error || preview.past} bad={!!error} center testID="when-past" />
    </FlowScreen>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, padding: 16, paddingTop: 80 },
  picks: { borderRadius: 20, paddingHorizontal: 16 },
  pick: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 68 },
  pickLine: { borderBottomWidth: 1 },
  pickText: { flex: 1, minWidth: 0 },
  pickSub: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20 },
  pickOff: { flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: 0 },
  pickOffWords: { fontFamily: FONTS.regular, fontSize: 18, lineHeight: 24 },
  was: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "center",
    gap: 10,
    minHeight: 40,
  },
  now: { fontFamily: FONTS.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6 },
  old: {
    fontFamily: FONTS.regular,
    fontSize: 17,
    lineHeight: 22,
    textDecorationLine: "line-through",
  },
});

// Colour only, one set per scheme (useThemedStyles): the loading page, the grey list of picks with its hairlines, the
// secondary words, and the new figure in ink.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    page: { backgroundColor: t.ink.bg },
    picks: { backgroundColor: t.ink.surface },
    line: { borderBottomColor: t.ink.line },
    secondary: { color: t.secondaryText },
    ink: { color: t.ink.ink },
  });
