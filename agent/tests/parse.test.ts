/** Deterministic parsers: amounts (EN, Malay, slang), numbers, quantities, dates and times relative to Monday 2026-10-05. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseValues } from "../extract/parse";
import { cleanTextSpan } from "../extract/record";
import { CLOCK } from "./fixtures/schema";

const p = (text: string) => parseValues(text, CLOCK);
const vals = (text: string, role?: string) => p(text).candidates.filter((c) => !role || c.role === role).map((c) => c.value);

test("amounts with currency words and symbols", () => {
  assert.deepEqual(vals("grab ke office RM15", "amount"), [15]);
  assert.deepEqual(vals("rm 40", "amount"), [40]);
  assert.deepEqual(vals("$12.50 coffee", "amount"), [12.5]);
  assert.deepEqual(vals("makan tengah hari 12 ringgit", "amount"), [12]);
  assert.deepEqual(vals("beli barang dapur 45 hinggit semalam", "amount"), [45]);
  assert.deepEqual(vals("lunch twelve bucks lah", "amount"), [12]);
  assert.deepEqual(vals("50 sen", "amount"), [0.5]);
  assert.deepEqual(vals("12 ringgit 50 sen", "amount"), [12.5]);
  assert.deepEqual(vals("twelve fifty ringgit", "amount"), [12.5]);
  assert.deepEqual(vals("RM12 50", "amount"), [12.5]);
  assert.deepEqual(vals("1,500 ringgit rent", "amount"), [1500]);
  assert.deepEqual(vals("1.5k ringgit", "amount"), [1500]);
  assert.deepEqual(vals("five hundred ringgit", "amount"), [500]);
});

test("a count said before RM<amount> stays a count", () => {
  assert.deepEqual(vals("Lunch for 2 RM 45.50", "amount"), [45.5]);
  assert.deepEqual(vals("Lunch for 2 RM 45.50", "number"), [2]);
  assert.deepEqual(vals("Kopi 2 RM5", "amount"), [5]);
  assert.deepEqual(vals("movie tickets for 2 rm30", "amount"), [30]);
  assert.deepEqual(vals("bought 3 myr 15", "amount"), [15]);
  assert.deepEqual(vals("RM5 RM10", "amount"), [5, 10]);
  // RM after the number with no number following it is still the currency
  assert.deepEqual(vals("lunch 12 rm", "amount"), [12]);
  assert.deepEqual(vals("RM 40 ringgit", "amount"), [40]);
});

test("a money verb makes a bare number an amount", () => {
  assert.deepEqual(vals("spent 30 on grab", "amount"), [30]);
  assert.deepEqual(vals("salary 4.5k", "amount"), [4500]);
  assert.deepEqual(vals("lunch 12", "number"), [12]);
});

test("English number words", () => {
  assert.deepEqual(vals("twenty five"), [25]);
  assert.deepEqual(vals("one hundred and five"), [105]);
  assert.deepEqual(vals("two thousand three hundred"), [2300]);
  assert.deepEqual(vals("a dozen eggs"), [12]);
  assert.deepEqual(vals("ninety-nine"), [99]);
  assert.deepEqual(vals("the first one"), []);
});

test("'one' after a determiner and a noun is the number when a number, scale or currency follows it", () => {
  // A two-word price ("one twenty") reads as such and is a complex reading: never the second word alone.
  const twoWord: [string, number][] = [
    ["my lunch one twenty", 1.2],
    ["my haircut one ten", 1.1],
    ["the cake one thirty five", 1.35],
    ["the dinner one sixty", 1.6],
    ["paid my mechanic one eighty", 1.8],
    ["gift for my mum one fifty", 1.5],
    ["shoes for my sister one ninety nine", 1.99],
  ];
  for (const [text, value] of twoWord) {
    const r = p(text);
    assert.deepEqual(r.candidates.filter((c) => c.role !== "date").map((c) => c.value), [value], text);
    assert.equal(r.complexRead, true, text);
  }
  assert.deepEqual(vals("my rent one thousand"), [1000]);
  assert.deepEqual(vals("gift for my wife one hundred ringgit", "amount"), [100]);
  assert.deepEqual(vals("that one ringgit", "amount"), [1]);
  // Still a pronoun with nothing that counts after it, or a pause before the number.
  assert.deepEqual(vals("the blue one"), []);
  assert.deepEqual(vals("the blue one, 5 ringgit"), [5]);
  assert.deepEqual(vals("the first one of them"), []);
});

test("Malay number words", () => {
  assert.deepEqual(vals("dua puluh lima ringgit", "amount"), [25]);
  assert.deepEqual(vals("lima belas"), [15]);
  assert.deepEqual(vals("sebelas"), [11]);
  assert.deepEqual(vals("sepuluh"), [10]);
  assert.deepEqual(vals("seratus lima puluh"), [150]);
  assert.deepEqual(vals("tiga ratus"), [300]);
  assert.deepEqual(vals("seribu dua ratus"), [1200]);
  assert.deepEqual(vals("teh tarik satu ringgit lima puluh sen", "amount"), [1.5]);
  assert.deepEqual(vals("lapan"), [8]);
});

test("quantities with units", () => {
  const run = p("lari 5km pagi tadi").candidates;
  assert.equal(run[0].role, "quantity");
  assert.equal(run[0].value, 5);
  assert.equal(run[0].unit, "km");
  assert.deepEqual(vals("3 sets of 10 reps", "quantity"), [3, 10]);
  assert.deepEqual(vals("swim 30 minit", "quantity"), [30]);
  assert.deepEqual(vals("gym leg day sejam", "quantity"), [1]);
  assert.deepEqual(vals("satu setengah jam", "quantity"), [1.5]);
  assert.deepEqual(vals("half an hour", "quantity"), [0.5]);
  assert.deepEqual(vals("2 kg chicken", "quantity"), [2]);
  assert.deepEqual(vals("ran a 10k", "quantity"), [10]);
});

test("a half after a unit is its fraction only as \"and a half\" or at the end of the phrase", () => {
  // Followed by more words, a bare half says something else: two values, never one with .5 added.
  assert.deepEqual(vals("worked 8 hours half from home"), [8, 0.5]);
  assert.deepEqual(vals("ran 5 km half in the rain"), [5, 0.5]);
  assert.deepEqual(vals("slept 7 hours half the night awake"), [7, 0.5]);
  assert.deepEqual(vals("rice 2 kg half for mum"), [2, 0.5]);
  assert.deepEqual(vals("an hour and a half", "quantity"), [1.5]);
  assert.deepEqual(vals("yoga an hour and a half of stretching", "quantity"), [1.5]);
  assert.deepEqual(vals("satu jam setengah", "quantity"), [1.5]);
  assert.deepEqual(vals("2 jam dan setengah", "quantity"), [2.5]);
  assert.deepEqual(vals("rice 2 kg half, for mum", "quantity"), [2.5]);
});

test("a half after a scale word is half of the scale", () => {
  assert.deepEqual(vals("dua juta setengah"), [2500000]);
  assert.deepEqual(vals("dua ribu setengah"), [2500]);
  assert.deepEqual(vals("2 juta setengah"), [2500000]);
  assert.deepEqual(vals("dua ringgit setengah", "amount"), [2.5]);
  assert.deepEqual(vals("dua setengah"), [2.5]);
});

test("a fraction said before a scale word is of the scale", () => {
  const said: [string, number, string][] = [
    ["rumah dua setengah juta", 2500000, "dua setengah juta"],
    ["house two and a half million", 2500000, "two and a half million"],
    ["house 2 and a half million", 2500000, "2 and a half million"],
    ["kereta dua setengah ribu", 2500, "dua setengah ribu"],
    ["sofa one and a half thousand", 1500, "one and a half thousand"],
    ["sofa satu setengah ribu", 1500, "satu setengah ribu"],
    ["sofa setengah juta", 500000, "setengah juta"],
    ["rumah tiga suku juta", 750000, "tiga suku juta"],
  ];
  for (const [text, value, read] of said) {
    const c = p(text).candidates;
    assert.deepEqual(c.map((x) => x.value), [value], text);
    assert.equal(c[0].text, read, text);
  }
  assert.deepEqual(vals("half a million"), [500000]);
  assert.deepEqual(vals("suku juta"), [250000]);
  // A fraction after its scale word stays as it was.
  assert.deepEqual(vals("dua juta setengah"), [2500000]);
  assert.deepEqual(vals("2.5 juta"), [2500000]);
});

test("a bare half after a number with another word after it is not the number's fraction", () => {
  assert.deepEqual(vals("sofa two thousand half price"), [2000, 0.5]);
  assert.deepEqual(vals("rent two thousand half paid"), [2000, 0.5]);
  assert.ok(!vals("tv 3k half from dad").includes(3500));
  assert.deepEqual(vals("lunch 30 half each"), [30, 0.5]);
  assert.deepEqual(vals("lunch 30 ringgit half each"), [30, 0.5]);
  // Ending the phrase, or before a unit, currency or scale, it is.
  assert.deepEqual(vals("dua ribu setengah"), [2500]);
  assert.deepEqual(vals("sewa dua ribu setengah."), [2500]);
  assert.deepEqual(vals("dua juta setengah"), [2500000]);
  assert.deepEqual(vals("dua setengah kg", "quantity"), [2.5]);
  assert.deepEqual(vals("an hour and a half", "quantity"), [1.5]);
});

test("a fraction of a scale said with 'of a': the fraction of the scale, never the whole scale", () => {
  assert.deepEqual(vals("house quarter of a million"), [250000]);
  assert.deepEqual(vals("house three quarters of a million"), [750000]);
  assert.deepEqual(vals("house a quarter of a million"), [250000]);
  assert.deepEqual(vals("house half of a million"), [500000]);
  // A fraction the parser cannot attach leaves the scale unread (no value) and the entry for the model.
  assert.deepEqual(vals("house a third of a million"), []);
  assert.deepEqual(vals("house a fifth of a million"), []);
  assert.equal(p("house a third of a million").complexRead, true);
  assert.ok(!vals("house two thirds of a million").includes(1000000));
  assert.equal(p("house two thirds of a million").complexRead, true);
});

test("se- currency words: the sen after them, and only the Malay currency names in a Malay-speaking locale", () => {
  assert.deepEqual(vals("kuih seringgit lima puluh", "amount"), [1.5]);
  assert.deepEqual(vals("kopi seringgit dua puluh", "amount"), [1.2]);
  assert.deepEqual(vals("kopi seringgit"), [1]);
  // "serial" is not one rial for a rial tenant, whatever its locale.
  for (const locale of ["en-OM", "ar-OM", "ms-MY", undefined]) {
    const r = parseValues("bought serial cable 12 rial", { ...CLOCK, currency: "OMR", ...(locale ? { locale } : {}) });
    assert.deepEqual(r.candidates.filter((c) => c.role === "amount").map((c) => c.value), [12], String(locale));
  }
  // Outside a Malay-speaking locale the prefix is not read.
  assert.deepEqual(parseValues("kopi seringgit", { ...CLOCK, locale: "en-US" }).candidates.map((c) => c.value), []);
});

test("grand is a thousand only at the end, before money or 'for'; before another noun it is a name", () => {
  assert.deepEqual(vals("hotel 10 grand hotel"), [10]);
  assert.deepEqual(vals("won 2 grand slams"), [2]);
  assert.deepEqual(vals("won two grand slams"), [2]);
  assert.equal(p("won 2 grand slams").complexRead, true);
  assert.deepEqual(vals("car 50 grand"), [50000]);
  assert.deepEqual(vals("car 50 grand ringgit"), [50000]);
  assert.deepEqual(vals("paid 5 grand for the car"), [5000]);
  assert.deepEqual(vals("car fifty grand, cash"), [50000]);
});

test("complexRead: set for scale words, fractions, se-, two-word prices, minor units and years; not for plain numbers", () => {
  for (const t of ["car 50 grand", "tv 3k", "five hundred ringgit", "rumah dua setengah juta", "an hour and a half", "kopi seringgit", "lunch seven fifty", "12 ringgit 50 sen", "50 sen", "lunch rm twelve fifty", "paid school fees twenty twenty six 500", "dua ringgit setengah", "sejam"]) {
    assert.equal(p(t).complexRead, true, t);
  }
  for (const t of ["nasi lemak 5", "RM12.50", "grab 15", "coffee five", "lunch twelve ringgit", "twenty five ringgit", "lima puluh ringgit", "ran 5 km"]) {
    assert.equal(p(t).complexRead, undefined, t);
  }
});

test("a scale word said first, grand and se- currency words", () => {
  assert.deepEqual(vals("shoes hundred fifty"), [150]);
  assert.deepEqual(vals("phone thousand two hundred"), [1200]);
  assert.deepEqual(vals("car hundred and fifty thousand"), [150000]);
  assert.deepEqual(vals("fifty grand"), [50000]);
  assert.deepEqual(vals("car 50 grand"), [50000]);
  assert.deepEqual(vals("kopi seringgit", "amount"), [1]);
  assert.equal(p("kopi seringgit").candidates[0].unit, "ringgit");
  assert.deepEqual(vals("gula seratus"), [100]);
  // Ordinary uses stay as they were.
  assert.deepEqual(vals("a hundred people"), [100]);
  assert.deepEqual(vals("grand total 50 ringgit"), [50]);
  assert.deepEqual(vals("thousand island dressing"), []);
  assert.deepEqual(vals("hundred"), []);
  assert.deepEqual(vals("seronok"), []);
});

test("relative dates", () => {
  assert.deepEqual(vals("today", "date"), ["2026-10-05"]);
  assert.deepEqual(vals("hari ini", "date"), ["2026-10-05"]);
  assert.deepEqual(vals("yesterday", "date"), ["2026-10-04"]);
  assert.deepEqual(vals("semalam", "date"), ["2026-10-04"]);
  assert.deepEqual(vals("kelmarin", "date"), ["2026-10-03"]);
  assert.deepEqual(vals("tomorrow", "date"), ["2026-10-06"]);
  assert.deepEqual(vals("esok", "date"), ["2026-10-06"]);
  assert.deepEqual(vals("2 days ago", "date"), ["2026-10-03"]);
  assert.deepEqual(vals("pagi tadi", "date"), ["2026-10-05"]);
});

test("weekdays, EN and Malay (today is Monday)", () => {
  assert.deepEqual(vals("last monday", "date"), ["2026-09-28"]);
  assert.deepEqual(vals("isnin lepas", "date"), ["2026-09-28"]);
  assert.deepEqual(vals("on saturday", "date"), ["2026-10-03"]);
  assert.deepEqual(vals("hari rabu", "date"), ["2026-09-30"]);
  assert.deepEqual(vals("next friday", "date"), ["2026-10-09"]);
  assert.deepEqual(vals("jumaat depan", "date"), ["2026-10-09"]);
  assert.deepEqual(vals("due friday", "date"), ["2026-10-09"]);
  assert.deepEqual(vals("ahad", "date"), ["2026-10-04"]);
});

test("absolute dates", () => {
  assert.deepEqual(vals("3 Oct", "date"), ["2026-10-03"]);
  assert.deepEqual(vals("october 3rd", "date"), ["2026-10-03"]);
  assert.deepEqual(vals("3 oktober 2025", "date"), ["2025-10-03"]);
  assert.deepEqual(vals("2026-09-30", "date"), ["2026-09-30"]);
  assert.deepEqual(vals("3/10", "date"), ["2026-10-03"]);
  assert.deepEqual(vals("I may go", "date"), []);
});

test("times become datetimes on the date said", () => {
  assert.deepEqual(vals("meeting at 3pm tomorrow", "datetime"), ["2026-10-06T15:00:00+08:00"]);
  assert.deepEqual(vals("pukul 3 petang", "datetime"), ["2026-10-05T15:00:00+08:00"]);
  assert.deepEqual(vals("at 7.45am", "datetime"), ["2026-10-05T07:45:00+08:00"]);
  assert.deepEqual(vals("15:30", "datetime"), ["2026-10-05T15:30:00+08:00"]);
  assert.deepEqual(vals("at 40 ringgit", "datetime"), []);
});

test("the part of the day maps the hour onto the 24-hour clock; midnight starts the day said, as 12 am does", () => {
  const at = (text: string) => vals(text, "datetime");
  const on = (hm: string, date = "2026-10-05") => [`${date}T${hm}:00+08:00`];
  // pagi: 12 pagi is midnight, 1 to 11 pagi the morning
  assert.deepEqual(at("pukul 12 pagi"), on("00:00"));
  assert.deepEqual(at("7 pagi"), on("07:00"));
  assert.deepEqual(at("jam 11 pagi"), on("11:00"));
  // tengah hari / tengahari: midday and the hours after it
  assert.deepEqual(at("pukul 12 tengah hari"), on("12:00"));
  assert.deepEqual(at("1 tengah hari"), on("13:00"));
  assert.deepEqual(at("2 tengahari"), on("14:00"));
  assert.deepEqual(at("jam 12 tengahari"), on("12:00"));
  assert.deepEqual(at("makan 12 tengahari"), on("12:00"));
  assert.deepEqual(at("1 tengahari"), on("13:00"));
  assert.deepEqual(at("11 tengahari"), on("11:00"));
  assert.deepEqual(at("4 tengah hari"), on("16:00"));
  // "tengahari" (one word, new) takes only the midday hours; another hour before it stays a number.
  for (const text of ["nasi campur 8 tengahari tadi", "nasi campur 7 tengahari", "makan 9 tengahari", "nasi ayam 10 tengahari", "roti 6 tengahari", "5 tengahari", "3 noon"]) {
    assert.deepEqual(at(text), [], text);
    assert.ok(vals(text, "number").length + vals(text, "amount").length === 1, text);
  }
  assert.deepEqual(at("12 petang"), on("12:00"));
  // petang: the afternoon into the evening
  assert.deepEqual(at("1 petang"), on("13:00"));
  assert.deepEqual(at("pukul 5 petang"), on("17:00"));
  assert.deepEqual(at("7 petang"), on("19:00"));
  // malam: the evening, then midnight and the small hours
  assert.deepEqual(at("7 malam"), on("19:00"));
  assert.deepEqual(at("pukul 11 malam"), on("23:00"));
  assert.deepEqual(at("12 malam"), on("00:00"));
  assert.deepEqual(at("pukul 12.30 malam"), on("00:30"));
  assert.deepEqual(at("1 malam"), on("01:00"));
  assert.deepEqual(at("jam 4 malam"), on("04:00"));
  assert.deepEqual(at("12 tengah malam"), on("00:00"));
  // English
  assert.deepEqual(at("12am"), on("00:00"));
  assert.deepEqual(at("12 pm"), on("12:00"));
  assert.deepEqual(at("11pm"), on("23:00"));
  assert.deepEqual(at("12 midnight"), on("00:00"));
  assert.deepEqual(at("at 12 noon"), on("12:00"));
  // midnight is the start of the date said, the same for every way of saying it
  assert.deepEqual(at("12 malam esok"), on("00:00", "2026-10-06"));
  assert.deepEqual(at("12am tomorrow"), on("00:00", "2026-10-06"));
  assert.deepEqual(at("12 midnight tomorrow"), on("00:00", "2026-10-06"));
});

// Every "<h> <word>" reading, bare and after pukul/jam/at. Each matches the parser before the day-part rework except
// "12 malam" (was 12:00) and "1 malam" to "4 malam" (were 13:00 to 16:00), now midnight and the small hours, and the
// new one-word "tengahari", which takes only the midday hours.
const DAY_PART_TABLE: Record<string, (string | null)[]> = {
  //            1        2        3        4        5        6        7        8        9        10       11       12
  pagi:        ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "00:00"],
  am:          ["01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "00:00"],
  petang:      ["13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "12:00"],
  pm:          ["13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "12:00"],
  malam:       ["01:00", "02:00", "03:00", "04:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "00:00"],
  "tengah hari": ["13:00", "14:00", "15:00", "16:00", "17:00", "06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00"],
  tengahari:   ["13:00", "14:00", "15:00", "16:00", null, null, null, null, null, null, "11:00", "12:00"],
};

test("every hour said with a part of the day reads as pinned, bare and after pukul, jam or at", () => {
  for (const [word, hours] of Object.entries(DAY_PART_TABLE)) {
    hours.forEach((hm, i) => {
      const h = i + 1;
      for (const cue of ["", "pukul ", "jam ", "at "]) {
        const text = `${cue}${h} ${word}`;
        // An hour the word does not name: bare, the number stays a number; after a cue, the cued hour with no part of
        // the day (1 to 6 the afternoon), as before.
        const cued = `${String(h <= 6 ? h + 12 : h).padStart(2, "0")}:00`;
        const want = hm ?? (cue ? cued : null);
        assert.deepEqual(vals(text, "datetime"), want ? [`2026-10-05T${want}:00+08:00`] : [], text);
      }
    });
  }
});

test("the small hours after a past night fall on the next day, never in the future", () => {
  const at = (text: string, now: string) =>
    parseValues(text, { today: now.slice(0, 10), now, timeZone: "Asia/Kuala_Lumpur" }).candidates.filter((c) => c.role === "datetime").map((c) => c.value);
  const evening = "2026-10-06T20:00:00+08:00";
  // "semalam" is 5 Oct; its night's 2 malam is 02:00 on 6 Oct, already past at 20:00.
  assert.deepEqual(at("supper semalam pukul 2 malam 15 ringgit", evening), ["2026-10-06T02:00:00+08:00"]);
  assert.deepEqual(at("malam tadi pukul 1 malam", evening), ["2026-10-06T01:00:00+08:00"]);
  assert.deepEqual(at("last night at 1 am", evening), ["2026-10-06T01:00:00+08:00"]);
  assert.deepEqual(at("semalam pada 1 malam", evening), ["2026-10-06T01:00:00+08:00"]);
  assert.deepEqual(at("semalam jam 1 malam", evening), ["2026-10-06T01:00:00+08:00"]);
  assert.deepEqual(at("semalam sekitar pukul 2 malam", evening), ["2026-10-06T02:00:00+08:00"]);
  // A whole number and "malam" with no cue may be a count of nights: it never moves the night ("2 malam" as said).
  assert.deepEqual(at("air 500 ml semalam 1 malam", evening), ["2026-10-05T01:00:00+08:00"]);
  assert.deepEqual(at("semalam 12 malam", evening), ["2026-10-05T00:00:00+08:00"]);
  assert.deepEqual(at("1 malam semalam", evening), ["2026-10-05T01:00:00+08:00"]);
  assert.deepEqual(at("semalam around 2 malam", evening), ["2026-10-05T02:00:00+08:00"]);
  assert.deepEqual(at("kelmarin malam 3 pagi", evening), ["2026-10-05T03:00:00+08:00"]);
  // The evening of that night stays on its date; plain "yesterday" names the day, not a night.
  assert.deepEqual(at("semalam 8 malam", evening), ["2026-10-05T20:00:00+08:00"]);
  assert.deepEqual(at("last night at 8 pm", evening), ["2026-10-05T20:00:00+08:00"]);
  assert.deepEqual(at("yesterday at 1 am", evening), ["2026-10-05T01:00:00+08:00"]);
  // Plain "semalam" usually means "yesterday": a morning time after it stays on that day; one said as the night moves.
  assert.deepEqual(at("semalam pukul 4 pagi grab 20 ringgit", evening), ["2026-10-05T04:00:00+08:00"]);
  assert.deepEqual(at("semalam 3 am", evening), ["2026-10-05T03:00:00+08:00"]);
  assert.deepEqual(at("semalam 00:30", evening), ["2026-10-05T00:30:00+08:00"]);
  assert.deepEqual(at("semalam 12 tengah malam", evening), ["2026-10-06T00:00:00+08:00"]);
  assert.deepEqual(at("semalam 12 midnight", evening), ["2026-10-06T00:00:00+08:00"]);
  assert.deepEqual(at("semalam malam pukul 2 pagi", evening), ["2026-10-06T02:00:00+08:00"]);
  assert.deepEqual(at("malam semalam pukul 2 pagi", evening), ["2026-10-06T02:00:00+08:00"]);
  // The 24-hour clock's small hours after a night move as "12:30 am" does.
  assert.deepEqual(at("last night at 00:30", evening), ["2026-10-06T00:30:00+08:00"]);
  assert.deepEqual(at("last night at 12:30 am", evening), ["2026-10-06T00:30:00+08:00"]);
  assert.deepEqual(at("malam tadi 02:15", evening), ["2026-10-06T02:15:00+08:00"]);
  assert.deepEqual(at("last night at 20:00", evening), ["2026-10-05T20:00:00+08:00"]);
  // Said at 00:30: 01:00 today is still ahead, so the earlier night's small hours are kept.
  const late = "2026-10-06T00:30:00+08:00";
  assert.deepEqual(at("semalam 1 malam", late), ["2026-10-05T01:00:00+08:00"]);
  assert.deepEqual(at("semalam pukul 12 malam", late), ["2026-10-06T00:00:00+08:00"]);
});

test("the date of a past night moves with its small hours, so a date-only field saves the same day", () => {
  const on = (text: string, now: string) =>
    parseValues(text, { today: now.slice(0, 10), now, timeZone: "Asia/Kuala_Lumpur" })
      .candidates.filter((c) => c.role === "date" || c.role === "datetime")
      .map((c) => `${c.role}:${c.value}`);
  const evening = "2026-10-06T20:00:00+08:00";
  assert.deepEqual(on("supper semalam pukul 2 malam 15 ringgit", evening), ["date:2026-10-06", "datetime:2026-10-06T02:00:00+08:00"]);
  assert.deepEqual(on("last night at 1 am", evening), ["date:2026-10-06", "datetime:2026-10-06T01:00:00+08:00"]);
  assert.deepEqual(on("kelmarin malam 3 pagi", evening), ["date:2026-10-05", "datetime:2026-10-05T03:00:00+08:00"]);
  // Unchanged: the night's evening, and plain "yesterday".
  assert.deepEqual(on("semalam 8 malam", evening), ["date:2026-10-05", "datetime:2026-10-05T20:00:00+08:00"]);
  assert.deepEqual(on("yesterday at 1 am", evening), ["date:2026-10-05", "datetime:2026-10-05T01:00:00+08:00"]);
  assert.deepEqual(on("semalam pukul 4 pagi grab 20 ringgit", evening), ["date:2026-10-05", "datetime:2026-10-05T04:00:00+08:00"]);
  assert.deepEqual(on("last night at 00:30", evening), ["date:2026-10-06", "datetime:2026-10-06T00:30:00+08:00"]);
  // Never in the future: said at 00:30, 01:00 today is still ahead, so both keep the night's own date.
  assert.deepEqual(on("semalam pukul 1 malam", "2026-10-06T00:30:00+08:00"), ["date:2026-10-05", "datetime:2026-10-05T01:00:00+08:00"]);
  // A count of nights, or a time: "N malam" with no cue beside a past night keeps the date said, and is flagged.
  for (const [said, day] of [
    ["semalam sewa chalet 2 malam 600 ringgit", "2026-10-05"],
    ["bayar homestay semalam 3 malam 450 ringgit", "2026-10-05"],
    ["semalam check in hotel 2 malam 280 ringgit", "2026-10-05"],
    ["hotel 2 malam semalam 300 ringgit", "2026-10-05"],
    ["last night hotel 1 malam 150 ringgit", "2026-10-05"],
    ["kelmarin malam hotel 2 malam 300 ringgit", "2026-10-04"],
  ]) {
    const parsed = parseValues(said, { today: "2026-10-06", now: evening, timeZone: "Asia/Kuala_Lumpur" });
    assert.equal(parsed.candidates.find((c) => c.role === "date")?.value, day, said);
    assert.equal(parsed.nightsOrTime, true, said);
  }
  assert.equal(parseValues("supper semalam pukul 2 malam 15 ringgit", { today: "2026-10-06", now: evening, timeZone: "Asia/Kuala_Lumpur" }).nightsOrTime, undefined);
  assert.equal(parseValues("hotel 2 malam 300 ringgit", { today: "2026-10-06", now: evening, timeZone: "Asia/Kuala_Lumpur" }).nightsOrTime, undefined);
});

test("a time said right before RM<amount> stays a time", () => {
  assert.deepEqual(vals("Lunch at 1pm RM12", "datetime"), ["2026-10-05T13:00:00+08:00"]);
  assert.deepEqual(vals("Lunch at 1pm RM12", "amount"), [12]);
  assert.deepEqual(vals("Lunch at 1pm RM12", "number"), []);
  assert.deepEqual(vals("lunch at 12:30 rm15", "datetime"), ["2026-10-05T12:30:00+08:00"]);
  assert.deepEqual(vals("jam 3 petang rm 8", "datetime"), ["2026-10-05T15:00:00+08:00"]);
  assert.deepEqual(vals("parking at 3 rm10", "datetime"), ["2026-10-05T15:00:00+08:00"]);
  assert.deepEqual(vals("parking at 3 rm10", "amount"), [10]);
  // a money word or unit right after a bare number still means it was not a time
  assert.deepEqual(vals("at 40 ringgit", "amount"), [40]);
  assert.deepEqual(vals("jam 2 kg", "datetime"), []);
  assert.equal(cleanTextSpan("Lunch at 1pm RM12", p("Lunch at 1pm RM12")), "Lunch");
});

test("looksLikeIngest", () => {
  assert.equal(p("40").looksLikeIngest, true);
  assert.equal(p("lunch 12 ringgit").looksLikeIngest, true);
  assert.equal(p("lunch 15 ringgit, how much have I spent today?").looksLikeIngest, true);
  assert.equal(p("how much did I spend on food this week").looksLikeIngest, false);
  assert.equal(p("berapa belanja semalam").looksLikeIngest, false);
  assert.equal(p("hello can you hear me").looksLikeIngest, false);
  assert.equal(p("").looksLikeIngest, false);
});

test("candidate keys and spans", () => {
  const { candidates } = p("12 ringgit and 40 ringgit yesterday");
  assert.deepEqual(candidates.map((c) => c.key), ["c0", "c1", "c2"]);
  assert.deepEqual(candidates.map((c) => c.text), ["12 ringgit", "40 ringgit", "yesterday"]);
});

test("fast: a typical sentence parses in well under a millisecond", () => {
  const text = "uhh so um, yesterday I, like, paid the water bill, 28 ringgit and grab ke office RM15 pukul 3 petang";
  for (let i = 0; i < 200; i++) p(text); // warm up
  const n = 2000;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) p(text);
  assert.ok((performance.now() - t0) / n < 1, "average parse time should be below 1 ms");
});

test("cleanTextSpan strips values, fillers and the leading command", () => {
  const t = (s: string) => cleanTextSpan(s, p(s));
  assert.equal(t("uh I spent 12 ringgit on nasi lemak yesterday lah"), "nasi lemak");
  assert.equal(t("beli barang dapur 45 hinggit semalam"), "barang dapur");
  assert.equal(t("add eggs and milk to the grocery list"), "eggs and milk");
  assert.equal(t("remind me to call mum tomorrow"), "call mum");
  assert.equal(t("need to buy 2 kg chicken"), "chicken");
});
