/**
 * Which way an entry's money goes, read on both sides from structure rather than from any one app's phrases:
 *
 *  - a money table's direction from its own schema (`tableDirection`): the role its text or choice fields name (who
 *    the person deals with: a Client, Customer or Debtor pays or owes them; a Payee, Vendor or Creditor is paid by
 *    them) and what the table is called (Invoices, Income, Receivables take money in; Expenses, Bills, Payables pay
 *    it out). Only roles whose direction does not depend on who keeps the table: a Student or Patient table is kept by
 *    the one who is paid as often as by the one who pays, so it says nothing, nor does a Tuition or Rent table;
 *  - an entry's direction from its grammar (`entryDirection`): who owes or pays whom. A debt verb with the speaker as
 *    its object ("<someone> owes me", "owes us", Malay "<someone> hutang saya", the word before "hutang" naming a
 *    person, never a verb) or a repayment to them ("pay me back") is money coming in; the speaker as the subject of a
 *    debt ("I owe <someone>", "we borrowed", "saya hutang") or paying their own debt ("bayar hutang saya", "lunas
 *    hutang aku", "paid my debt") is money going out. A plain transfer verb ("gave me", "paid me") says nothing on its own: the cashier's change and a
 *    client's payment read alike.
 *
 * The pipeline discounts a table whose schema says the other way than the entry (CAPTURE_DIRECTION_MISMATCH) when
 * another table goes the entry's way, and never auto-saves into such a table: the entry is held there instead. Pure.
 */
import type { Field } from "@/lib/db/schema";

export type MoneyDirection = "in" | "out";

/** Roles that pay or owe the keeper of the table: their table holds money coming in. English and Malay. */
const IN_ROLE = /\b(?:clients?|customers?|debtors?|buyers?|payers?|purchasers?|borrowers?|pelanggan|penghutang|pembeli|peminjam)\b/iu;
/** Roles the keeper pays or owes: their table holds money going out. */
const OUT_ROLE = /\b(?:payees?|vendors?|suppliers?|creditors?|lenders?|merchants?|sellers?|billers?|pembekal|pemiutang|penjual|pemberi\s+pinjaman)\b/iu;
/** Table names for money coming in. */
const IN_TABLE = /\b(?:invoices?|income|incomes|sales|receivables?|earnings?|revenues?|debtors?|invois|pendapatan|jualan|hasil)\b/iu;
/** Table names for money going out. */
const OUT_TABLE = /\b(?:expenses?|expenditures?|spending|spendings|bills?|purchases?|payables?|perbelanjaan|belanja|bil|pembelian)\b/iu;

type TableLike = { label: string; description?: string | null; fields: Pick<Field, "key" | "label" | "type">[] };

/**
 * The way a money table's amounts go, from its schema's own words: "in" (money owed or paid to the person), "out"
 * (money they pay or owe), or null when it has no money field or its words say both or neither.
 */
export function tableDirection(t: TableLike): MoneyDirection | null {
  if (!t.fields.some((f) => f.type === "currency")) return null;
  const roles = t.fields.filter((f) => f.type === "text" || f.type === "select").map((f) => `${f.key.replace(/_/g, " ")} ${f.label}`).join(" ");
  const name = `${t.label} ${t.description ?? ""}`;
  const incoming = IN_ROLE.test(roles) || IN_TABLE.test(name);
  const outgoing = OUT_ROLE.test(roles) || OUT_TABLE.test(name);
  return incoming === outgoing ? null : incoming ? "in" : "out";
}

/** The speaker as a pronoun, English and Malay. */
const SPEAKER_SUBJ = String.raw`(?:i|we|saya|aku|kami|kita)`;
const SPEAKER_OBJ = String.raw`(?:me|us|saya|aku|kami|kita)`;
/** Someone else owes the speaker in English: "<someone> owes me", "still owes us", "owes me <amount>" (subject left out). */
const OWED_TO_SPEAKER = new RegExp(String.raw`(?:^|[^\p{L}])(?:owes?|owed|owing)\s+(?:me|us)(?![\p{L}])`, "iu");
/** Malay "<word> hutang (dengan) saya": the word in front is the debtor only when it names someone (owedInMalay). */
const HUTANG_SPEAKER = /(\p{L}+)\s+(?:ber)?hutang\s+(?:(?:dengan|kepada|pada)\s+)?(?:saya|aku|kami|kita)(?![\p{L}])/giu;
/**
 * Words for other people that can owe the speaker, written in lower case ("dia hutang saya", "kawan hutang dengan saya").
 * Any capitalised word not a verb is read as a name too ("Ali hutang saya 50"), except one written all in capitals: an
 * acronym names an institution, not a person. Grammar and kinship words, not anyone's contacts.
 */
const OTHER_PEOPLE = new Set([
  "dia", "mereka", "dorang", "diorang", "depa", "kawan", "member", "abang", "adik", "kakak", "akak", "mak", "emak", "ayah", "bapa", "pakcik",
  "makcik", "bos", "boss", "jiran", "sepupu", "pelanggan", "customer", "client", "orang", "budak", "anak", "suami", "isteri", "bini", "laki",
]);
/**
 * Words that make "<word> hutang saya" the speaker's own debt being paid ("bayar hutang saya", "dah bayar hutang aku",
 * "lunas hutang saya", "settle hutang saya", "ansuran hutang saya"): a payment verb or a word of one, never a debtor.
 */
const DEBT_PAYING = new Set([
  "bayar", "membayar", "dibayar", "bayaran", "byr", "lunas", "lunaskan", "melunaskan", "langsai", "langsaikan", "melangsaikan", "selesai",
  "selesaikan", "settle", "settled", "clear", "cleared", "ansuran", "installment", "instalment", "cicil", "tolak", "potong", "kurangkan", "pay",
  "paid", "repay", "repaid", "dah", "sudah", "telah", "baru", "nak", "mahu", "kena", "untuk", "semua", "separuh", "sikit", "lagi", "baki",
  "ini", "itu", "tu", "je", "pun", "and", "dan", "my", "the",
]);
/** The speaker pays their own debt: Malay "(dah) bayar / lunas / settle / ansuran hutang saya", English "paid my debt". */
const SPEAKER_PAYS_DEBT = new RegExp(
  String.raw`(?:^|[^\p{L}])(?:bayar|membayar|byr|lunas|lunaskan|melunaskan|langsai|langsaikan|melangsaikan|selesaikan|settle|settled|clear|cleared|ansuran|cicil|pay|paid|repay|repaid|paying|repaying)\s+(?:(?:balik|semula|off|back)\s+)?(?:hutang\s+(?:saya|aku|kami|kita)|(?:my|our)\s+(?:debt|debts|loan|loans))(?![\p{L}])`,
  "iu",
);

/**
 * Words that start a sentence about the speaker's own debt ("Jumlah hutang saya 500", "Total hutang saya RM500",
 * "Kereta hutang saya 300"): capitalised only because they come first, never a person.
 */
const OWN_DEBT_HEADS = new Set([
  "jumlah", "total", "semua", "baki", "balance", "kereta", "rumah", "motor", "duit", "wang", "bil", "bill", "kad", "card", "pinjaman", "loan",
  "bank", "kredit", "credit", "sewa", "rent", "yuran", "hari", "minggu", "bulan", "tahun", "today", "semalam", "esok",
]);

/**
 * "Kawan saya hutang saya 100", "Adik aku hutang aku 50": a person word and its possessive ("my friend") before
 * "hutang <speaker>". The "saya hutang" inside it is not the speaker owing: the debtor is the speaker's friend.
 */
const KIN_OF_SPEAKER_HUTANG = /(\p{L}+)\s+(?:saya|aku|kami|kita)\s+(?:ber)?hutang\s+(?:(?:dengan|kepada|pada)\s+)?(?:saya|aku|kami|kita)(?![\p{L}])/giu;

/** "<someone> hutang saya": someone else owes the speaker, the word before "hutang" naming that someone. */
function owedInMalay(transcript: string): boolean {
  for (const m of transcript.matchAll(KIN_OF_SPEAKER_HUTANG)) if (OTHER_PEOPLE.has(m[1].toLowerCase())) return true;
  for (const m of transcript.matchAll(HUTANG_SPEAKER)) {
    const word = m[1];
    const lower = word.toLowerCase();
    if (/^(?:saya|aku|kami|kita|i|we)$/.test(lower) || DEBT_PAYING.has(lower)) continue;
    if (OTHER_PEOPLE.has(lower)) return true;
    if (!/^\p{Lu}/u.test(word)) continue;
    // An acronym in capitals ("PTPTN hutang saya 300") names an institution the speaker owes, never a person owing them.
    if (/^\p{Lu}{2,}$/u.test(word)) continue;
    // A capital in mid-sentence is a name ("semalam Ali hutang saya 50"). At the start of a sentence every word is
    // capitalised, so there it is a name only when it is not a word that heads the speaker's own debt.
    const before = transcript.slice(0, m.index).trimEnd();
    const start = before === "" || /[.!?]$/.test(before);
    if (!start || !OWN_DEBT_HEADS.has(lower)) return true;
  }
  return false;
}

/** A repayment to the speaker: "pay me back", "paid us back". */
const REPAID = new RegExp(String.raw`(?:^|[^\p{L}])(?:pay|pays|paid|paying|repay|repays|repaid)\s+${SPEAKER_OBJ}\s+back(?![\p{L}])`, "iu");
/** The speaker lends ("lent <someone> 50", "I loaned Jo"): the money is owed back to them. Not "lent me". */
const LENT_BY_SPEAKER = new RegExp(String.raw`(?:^|[^\p{L}])(?:lent|loaned|lend|lends)\s+(?!${SPEAKER_OBJ}(?![\p{L}]))\p{L}`, "iu");
const LENT_BY_OTHER = new RegExp(String.raw`(?:^|[^\p{L}])(?!${SPEAKER_SUBJ}\s)\p{L}+\s+(?:lent|loaned|lends?)\s+${SPEAKER_OBJ}(?![\p{L}])`, "iu");

/**
 * The speaker owes: "I owe <someone>", "we still owe", "I borrowed", Malay "saya hutang <someone>". Captures the word
 * before the pronoun so speakerOwes can tell "kawan saya hutang" (my friend owes) from "saya hutang" (I owe).
 */
const SPEAKER_OWES = new RegExp(String.raw`(?:^|[^\p{L}])(?:(\p{L}+)\s+)?(${SPEAKER_SUBJ})\s+(?:still\s+|masih\s+)?(?:owe|owed|(?:ber)?hutang|borrowed|pinjam|meminjam)(?![\p{L}])(?!\s+(?:me|us)(?![\p{L}]))`, "giu");

/**
 * Whether the speaker is the one owing. A Malay "saya hutang" right after a person word ("kawan saya hutang …",
 * "bos aku hutang …") is "my friend owes", not "I owe": that pronoun is a possessive.
 */
function speakerOwes(transcript: string): boolean {
  for (const m of transcript.matchAll(SPEAKER_OWES)) {
    const possessive = m[1] && OTHER_PEOPLE.has(m[1].toLowerCase()) && /^(?:saya|aku|kami|kita)$/iu.test(m[2]);
    if (!possessive) return true;
  }
  return false;
}

/**
 * Which way the entry says its money goes, from who owes or pays whom (see the module comment): "in", "out", or null
 * when it says neither (most entries: the person's own spending or a count) or both.
 */
export function entryDirection(transcript: string): MoneyDirection | null {
  const lent = LENT_BY_SPEAKER.test(transcript) && !LENT_BY_OTHER.test(transcript);
  const incoming = OWED_TO_SPEAKER.test(transcript) || owedInMalay(transcript) || REPAID.test(transcript) || lent;
  const outgoing = speakerOwes(transcript) || LENT_BY_OTHER.test(transcript) || SPEAKER_PAYS_DEBT.test(transcript);
  return incoming === outgoing ? null : incoming ? "in" : "out";
}

/** Whether a table's schema says its money goes the other way than the entry does (both known). */
export function againstDirection(said: MoneyDirection | null, table: MoneyDirection | null): boolean {
  return !!said && !!table && said !== table;
}

/**
 * Money coming to the speaker, said of one amount: income, a salary, a payment received, cashback or a refund.
 * English and Malay. Words that also say other things ("dapat", "sold", "gave me") count only with money after them
 * (MONEY_IN_PHRASES).
 */
const IN_WORDS =
  /(?:^|[^\p{L}])(?:income|incomes|received|receive|receiving|salary|salaries|wage|wages|earned|earn|earning|earnings|(?:got|get|gets|getting|being)\s+paid|paid\s+(?:me|us)|cashback|cash\s+back|refund\s+of|refunded\s+(?:me|us)|gaji|pendapatan|terima(?!\s+kasih)|menerima|diterima|upah|hasil)(?![\p{L}])/iu;

/** A number or an amount: digits, a currency then digits, or a number word. English and Malay. */
const AMOUNT = String.raw`(?:(?:rm|myr|usd|sgd|\$|£|€)\s*\d|\d|(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|satu|dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh|seratus|seribu|sejuta)(?![\p{L}]))`;
/** Currency words that make what follows "dapat" money. */
const MONEY_NOUNS = String.raw`(?:rm|ringgit|dollars?|bucks|duit|wang|gaji|bonus|upah|elaun|komisen|commission)(?![\p{L}])`;

/**
 * Receiving said with a word that needs money as its object: "dapat RM50", "dapat gaji 3000" (never "tak dapat
 * parking"), "sold my bike for 300", "jual kek dengan RM20", "sold for 50", "jual kek RM30" (never "the shop sold out"), "Ali gave me
 * 50", "send me RM20" (never "send me the bill").
 */
const MONEY_IN_PHRASES = [
  new RegExp(String.raw`(?:^|[^\p{L}])(?<!(?:tak|tidak|x|takkan|tiada)\s+)dapat(?:\s+\S+){0,2}?\s+(?:${AMOUNT}|${MONEY_NOUNS})`, "iu"),
  new RegExp(String.raw`(?:^|[^\p{L}])(?:sold|sell|sells|selling|jual|menjual|dijual)(?:\s+[^\s,.;!?]+){0,4}?\s+(?:for|dengan|at|harga|pada)\s+${AMOUNT}`, "iu"),
  // "jual kek RM30", "sold 3 cakes 30 ringgit": the thing sold, then an amount said with its currency.
  new RegExp(String.raw`(?:^|[^\p{L}])(?:sold|sell|sells|selling|jual|menjual|dijual)(?:\s+[^\s,.;!?]+){1,3}?\s+(?:(?:rm|myr|usd|sgd|\$)\s*\d|\d+(?:[.,]\d+)?\s*(?:ringgit|dollars?|bucks)(?![\p{L}]))`, "iu"),
  new RegExp(String.raw`(?:^|[^\p{L}])(?:gave|give|gives|giving|sent|send|sends|transferred|transfer)\s+(?:me|us)\s+${AMOUNT}`, "iu"),
];
const moneyIn = (clause: string) => IN_WORDS.test(clause) || MONEY_IN_PHRASES.some((re) => re.test(clause));

/** Phrases with a spending word inside that say money coming in ("got paid", "paid me"): left out before OUT_WORDS is read. */
const PAID_TO_SPEAKER = /(?:^|[^\p{L}])(?:(?:got|get|gets|getting|being)\s+paid|paid\s+(?:me|us))(?![\p{L}])/giu;
/** Money going from the speaker, said of one amount: spending, paying, buying. English and Malay. */
const OUT_WORDS =
  /(?:^|[^\p{L}])(?:spent|spend|spending|spends|paid|pay|paying|pays|bought|buy|buying|bayar|membayar|dibayar|beli|membeli|belanja|habis)(?![\p{L}])/iu;

/**
 * Which way one clause's money goes ("income 1500", "spent 30 on rice"): the grammar of who owes whom (entryDirection)
 * first, else its own receiving or spending words; null when it says neither or both. For a check that only decides
 * whether to ask again (verify.ts), never for routing.
 */
export function clauseDirection(clause: string): MoneyDirection | null {
  const owed = entryDirection(clause);
  if (owed) return owed;
  const incoming = moneyIn(clause);
  // "paid me", "got paid" are money coming in, not the speaker paying.
  const outgoing = OUT_WORDS.test(clause.replace(PAID_TO_SPEAKER, " "));
  return incoming === outgoing ? null : incoming ? "in" : "out";
}
