import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requirePermission, withUser } from "@/lib/api";
import { planVisibilityWhere } from "@/lib/plans";
import { agreementDisplayStatus } from "@/lib/labels";
import { decimalToNumber } from "@/lib/serialize";
import { searchVariants } from "@/lib/insights";

export const GET = withUser(async ({ req, user }) => {
  requirePermission(user, "nav:agreements");
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const q = url.searchParams.get("q")?.trim();
  const department = url.searchParams.get("department");
  const country = url.searchParams.get("country")?.trim();

  const filters: Prisma.AgreementWhereInput[] = [{ plan: planVisibilityWhere(user) }];
  if (status === "OVERDUE") filters.push({ status: "ACTIVE", deadline: { lt: new Date() } });
  else if (status === "ACTIVE" || status === "COMPLETED" || status === "CANCELLED") filters.push({ status });
  if (department) filters.push({ plan: { departmentId: department === "none" ? null : department } });
  // Same rule as the dashboard: the partner's country, or the trip's country when it is not filled in.
  if (country) {
    filters.push({
      OR: [
        { partnerCountry: { equals: country, mode: "insensitive" } },
        { partnerCountry: null, plan: { country: { equals: country, mode: "insensitive" } } },
        { partnerCountry: "", plan: { country: { equals: country, mode: "insensitive" } } },
      ],
    });
  }
  if (q) {
    filters.push({
      OR: searchVariants(q).flatMap((v) => [
        { title: { contains: v, mode: "insensitive" as const } },
        { partner: { contains: v, mode: "insensitive" as const } },
        { documentNumber: { contains: v, mode: "insensitive" as const } },
        { updates: { some: { note: { contains: v, mode: "insensitive" as const } } } },
      ]),
    });
  }

  const agreements = await db.agreement.findMany({
    where: { AND: filters },
    orderBy: [{ status: "asc" }, { deadline: "asc" }],
    include: {
      plan: { select: { id: true, title: true, department: { select: { name: true } } } },
      planItem: { select: { order: true, title: true } },
      _count: { select: { attachments: true, updates: true } },
    },
  });

  return agreements.map((a) => ({
    ...a,
    amount: decimalToNumber(a.amount),
    absorbedAmount: Number(a.absorbedAmount),
    displayStatus: agreementDisplayStatus(a),
  }));
});
