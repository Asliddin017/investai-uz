/**
 * Pure helpers behind the dashboard's visual analysis: word counts for the word cloud and
 * month-by-month series. Kept free of the database so they can be unit tested.
 */

/** Uzbek (and a few Russian/English) filler words that say nothing about the topic. */
const STOPWORDS = new Set([
  "va", "bilan", "uchun", "bu", "shu", "u", "ham", "esa", "yoki", "lekin", "ammo", "biroq",
  "bo'yicha", "orqali", "kabi", "uni", "unga", "ular", "biz", "men", "siz", "bir", "har",
  "hamda", "yana", "endi", "keyin", "oldin", "so'ng", "qilish", "qilindi", "qilingan", "etish",
  "etildi", "bo'ldi", "bo'lgan", "bo'lib", "bo'ladi", "bo'lishi", "mavjud", "kerak", "edi",
  "emas", "yil", "yilda", "oy", "kun", "mln", "mlrd", "ming", "usd", "eur", "uzs", "rub",
  "dan", "gacha", "ning", "dagi", "tomonidan", "asosida", "doirasida", "hisobidan", "jami",
  "barcha", "hamma", "ayrim", "boshqa", "yangi", "katta", "asosiy", "ko'ra", "qadar", "deb",
  "the", "and", "for", "with", "of", "и", "в", "на", "по", "для", "с",
]);

const APOSTROPHES = /[ʻʼ‘’`´]/g;

export type WordCount = { text: string; count: number };

/** Most frequent meaningful words across the texts, most frequent first (ties alphabetical). */
export function wordFrequencies(texts: string[], limit = 40): WordCount[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    const tokens = text.toLowerCase().replace(APOSTROPHES, "'").match(/[\p{L}']+/gu) ?? [];
    for (const raw of tokens) {
      const word = raw.replace(/^'+|'+$/g, "");
      if (word.length < 3 || STOPWORDS.has(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, limit);
}

const APOSTROPHE_FORMS = ["'", "ʻ", "’", "‘", "ʼ", "`"];

/**
 * The same Uzbek word can be stored with any of several apostrophes ("qo'shma", "qoʻshma"…);
 * a search should match all of them. Returns the plain-apostrophe form first.
 */
export function searchVariants(text: string): string[] {
  const plain = text.replace(APOSTROPHES, "'");
  if (!plain.includes("'")) return [plain];
  return APOSTROPHE_FORMS.map((a) => plain.replaceAll("'", a));
}

const monthKey =(d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** "YYYY-MM" keys for the last `n` months, oldest first, ending with the month of `now`. */
export function monthKeys(now: Date, n: number): string[] {
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    keys.push(monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
  }
  return keys;
}

/** Running total per month; money received before the window counts toward the first month. */
export function cumulativeByMonth(rows: { at: Date; amount: number }[], months: string[]) {
  const added = new Map(months.map((m) => [m, 0]));
  for (const r of rows) {
    const key = monthKey(r.at);
    const target = key < months[0] ? months[0] : key;
    if (added.has(target)) added.set(target, added.get(target)! + r.amount);
  }
  let total = 0;
  return months.map((month) => {
    const a = added.get(month)!;
    total += a;
    return { month, added: a, total };
  });
}

/** Rows per group per month (inside the window only), groups in first-seen order. */
export function monthlyCounts(rows: { group: string; at: Date }[], months: string[]) {
  const index = new Map(months.map((m, i) => [m, i]));
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const i = index.get(monthKey(r.at));
    if (i === undefined) continue;
    const counts = groups.get(r.group) ?? months.map(() => 0);
    counts[i] += 1;
    groups.set(r.group, counts);
  }
  return [...groups].map(([group, counts]) => ({ group, counts, total: counts.reduce((s, v) => s + v, 0) }));
}

type FunnelPlan = { submittedAt: Date | null; approvedAt: Date | null; reportedAt: Date | null; completedAt: Date | null };

/** How many plans reached each stage, from creation to completion. */
export function planFunnel(plans: FunnelPlan[]) {
  return [
    { stage: "created", label: "Yaratildi", count: plans.length },
    { stage: "submitted", label: "Tasdiqqa yuborildi", count: plans.filter((p) => p.submittedAt).length },
    { stage: "approved", label: "Tasdiqlandi", count: plans.filter((p) => p.approvedAt).length },
    { stage: "reported", label: "Hisobot berildi", count: plans.filter((p) => p.reportedAt).length },
    { stage: "completed", label: "Yakunlandi", count: plans.filter((p) => p.completedAt).length },
  ];
}
