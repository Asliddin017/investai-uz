import type { PlanStatus, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requirePermission, withUser } from "@/lib/api";
import { planVisibilityWhere } from "@/lib/plans";
import { planInput } from "@/lib/schemas";
import { PLAN_STATUS_LABELS } from "@/lib/labels";
import { audit } from "@/lib/audit";
import { searchVariants } from "@/lib/insights";

/** Dashboard funnel stages: plans that have reached the stage, whatever their status now. */
const STAGE_FILTERS: Record<string, Prisma.PlanWhereInput> = {
  submitted: { submittedAt: { not: null } },
  approved: { approvedAt: { not: null } },
  reported: { reportedAt: { not: null } },
  completed: { completedAt: { not: null } },
};

export const GET = withUser(async ({ req, user }) => {
  requirePermission(user, "nav:plans");
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const q = url.searchParams.get("q")?.trim();
  const mine = url.searchParams.get("mine") === "1";
  const department = url.searchParams.get("department");
  const stage = url.searchParams.get("stage");

  const filters: Prisma.PlanWhereInput[] = [planVisibilityWhere(user)];
  if (status && status in PLAN_STATUS_LABELS) filters.push({ status: status as PlanStatus });
  if (mine) filters.push({ creatorId: user.id });
  if (department) filters.push({ departmentId: department === "none" ? null : department });
  if (stage && STAGE_FILTERS[stage]) filters.push(STAGE_FILTERS[stage]);
  if (q) {
    filters.push({
      OR: searchVariants(q).flatMap((v) => [
        { title: { contains: v, mode: "insensitive" as const } },
        { country: { contains: v, mode: "insensitive" as const } },
        { goal: { contains: v, mode: "insensitive" as const } },
        { items: { some: { title: { contains: v, mode: "insensitive" as const } } } },
      ]),
    });
  }

  const plans = await db.plan.findMany({
    where: { AND: filters },
    orderBy: { updatedAt: "desc" },
    include: {
      creator: { select: { id: true, fullName: true } },
      department: { select: { id: true, name: true } },
      items: { select: { result: true } },
      _count: { select: { agreements: true } },
      agreements: { where: { status: "COMPLETED" }, select: { id: true } },
      analyses: { orderBy: { createdAt: "desc" }, take: 1, select: { score: true } },
    },
  });

  return plans.map(({ items, analyses, agreements, ...p }) => ({
    ...p,
    itemCount: items.length,
    achievedCount: items.filter((i) => i.result === "ACHIEVED").length,
    notAchievedCount: items.filter((i) => i.result === "NOT_ACHIEVED").length,
    completedAgreementCount: agreements.length,
    score: analyses[0]?.score ?? null,
  }));
});

export const POST = withUser(async ({ req, user }) => {
  requirePermission(user, "plan:create");
  const data = planInput.parse(await req.json());
  const plan = await db.plan.create({
    data: {
      title: data.title,
      goal: data.goal,
      country: data.country,
      city: data.city,
      startDate: new Date(data.startDate),
      endDate: new Date(data.endDate),
      creatorId: user.id,
      departmentId: user.departmentId,
      items: {
        create: data.items.map((item, i) => ({
          order: i + 1,
          title: item.title,
          expectedResult: item.expectedResult,
          dueDate: item.dueDate ? new Date(item.dueDate) : null,
        })),
      },
    },
  });
  await audit(user, { action: "plan.create", entityType: "plan", entityId: plan.id, summary: `Safar yaratildi: «${plan.title}»` }, req);
  return { id: plan.id };
});
