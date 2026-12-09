// A template's setup (docs/architecture/template-foundation.md section 7): one route per step, its screen by its kind, its
// words from config. "Start" sends the answers, and the server checks them again and makes the app, then Home opens on its
// Shelf, the new app's poster on it.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { formatValue } from "@storelah/shared/blocks/bind";
import { localToday } from "@storelah/shared/format";
import { currencyOf } from "@storelah/shared/money/currency";
import { onOrBefore, type MonthDay } from "@storelah/shared/money/ymd";
import {
  checkAnswers,
  setupMoney,
  setupText,
  setupValue,
  setupValues,
  type ListRow,
  type SetupScope,
} from "@storelah/shared/templates/setup";

import { specOf } from "@/features/templates/preview";
import { ApiFailure, failureText } from "@/lib/api/client";
import { CurrencyContext } from "@/lib/currency";
import { useTemplate, useTemplateSetup, yoursNow } from "@/lib/api/queries/templates";
import { LINKS } from "@/lib/links";
import { useHomeStore } from "@/store/home";
import { Banner } from "@/ui/Banner";
import { haptic } from "@/ui/haptics";
import { Skeleton } from "@/ui/Skeleton";
import { useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useSetupDraft } from "./draft";
import { onlyDigits, paydayLine, pipeWords } from "./flow";
import { GlassBack, NotHere } from "./parts";
import {
  DayScreen,
  ListScreen,
  MoneyScreen,
  NumbersScreen,
  PercentScreen,
  rangeWords,
  SaveScreen,
  SummaryScreen,
} from "./steps";

/** Setup, with every amount in the currency picked so far (round 64). */
export function SetupRunner({ slug, stepId }: { slug: string; stepId: string }) {
  const currency = useSetupDraft((s) => s.currency);
  return (
    <CurrencyContext.Provider value={currency}>
      <SetupSteps slug={slug} stepId={stepId} />
    </CurrencyContext.Provider>
  );
}

function SetupSteps({ slug, stepId }: { slug: string; stepId: string }) {
  const router = useRouter();
  const query = useTemplate(slug);
  const spec = query.data ? specOf(query.data.template) : null;
  const setup = spec?.setup;
  const draft = useSetupDraft();
  const begin = draft.begin;
  const start = useTemplateSetup(slug);
  const [error, setError] = useState("");
  // Start lands on Home's Shelf, the new app's poster on it (Expenses' README, "Template page → setup → Home"; `poc.html`
  // startApp: stack home): never on the retired app Home page.
  const selectAppsPage = useHomeStore((s) => s.selectAppsPage);
  const client = useQueryClient();
  const today = useMemo(() => localToday(), []);
  const themed = useThemedStyles(makeThemed);

  useEffect(() => {
    if (setup) begin(slug, setup);
  }, [slug, setup, begin]);

  // Back to where the link was opened from; opened cold (a deep link), there is nothing behind it but Home.
  const leave = () => (router.canGoBack() ? router.back() : router.replace(LINKS.home));
  // A template that is no longer listed (one Storelah stopped offering, or someone's own) answers 404: it is not coming
  // back, so say so, with the way back.
  if (query.error instanceof ApiFailure && query.error.status === 404) return <NotHere onBack={leave} />;
  if (!setup || !spec || draft.slug !== slug) {
    return (
      <View style={[styles.loading, themed.loading]} testID="setup-loading">
        {query.error ? <GlassBack onPress={leave} testID="setup-back" /> : null}
        {query.error ? (
          <Banner
            tone="bad"
            title="This did not load"
            message="Check your connection, then try again."
            action={{ label: "Try Again", onPress: () => void query.refetch() }}
          />
        ) : (
          <Skeleton height={44} />
        )}
      </View>
    );
  }

  const steps = setup.steps;
  const at = steps.findIndex((s) => s.id === stepId);
  const step = steps[at];
  if (!step) return <NotHere onBack={leave} />;
  const asked = steps.filter((s) => s.kind !== "summary").map((s) => s.id);
  const { answers, answer } = draft;
  const values = setupValues(setup, answers);
  const { currency } = draft;
  const scope: SetupScope = { answers, values, currency };
  // The currency travels beside the answers, under the money step's own name for it.
  const currencyAsk = steps.find((s) => s.kind === "money" && s.currency);
  const currencyAnswer = currencyAsk?.kind === "money" ? currencyAsk.currency?.answer : undefined;
  const sent = currencyAnswer ? { ...answers, [currencyAnswer]: currency } : answers;
  const chrome = {
    onBack: () => router.back(),
    step: step.kind === "summary" ? 0 : at + 1,
    steps: pipeWords(asked),
  };
  const next = () => router.push(LINKS.setup(slug, steps[at + 1].id));

  switch (step.kind) {
    case "money":
      return (
        <MoneyDigits
          key={step.id}
          initial={typeof answers[step.answer] === "number" ? String(answers[step.answer]) : ""}
          render={(digits, onDigits) => (
            <MoneyScreen
              chrome={chrome}
              title={setupText(step.title, scope)}
              sub={step.sub}
              step={step}
              digits={digits}
              onDigits={onDigits}
              label={`Salary in ${currencyOf(currency).unit}`}
              onCurrency={step.currency ? draft.pickCurrency : undefined}
              onNext={(amount) => {
                answer(step.answer, amount);
                next();
              }}
            />
          )}
        />
      );
    case "dayWheel": {
      const day = (answers[step.answer] ?? 25) as MonthDay;
      return (
        <DayScreen
          chrome={chrome}
          title={setupText(step.title, scope)}
          day={day}
          onDay={(d) => answer(step.answer, d)}
          line={paydayLine(day)}
          cta="Next"
          onNext={next}
        />
      );
    }
    case "list": {
      const rows = (answers[step.answer] ?? []) as ListRow[];
      const payday = steps.find((s) => s.kind === "dayWheel");
      const dayAnswer = payday && "answer" in payday ? (answers[payday.answer] as MonthDay) : 1;
      return (
        <ListScreen
          chrome={chrome}
          title={setupText(step.title, scope)}
          sub={step.sub}
          rows={rows}
          onRows={(list) => answer(step.answer, list)}
          noName={step.hint ?? "Give it a name."}
          ends={step.columns.includes("until")}
          around={today}
          floor={onOrBefore(today, dayAnswer)}
          tally={{
            from: Number(setupValue(step.tally?.from, scope) ?? 0),
            firstLabel: step.tally?.firstLabel ?? "",
            label: step.tally?.label ?? "Balance",
            shortLabel: step.tally?.shortLabel ?? "Short by",
          }}
          allowShort={false}
          onNext={next}
        />
      );
    }
    case "percent":
      return (
        <PercentScreen
          chrome={chrome}
          title={setupText(step.title, scope)}
          options={step.options}
          labels={step.labels ?? ["Keep", "Spend"]}
          left={Math.max(0, values.left ?? 0)}
          keep={Number(answers[step.answer] ?? step.default)}
          onKeep={(keep) => answer(step.answer, keep)}
          onNext={next}
        />
      );
    case "save": {
      const saved = answers[step.answer];
      return (
        <SaveScreen
          chrome={chrome}
          title={setupText(step.title, scope)}
          sub={step.sub ? setupText(step.sub, scope) : undefined}
          left={Math.max(0, Number(setupValue(step.left, scope) ?? 0))}
          shares={step.shares}
          save={typeof saved === "number" && Number.isFinite(saved) ? saved : null}
          onSave={(amount) => answer(step.answer, amount ?? Number.NaN)}
          onNext={next}
        />
      );
    }
    case "summary": {
      const checked = checkAnswers(setup, sent, today);
      const money = checked.ok ? setupMoney(spec, checked, today) : null;
      // Ready reads the engine's first pay month, so what's left is what's left of it.
      const moneyScope = {
        ...scope,
        values: money ? { ...scope.values, left: money.left } : scope.values,
        money: money ?? {},
      };
      const rows = step.rows.map(({ label, value, minus, total }) => ({
        label: setupText(label, moneyScope),
        value: `${minus ? "− " : ""}${formatValue(Number(setupValue(value, moneyScope) ?? 0), "number")}`,
        total,
      }));
      const startApp = () => {
        if (!checked.ok) return;
        setError("");
        draft.markSent();
        start.mutate(
          { answers: sent, clientKey: draft.clientKey },
          {
            onSuccess: () => {
              haptic.success();
              selectAppsPage();
              router.dismissTo(LINKS.home);
            },
            onError: async (e) => {
              // Already set up (a second Start, a deep link): the Shelf, where theirs is, instead of a second one.
              const yours = e instanceof ApiFailure && e.status === 409 ? await yoursNow(client, slug) : null;
              if (yours) {
                selectAppsPage();
                router.dismissTo(LINKS.home);
                return;
              }
              haptic.error();
              setError(failureText(e));
            },
          },
        );
      };
      // "Your numbers" (revision 3): the month's bar, the pay month in words, the rate.
      if (step.bar && step.month)
        return (
          <NumbersScreen
            chrome={chrome}
            title={step.title ?? ""}
            barTitle={step.bar.title}
            over={setupText(step.bar.over, moneyScope)}
            parts={step.rows.flatMap(({ label, value, tone }) =>
              tone
                ? [{ label: setupText(label, moneyScope), amount: Number(setupValue(value, moneyScope) ?? 0), tone }]
                : [],
            )}
            say={setupText(step.month.say, moneyScope)}
            sub={setupText(step.month.sub, moneyScope)}
            calc={step.month.calc ? setupText(step.month.calc, moneyScope) : ""}
            lead={step.lead}
            figure={formatValue(setupValue(step.figure, moneyScope), "rm", currency)}
            unit={step.unit}
            cta={step.cta}
            loading={start.isPending}
            error={error || (checked.ok ? "" : checked.error)}
            onStart={startApp}
          />
        );
      return (
        <SummaryScreen
          chrome={chrome}
          lead={step.lead}
          figure={formatValue(setupValue(step.figure, moneyScope), "rm", currency)}
          unit={step.unit}
          tip={money ? rangeWords(money.from, money.to, money.days) : ""}
          rows={rows}
          cta={step.cta}
          loading={start.isPending}
          error={error || (checked.ok ? "" : checked.error)}
          onStart={startApp}
        />
      );
    }
  }
}

/** The number pad's digits, held while the screen is up. */
function MoneyDigits({
  initial,
  render,
}: {
  initial: string;
  render: (digits: string, onDigits: (digits: string) => void) => React.ReactElement;
}) {
  const [digits, setDigits] = useState(onlyDigits(initial));
  return render(digits, setDigits);
}

const styles = StyleSheet.create({
  loading: { flex: 1, gap: 16, padding: 16, paddingTop: 80 },
});

const makeThemed = (t: ThemeLook) => StyleSheet.create({ loading: { backgroundColor: t.ink.bg } });
