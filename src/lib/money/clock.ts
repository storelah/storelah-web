/**
 * The server's one clock for what day it is (docs/architecture/template-foundation.md section 8, PR 19): what the data
 * route (overviewData, componentData), the app bundle (appBundleResponse), the money route, the payday job and setup
 * all read as today. It is the app zone's date, unless `MONEY_TODAY=YYYY-MM-DD` pins it for a local run, so the
 * simulator can stand on Aina's 15 November. `MONEY_TODAY` is refused in production: the server won't start with it
 * (src/instrumentation.ts) and no read of the clock answers.
 */
import { localToday } from "@storelah/shared/format";
import type { Ymd } from "@storelah/shared/money/ymd";
import { isDay } from "@storelah/shared/records/period-preset";

type Env = Record<string, string | undefined>;

/** Why `MONEY_TODAY` can't be used here, or null when it is unset or fine. Pure, so it is testable. */
export function moneyTodayRefusal(env: Env = process.env): string | null {
  const raw = env.MONEY_TODAY;
  if (raw === undefined || raw === "") return null;
  if (env.NODE_ENV === "production") return "MONEY_TODAY is set in production, where the day is always the real one";
  if (!isDay(raw)) return "MONEY_TODAY must be a day, YYYY-MM-DD";
  return null;
}

/** Today in the app zone, or `MONEY_TODAY` outside production. Throws when `MONEY_TODAY` is refused. */
export function serverToday(env: Env = process.env): Ymd {
  const why = moneyTodayRefusal(env);
  if (why) throw new Error(why);
  return env.MONEY_TODAY || localToday();
}
