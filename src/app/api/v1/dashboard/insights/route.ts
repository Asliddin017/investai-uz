import { db } from "@/lib/db";
import { requirePermission, withUser } from "@/lib/api";
import { planVisibilityWhere } from "@/lib/plans";
import { cumulativeByMonth, monthKeys, monthlyCounts, planFunnel, wordFrequencies } from "@/lib/insights";

const MONTHS = 12;
const NO_DEPARTMENT = "Tashkilot ko'rsatilmagan";

/** Dashboard visual analysis: everything is limited to the plans this user may see. */
export const GET = withUser(async ({ user }) => {
  requirePermission(user, "nav:dashboard");
  const planWhere = planVisibilityWhere(user);
  const months = monthKeys(new Date(), MONTHS);

  const [plans, agreements, updates, analyses] = await Promise.all([
    db.plan.findMany({
      where: planWhere,
      select: {
        id: true,
        title: true,
        goal: true,
        country: true,
        submittedAt: true,
        approvedAt: true,
        reportedAt: true,
        completedAt: true,
        department: { select: { id: true, name: true } },
        items: { select: { title: true, result: true } },
      },
    }),
    db.agreement.findMany({
      where: { plan: planWhere },
      select: {
        planId: true,
        partner: true,
        partnerCountry: true,
        status: true,
        progress: true,
        amount: true,
        currency: true,
        plan: { select: { country: true } },
      },
    }),
    db.agreementUpdate.findMany({
      where: { agreement: { plan: planWhere } },
      orderBy: { createdAt: "desc" },
      take: 5000,
      select: {
        note: true,
        amount: true,
        createdAt: true,
        agreement: { select: { currency: true, plan: { select: { department: { select: { id: true, name: true } } } } } },
      },
    }),
    db.aiAnalysis.findMany({
      where: { plan: planWhere },
      orderBy: { createdAt: "desc" },
      distinct: ["planId"],
      select: { planId: true, score: true },
    }),
  ]);

  // Word clouds
  const words = {
    goals: wordFrequencies(plans.flatMap((p) => [p.goal, p.title, ...p.items.map((i) => i.title)])),
    notes: wordFrequencies(updates.map((u) => u.note)),
    partners: countBy(agreements.map((a) => a.partner.trim()).filter(Boolean)).slice(0, 40),
  };

  // Money received per month, one series per currency (sums in different currencies never mix)
  const byCurrency = new Map<string, { at: Date; amount: number }[]>();
  for (const u of updates) {
    if (u.amount === null) continue;
    const cur = u.agreement.currency ?? "—";
    const list = byCurrency.get(cur) ?? [];
    list.push({ at: u.createdAt, amount: Number(u.amount) });
    byCurrency.set(cur, list);
  }
  const absorption = [...byCurrency]
    .map(([currency, rows]) => ({ currency, points: cumulativeByMonth(rows, months) }))
    .sort((a, b) => b.points[b.points.length - 1].total - a.points[a.points.length - 1].total);

  // Plan item results per department
  const deptResults = new Map<string, { id: string; name: string; achieved: number; failed: number; pending: number }>();
  for (const p of plans) {
    if (!p.approvedAt) continue;
    const id = p.department?.id ?? "none";
    const row = deptResults.get(id) ?? { id, name: p.department?.name ?? NO_DEPARTMENT, achieved: 0, failed: 0, pending: 0 };
    for (const i of p.items) {
      if (i.result === "ACHIEVED") row.achieved++;
      else if (i.result === "NOT_ACHIEVED") row.failed++;
      else row.pending++;
    }
    deptResults.set(id, row);
  }

  const deptNames = new Map<string, string>();
  for (const u of updates) {
    const d = u.agreement.plan.department;
    if (d) deptNames.set(d.id, d.name);
  }

  // Agreements per partner country (falls back to the trip's country)
  const countries = countBy(agreements.map((a) => (a.partnerCountry || a.plan.country).trim())).slice(0, 8);

  // AI score vs average agreement progress, one dot per analysed plan
  const agreementsByPlan = new Map<string, { progress: number[]; count: number }>();
  for (const a of agreements) {
    if (a.status === "CANCELLED") continue;
    const row = agreementsByPlan.get(a.planId) ?? { progress: [], count: 0 };
    row.progress.push(a.progress);
    row.count++;
    agreementsByPlan.set(a.planId, row);
  }
  const titleByPlan = new Map(plans.map((p) => [p.id, p.title]));
  const scatter = analyses
    .filter((a) => titleByPlan.has(a.planId))
    .map((a) => {
      const ag = agreementsByPlan.get(a.planId);
      return {
        planId: a.planId,
        title: titleByPlan.get(a.planId)!,
        score: a.score,
        progress: ag ? Math.round(ag.progress.reduce((s, v) => s + v, 0) / ag.count) : 0,
        agreements: ag?.count ?? 0,
      };
    });

  return {
    months,
    words,
    agreementsByStatus: countBy(agreements.map((a) => a.status)),
    absorption,
    funnel: planFunnel(plans),
    departments: [...deptResults.values()]
      .sort((a, b) => b.achieved + b.failed + b.pending - (a.achieved + a.failed + a.pending)),
    countries,
    heatmap: monthlyCounts(
      updates.map((u) => ({ group: u.agreement.plan.department?.id ?? "none", at: u.createdAt })),
      months,
    )
      .map((r) => ({ ...r, name: deptNames.get(r.group) ?? NO_DEPARTMENT }))
      .sort((a, b) => b.total - a.total),
    scatter,
  };
});

function countBy(values: string[]) {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
}
