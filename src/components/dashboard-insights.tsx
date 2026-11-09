"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api, cn } from "@/lib/client";
import { compactMoney } from "@/lib/money";
import { Card, CardHeader, ErrorBox, Spinner } from "@/components/ui";

type Word = { text: string; count: number };
type Insights = {
  months: string[];
  words: { goals: Word[]; notes: Word[]; partners: Word[] };
  agreementsByStatus: Word[];
  absorption: { currency: string; points: { month: string; added: number; total: number }[] }[];
  funnel: { stage: string; label: string; count: number }[];
  departments: { id: string; name: string; achieved: number; failed: number; pending: number }[];
  countries: Word[];
  heatmap: { group: string; name: string; counts: number[]; total: number }[];
  scatter: { planId: string; title: string; score: number; progress: number; agreements: number }[];
};

const MONTH_NAMES = ["Yan", "Fev", "Mar", "Apr", "May", "Iyn", "Iyl", "Avg", "Sen", "Okt", "Noy", "Dek"];
const monthLabel = (key: string) => MONTH_NAMES[Number(key.slice(5, 7)) - 1];
const monthLong = (key: string) => `${monthLabel(key)} ${key.slice(0, 4)}`;

/** Address of the list a chart element stands for; `label` is what the list shows as the filter. */
function listHref(path: "/plans" | "/agreements", params: Record<string, string>) {
  return `${path}?${new URLSearchParams({ from: "dashboard", ...params })}`;
}

type Go = (href: string) => void;

/* ---------- shared hover tooltip ---------- */

type Tip = { x: number; y: number; content: ReactNode } | null;

function useTip() {
  const [tip, setTip] = useState<Tip>(null);
  const bind = (content: ReactNode) => ({
    onMouseMove: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, content }),
    onMouseLeave: () => setTip(null),
  });
  const node = tip ? (
    <div
      className="pointer-events-none fixed z-50 max-w-60 rounded-md bg-foreground px-2.5 py-1.5 text-xs text-background shadow-lg"
      style={{ left: tip.x + 14, top: tip.y + 14 }}
    >
      {tip.content}
    </div>
  ) : null;
  return { bind, node, setTip };
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">{children}</div>;
}

/* ---------- word cloud ---------- */

const CLOUD_TABS = [
  { key: "goals", label: "Reja maqsadlari" },
  { key: "notes", label: "Monitoring izohlari" },
  { key: "partners", label: "Hamkorlar" },
] as const;

function WordCloud({
  words,
  bind,
  hrefFor,
  go,
}: {
  words: Word[];
  bind: ReturnType<typeof useTip>["bind"];
  hrefFor: (w: Word) => string;
  go: Go;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = 300;
  const [placed, setPlaced] = useState<{ w: Word; x: number; y: number; size: number; shade: number }[]>([]);

  useEffect(() => {
    if (!width || words.length === 0) return setPlaced([]);
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    const max = words[0].count;
    const min = words[words.length - 1].count;
    const boxes: { l: number; r: number; t: number; b: number }[] = [];
    const out: typeof placed = [];
    for (const w of words) {
      const t = max === min ? 1 : (w.count - min) / (max - min);
      const size = Math.round(13 + t * 30);
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      const bw = ctx.measureText(w.text).width + 8;
      const bh = size * 1.05;
      for (let k = 0, a = 0, r = 0; k < 3000; k++, a += 0.35, r += 0.4) {
        const x = width / 2 + r * Math.cos(a) * 1.6;
        const y = height / 2 + r * Math.sin(a);
        const box = { l: x - bw / 2, r: x + bw / 2, t: y - bh / 2, b: y + bh / 2 };
        if (box.l < 0 || box.r > width || box.t < 0 || box.b > height) continue;
        if (boxes.some((o) => !(box.r < o.l || box.l > o.r || box.b < o.t || box.t > o.b))) continue;
        boxes.push(box);
        out.push({ w, x, y, size, shade: t });
        break;
      }
    }
    setPlaced(out);
  }, [width, words]);

  return (
    <div ref={ref} className="relative" style={{ height }}>
      {words.length === 0 && <Empty>Hali ma&apos;lumot yo&apos;q</Empty>}
      {placed.map(({ w, x, y, size, shade }) => (
        <span
          key={w.text}
          {...bind(
            <>
              <b>{w.text}</b>
              <br />
              {w.count} marta · bosing — ro&apos;yxat ochiladi
            </>,
          )}
          onClick={() => go(hrefFor(w))}
          role="link"
          className="absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer whitespace-nowrap font-semibold leading-none text-primary hover:underline"
          style={{ left: x, top: y, fontSize: size, opacity: 0.45 + shade * 0.55 }}
        >
          {w.text}
        </span>
      ))}
    </div>
  );
}

/* ---------- donut ---------- */

const STATUS = [
  { key: "ACTIVE", label: "Faol", color: "var(--primary)" },
  { key: "COMPLETED", label: "Bajarildi", color: "#0f9f6e" },
  { key: "CANCELLED", label: "Bekor qilindi", color: "var(--muted-foreground)" },
];

function Donut({ data, bind, go }: { data: Word[]; bind: ReturnType<typeof useTip>["bind"]; go: Go }) {
  const counts = STATUS.map((s) => ({ ...s, value: data.find((d) => d.text === s.key)?.count ?? 0 }));
  const total = counts.reduce((s, c) => s + c.value, 0);
  if (total === 0) return <Empty>Hali kelishuv yo&apos;q</Empty>;
  const cx = 110, cy = 110, R = 95, r = 62;
  let a0 = -Math.PI / 2;
  const pt = (a: number, rad: number) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
  return (
    <div className="flex flex-wrap items-center justify-center gap-6 p-4">
      <svg viewBox="0 0 220 220" className="w-52">
        {counts
          .filter((c) => c.value > 0)
          .map((c) => {
            const share = c.value / total;
            const a1 = a0 + share * Math.PI * 2;
            const gap = share < 1 ? 0.02 : 0;
            const end = share === 1 ? a1 - 0.0001 : a1 - gap;
            const lg = a1 - a0 > Math.PI ? 1 : 0;
            const d = `M${pt(a0 + gap, R)}A${R},${R} 0 ${lg} 1 ${pt(end, R)}L${pt(end, r)}A${r},${r} 0 ${lg} 0 ${pt(a0 + gap, r)}Z`;
            a0 = a1;
            return (
              <path
                key={c.key}
                d={d}
                fill={c.color}
                className="cursor-pointer hover:opacity-80"
                onClick={() => go(listHref("/agreements", { status: c.key }))}
                {...bind(<><b>{c.label}</b><br />{c.value} ta · {Math.round(share * 100)}%</>)}
              />
            );
          })}
        <text x={cx} y={cy + 2} textAnchor="middle" className="fill-foreground text-[30px] font-semibold">
          {total}
        </text>
        <text x={cx} y={cy + 22} textAnchor="middle" className="fill-muted-foreground text-[12px]">
          kelishuv
        </text>
      </svg>
      <ul className="space-y-2 text-sm">
        {counts.map((c) => (
          <li key={c.key}>
            <button
              type="button"
              onClick={() => go(listHref("/agreements", { status: c.key }))}
              className="flex items-center gap-2 hover:underline"
            >
              <span className="size-2.5 rounded-sm" style={{ background: c.color }} />
              <span>{c.label}</span>
              <b className="tabular-nums">{c.value}</b>
              <span className="text-muted-foreground tabular-nums">{Math.round((c.value / total) * 100)}%</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- cumulative area ---------- */

function AbsorptionChart({ series, setTip }: { series: Insights["absorption"]; setTip: ReturnType<typeof useTip>["setTip"] }) {
  const [currency, setCurrency] = useState(series[0]?.currency);
  const [hover, setHover] = useState<number | null>(null);
  const s = series.find((x) => x.currency === currency) ?? series[0];
  if (!s) return <Empty>Hali mablag&apos; kelib tushmagan</Empty>;
  const W = 720, H = 240, L = 56, R = 16, T = 16, B = 28;
  const pts = s.points;
  const max = Math.max(1, ...pts.map((p) => p.total)) * 1.1;
  const X = (i: number) => L + (i * (W - L - R)) / Math.max(1, pts.length - 1);
  const Y = (v: number) => T + (1 - v / max) * (H - T - B);
  const line = pts.map((p, i) => `${X(i)},${Y(p.total)}`).join("L");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const last = pts[pts.length - 1];
  return (
    <div className="p-4">
      {series.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {series.map((x) => (
            <Chip key={x.currency} active={x.currency === s.currency} onClick={() => setCurrency(x.currency)}>
              {x.currency}
            </Chip>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        onMouseLeave={() => {
          setHover(null);
          setTip(null);
        }}
        onMouseMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - b.left) * W) / b.width;
          const i = Math.max(0, Math.min(pts.length - 1, Math.round(((px - L) / (W - L - R)) * (pts.length - 1))));
          setHover(i);
          setTip({
            x: e.clientX,
            y: e.clientY,
            content: (
              <>
                <b>{monthLong(pts[i].month)}</b>
                <br />
                Jami: {compactMoney(pts[i].total, s.currency)}
                <br />
                Shu oyda: +{compactMoney(pts[i].added, s.currency)}
              </>
            ),
          });
        }}
      >
        <defs>
          <linearGradient id="absorb" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.25} />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} className="stroke-border" />
            <text x={L - 8} y={Y(t) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">
              {compactMoney(t)}
            </text>
          </g>
        ))}
        {pts.map((p, i) => (
          <text key={p.month} x={X(i)} y={H - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {monthLabel(p.month)}
          </text>
        ))}
        <path d={`M${X(0)},${Y(0)}L${line}L${X(pts.length - 1)},${Y(0)}Z`} fill="url(#absorb)" />
        <path d={`M${line}`} fill="none" stroke="var(--primary)" strokeWidth={2} strokeLinejoin="round" />
        <text x={X(pts.length - 1) - 4} y={Y(last.total) - 10} textAnchor="end" className="fill-foreground text-[12px] font-semibold">
          {compactMoney(last.total, s.currency)}
        </text>
        {hover !== null && (
          <>
            <line x1={X(hover)} x2={X(hover)} y1={T} y2={H - B} className="stroke-muted-foreground" />
            <circle cx={X(hover)} cy={Y(pts[hover].total)} r={5} fill="var(--primary)" stroke="var(--card)" strokeWidth={2} />
          </>
        )}
      </svg>
    </div>
  );
}

/* ---------- funnel ---------- */

function Funnel({ steps, bind, go }: { steps: Insights["funnel"]; bind: ReturnType<typeof useTip>["bind"]; go: Go }) {
  const first = steps[0]?.count ?? 0;
  if (first === 0) return <Empty>Hali safar rejasi yo&apos;q</Empty>;
  return (
    <div className="space-y-2.5 p-5">
      {steps.map((s, i) => {
        const pct = (s.count / first) * 100;
        const prev = i ? steps[i - 1].count : 0;
        return (
          <div
            key={s.stage}
            role="link"
            onClick={() =>
              go(s.stage === "created" ? listHref("/plans", {}) : listHref("/plans", { stage: s.stage, label: s.label }))
            }
            className="mx-auto flex h-9 cursor-pointer items-center justify-center rounded-md text-xs font-semibold text-white hover:brightness-110"
            style={{ width: `${Math.max(pct, 18)}%`, background: "var(--primary)", opacity: 1 - i * 0.13 }}
            {...bind(
              <>
                <b>{s.label}</b>
                <br />
                {s.count} ta safar · boshidan {Math.round(pct)}%
                {i > 0 && prev > 0 && (
                  <>
                    <br />
                    Oldingi bosqichdan o&apos;tdi: {Math.round((s.count / prev) * 100)}%
                  </>
                )}
              </>,
            )}
          >
            {s.label} · {s.count}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- horizontal bars ---------- */

function DepartmentBars({ rows, bind, go }: { rows: Insights["departments"]; bind: ReturnType<typeof useTip>["bind"]; go: Go }) {
  if (rows.length === 0) return <Empty>Hali tasdiqlangan safar yo&apos;q</Empty>;
  const max = Math.max(1, ...rows.map((r) => r.achieved + r.failed + r.pending));
  const parts = [
    { key: "achieved", label: "Erishildi", cls: "bg-emerald-600" },
    { key: "failed", label: "Erishilmadi", cls: "bg-red-600" },
    { key: "pending", label: "Kutilmoqda", cls: "bg-slate-300 dark:bg-slate-600" },
  ] as const;
  return (
    <div className="p-5">
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        {parts.map((p) => (
          <span key={p.key} className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-sm", p.cls)} />
            {p.label}
          </span>
        ))}
      </div>
      <div className="space-y-2.5">
        {rows.map((r) => {
          const total = r.achieved + r.failed + r.pending;
          return (
            <div
              key={r.id}
              role="link"
              onClick={() => go(listHref("/plans", { department: r.id, label: r.name }))}
              className="grid cursor-pointer grid-cols-[minmax(0,180px)_1fr_40px] items-center gap-3 rounded text-sm hover:bg-muted/50"
            >
              <span className="truncate" title={r.name}>
                {r.name}
              </span>
              <div className="flex h-4 gap-0.5" style={{ width: `${(total / max) * 100}%` }}>
                {parts.map((p) =>
                  r[p.key] > 0 ? (
                    <div
                      key={p.key}
                      className={cn("h-full rounded", p.cls)}
                      style={{ flexGrow: r[p.key] }}
                      {...bind(
                        <>
                          <b>{r.name}</b>
                          <br />
                          {p.label}: {r[p.key]} ta band (jami {total})
                        </>,
                      )}
                    />
                  ) : null,
                )}
              </div>
              <span className="text-right text-xs tabular-nums text-muted-foreground">
                {total ? Math.round((r.achieved / total) * 100) : 0}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CountryBars({ rows, bind, go }: { rows: Word[]; bind: ReturnType<typeof useTip>["bind"]; go: Go }) {
  if (rows.length === 0) return <Empty>Hali kelishuv yo&apos;q</Empty>;
  const max = rows[0].count;
  const total = rows.reduce((s, r) => s + r.count, 0);
  return (
    <div className="space-y-2.5 p-5">
      {rows.map((r) => (
        <div
          key={r.text}
          role="link"
          onClick={() => go(listHref("/agreements", { country: r.text, label: r.text }))}
          className="grid cursor-pointer grid-cols-[minmax(0,130px)_1fr_32px] items-center gap-3 rounded text-sm hover:bg-muted/50"
        >
          <span className="truncate text-right" title={r.text}>
            {r.text}
          </span>
          <div className="h-4">
            <div
              className="h-full rounded bg-primary"
              style={{ width: `${(r.count / max) * 100}%` }}
              {...bind(
                <>
                  <b>{r.text}</b>
                  <br />
                  {r.count} ta kelishuv · {Math.round((r.count / total) * 100)}%
                </>,
              )}
            />
          </div>
          <span className="tabular-nums text-muted-foreground">{r.count}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- heatmap ---------- */

function Heatmap({
  months,
  rows,
  bind,
  go,
}: {
  months: string[];
  rows: Insights["heatmap"];
  bind: ReturnType<typeof useTip>["bind"];
  go: Go;
}) {
  if (rows.length === 0) return <Empty>So&apos;nggi 12 oyda monitoring yozuvi yo&apos;q</Empty>;
  const max = Math.max(1, ...rows.flatMap((r) => r.counts));
  return (
    <div className="overflow-x-auto p-5">
      <table className="w-full min-w-[640px] border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th />
            {months.map((m) => (
              <th key={m} className="font-normal text-muted-foreground">
                {monthLabel(m)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.group}
              role="link"
              onClick={() => go(listHref("/agreements", { department: r.group, label: r.name }))}
              className="cursor-pointer hover:opacity-80"
            >
              <td className="max-w-44 truncate pr-2 text-right text-sm" title={r.name}>
                {r.name}
              </td>
              {r.counts.map((c, i) => (
                <td
                  key={months[i]}
                  className="h-7 rounded"
                  style={{
                    background: c === 0 ? "var(--muted)" : "var(--primary)",
                    opacity: c === 0 ? 1 : 0.2 + (c / max) * 0.8,
                  }}
                  {...bind(
                    <>
                      <b>{r.name}</b>
                      <br />
                      {monthLong(months[i])}: {c} ta yozuv
                    </>,
                  )}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- scatter ---------- */

function Scatter({ dots, bind, go }: { dots: Insights["scatter"]; bind: ReturnType<typeof useTip>["bind"]; go: Go }) {
  if (dots.length === 0) return <Empty>Hali AI tahlil qilingan safar yo&apos;q</Empty>;
  const W = 560, H = 260, L = 44, R = 14, T = 12, B = 36;
  const X = (v: number) => L + (v / 100) * (W - L - R);
  const Y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const maxAg = Math.max(1, ...dots.map((d) => d.agreements));
  return (
    <div className="p-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={Y(g)} y2={Y(g)} className="stroke-border" />
            <text x={L - 6} y={Y(g) + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">
              {g}%
            </text>
            <text x={X(g)} y={H - 18} textAnchor="middle" className="fill-muted-foreground text-[11px]">
              {g}
            </text>
          </g>
        ))}
        <text x={(W + L) / 2} y={H - 2} textAnchor="middle" className="fill-muted-foreground text-[11px]">
          AI moslik bahosi
        </text>
        {dots.map((d) => (
          <g key={d.planId} role="link" className="cursor-pointer" onClick={() => go(`/plans/${d.planId}`)}>
            <circle
              cx={X(d.score)}
              cy={Y(d.progress)}
              r={5 + (d.agreements / maxAg) * 9}
              fill="var(--primary)"
              fillOpacity={0.55}
              stroke="var(--card)"
              strokeWidth={2}
              {...bind(
                <>
                  <b>{d.title}</b>
                  <br />
                  AI bahosi: {d.score}
                  <br />
                  Kelishuvlar o&apos;rtacha progressi: {d.progress}%
                  <br />
                  Kelishuvlar: {d.agreements} ta
                </>,
              )}
            />
          </g>
        ))}
      </svg>
    </div>
  );
}

/* ---------- section ---------- */

export function DashboardInsights() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["dashboard-insights"],
    queryFn: () => api<Insights>("/dashboard/insights"),
    refetchInterval: 5 * 60_000,
  });
  const [cloud, setCloud] = useState<(typeof CLOUD_TABS)[number]["key"]>("goals");
  const { bind, node, setTip } = useTip();
  const router = useRouter();
  const go: Go = (href) => {
    setTip(null);
    router.push(href);
  };

  if (isLoading) return <Spinner label="Vizual tahlil yuklanmoqda..." />;
  if (error || !data) return <ErrorBox error={error} />;

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Vizual tahlil</h2>
        <p className="text-sm text-muted-foreground">Sizga ko&apos;rinadigan safarlar va kelishuvlar bo&apos;yicha. Grafikning istalgan qismini bossangiz, tegishli ro&apos;yxat ochiladi</p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[7fr_5fr]">
        <Card>
          <CardHeader
            title="Asosiy mavzular"
            icon="cloud"
            description="Qaysi so'z ko'p uchrasa, shuncha katta"
            actions={CLOUD_TABS.map((t) => (
              <Chip key={t.key} active={cloud === t.key} onClick={() => setCloud(t.key)}>
                {t.label}
              </Chip>
            ))}
          />
          <div className="p-4">
            <WordCloud
              words={data.words[cloud]}
              bind={bind}
              go={go}
              hrefFor={(w) => (cloud === "goals" ? listHref("/plans", { q: w.text }) : listHref("/agreements", { q: w.text }))}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Kelishuvlar holati" icon="donut_large" description="Jami kelishuvlar ichidagi ulush" />
          <Donut data={data.agreementsByStatus} bind={bind} go={go} />
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[8fr_4fr]">
        <Card>
          <CardHeader
            title="O'zlashtirilgan mablag'"
            icon="trending_up"
            description="Yig'ma hisobda, so'nggi 12 oy — har valyuta alohida"
          />
          <AbsorptionChart series={data.absorption} setTip={setTip} />
        </Card>
        <Card>
          <CardHeader title="Safarlar oqimi" icon="filter_alt" description="Qaysi bosqichgacha yetib keldi" />
          <Funnel steps={data.funnel} bind={bind} go={go} />
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[7fr_5fr]">
        <Card>
          <CardHeader title="Tashkilotlar kesimida rejalar natijasi" icon="stacked_bar_chart" />
          <DepartmentBars rows={data.departments} bind={bind} go={go} />
        </Card>
        <Card>
          <CardHeader title="Hamkor davlatlar" icon="public" description="Kelishuvlar soni bo'yicha" />
          <CountryBars rows={data.countries} bind={bind} go={go} />
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Monitoring faolligi"
          icon="calendar_month"
          description="Tashkilot × oy: kiritilgan monitoring yozuvlari (to'qroq — faolroq)"
        />
        <Heatmap months={data.months} rows={data.heatmap} bind={bind} go={go} />
      </Card>

      <Card>
        <CardHeader
          title="AI baho va kelishuvlar progressi"
          icon="scatter_plot"
          description="Har nuqta — bitta safar; kattaligi — kelishuvlar soni. Bosib safarni oching"
        />
        <Scatter dots={data.scatter} bind={bind} go={go} />
      </Card>
      {node}
    </section>
  );
}
