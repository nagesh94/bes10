import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CircleCheck,
  Clock,
  FilePlus2,
  Flag,
  FolderKanban,
  Leaf,
  Sun,
  UserPlus,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { db } from "@/lib/db";
import {
  batteryBanks,
  contacts,
  financeApplications,
  flags as flagsTable,
  installations,
  paymentPlans,
  projects,
  stageHistory,
  subsidies,
  user,
} from "@/lib/db/schema";
import { inLiveProject, inWorkingProject, isWorking, notDeleted } from "@/lib/projects/live";
import { BarRow, Line, Panel, n, seriesColor } from "@/components/dashboard/fleet";
import { Chip, Empty, GrowthChart, Kpi, PanelHead, Ring, StackBar, TrendBars } from "@/components/dashboard/ops";
import { MonthlyBars, type Series } from "@/components/finance/charts";
import { compact, inr, loadLedger } from "@/lib/finance/ledger";
import { STAGES } from "@/lib/workflow/stages";
import { PortalDeadlines } from "@/components/dashboard/portal-deadlines";
import { can, canSeeMoney, isOnly } from "@/lib/rbac/permissions";
import { getActor, getCurrentUser } from "@/lib/session";

/**
 * The dashboard: where the business is today.
 *
 * Open to admins and executives, who can already read every project — so
 * naming a customer here reveals nothing the projects list does not. Money
 * is the one boundary: the collections panel and the money tiles are drawn
 * only for an actor who may see money, and the ledger is not even loaded
 * otherwise.
 *
 * Every read runs in one `Promise.all`: the database is a round trip away
 * and the page waits on the slowest query, not the sum of them.
 */

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("dashboard") };
}

/** Madhya Pradesh sits at roughly 4.2 kWh per kWp per day over the year. */
const YIELD_KWH_PER_KWP_DAY = 4.2;
/** CEA's grid emission factor, tonnes of CO₂ per MWh displaced. */
const GRID_CO2_T_PER_MWH = 0.71;
/** A project sitting in one stage longer than this is called out. */
const STUCK_DAYS = 14;
const DAY_MS = 86_400_000;

const num = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const titleCase = (value: string) => value.replace(/\b[a-z]/g, (c) => c.toUpperCase());

const FLAG_TONE: Record<string, string> = {
  NAME_MISMATCH: "var(--data-1)",
  LOAD_ENHANCEMENT: "var(--data-2)",
  DCR_SERIAL_MISMATCH: "var(--data-3)",
};

/** Same colours as the finance page, so a mode reads the same everywhere. */
const MODE_KEYS: Array<[string, string]> = [
  ["NEFT", "var(--data-1)"],
  ["LOAN_DISBURSAL_PSS1", "var(--data-2)"],
  ["CASH", "var(--data-3)"],
  ["CHEQUE", "var(--data-4)"],
  ["UPI", "var(--data-5)"],
  ["LOAN_DISBURSAL_PSS2", "var(--data-6)"],
  ["LOAN_DISBURSAL", "var(--data-rest)"],
];

const LEAD_STATUS_ORDER = ["NEW", "CONTACTED", "SURVEY_DONE", "READY_TO_CONVERT", "LOST"] as const;
const LEAD_STATUS_COLOR: Record<string, string> = {
  NEW: "var(--data-1)",
  CONTACTED: "var(--data-2)",
  SURVEY_DONE: "var(--data-3)",
  READY_TO_CONVERT: "var(--green)",
  LOST: "var(--data-rest)",
};

export default async function DashboardPage() {
  const [actor, me, t, d, tl, te] = await Promise.all([
    getActor(),
    getCurrentUser(),
    getTranslations(),
    getTranslations("dashboard"),
    getTranslations("labels"),
    getTranslations("enums"),
  ]);
  if (!actor) return null;

  // A channel partner sees their own referrals and nothing else; an
  // installer's jobs are the whole app for them. A hidden link is not a
  // permission, so both are turned away here too.
  if (isOnly(actor, "PARTNER")) notFound();
  if (isOnly(actor, "INSTALLER")) redirect("/installer");

  const showMoney = canSeeMoney(actor.roles);
  const MODE_SERIES: Series[] = MODE_KEYS.map(([key, color]) => ({
    key,
    label: te(`paymentModeReceived.${key}`),
    color,
  }));
  const canLead = can(actor, "lead.write");
  const canQuote = can(actor, "quotation.write");

  const [
    projectRows,
    openFlags,
    flagTotals,
    hwRows,
    batteryRow,
    recent,
    ledger,
    allFlags,
    history,
    loanRows,
    planRows,
    subsidyRows,
  ] = await Promise.all([
    db
      .select({
        id: projects.id,
        code: projects.code,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        lifecycle: projects.lifecycleStage,
        stage: projects.pipelineStage,
        stageEnteredAt: projects.stageEnteredAt,
        leadStatus: projects.leadStatus,
        leadSource: projects.leadSource,
        createdAt: projects.createdAt,
        closedAt: projects.closedAt,
        archivedAt: projects.archivedAt,
      })
      .from(projects)
      .innerJoin(contacts, eq(contacts.id, projects.contactId))
      .where(notDeleted()),
    db
      .select({
        id: flagsTable.id,
        type: flagsTable.type,
        status: flagsTable.status,
        detectedAt: flagsTable.detectedAt,
        projectId: projects.id,
        code: projects.code,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
      })
      .from(flagsTable)
      .innerJoin(projects, eq(projects.id, flagsTable.projectId))
      .innerJoin(contacts, eq(contacts.id, projects.contactId))
      .where(and(inArray(flagsTable.status, ["OPEN", "IN_PROGRESS"]), isWorking()))
      .orderBy(flagsTable.detectedAt),
    db
      .select({ status: flagsTable.status, c: sql<number>`count(*)::int` })
      .from(flagsTable)
      .where(inLiveProject(flagsTable.projectId))
      .groupBy(flagsTable.status),
    db
      .select({
        installationDate: installations.installationDate,
        panelCompany: installations.panelCompany,
        panelWattPeak: installations.panelWattPeak,
        totalPanels: installations.totalPanels,
        totalCapacityKw: installations.totalCapacityKw,
        inverterManufacturer: installations.inverterManufacturer,
        inverterCapacityKw: installations.inverterCapacityKw,
        inverterCount: installations.inverterCount,
        isHybrid: installations.isHybrid,
      })
      .from(installations)
      .where(inLiveProject(installations.projectId)),
    db.select({ c: sql<number>`count(*)::int` }).from(batteryBanks).where(inLiveProject(batteryBanks.projectId)),
    db
      .select({
        id: stageHistory.id,
        projectId: stageHistory.projectId,
        fromStage: stageHistory.fromStage,
        toStage: stageHistory.toStage,
        at: stageHistory.at,
        override: stageHistory.overrideReason,
        code: projects.code,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        actor: user.name,
      })
      .from(stageHistory)
      .innerJoin(projects, eq(projects.id, stageHistory.projectId))
      .innerJoin(contacts, eq(contacts.id, projects.contactId))
      .leftJoin(user, eq(user.id, stageHistory.actorId))
      .where(notDeleted())
      .orderBy(desc(stageHistory.at))
      .limit(10),
    showMoney ? loadLedger() : Promise.resolve(null),
    db
      .select({
        type: flagsTable.type,
        status: flagsTable.status,
        detectedAt: flagsTable.detectedAt,
        resolvedAt: flagsTable.resolvedAt,
      })
      .from(flagsTable)
      .where(inLiveProject(flagsTable.projectId)),
    db
      .select({ projectId: stageHistory.projectId, toStage: stageHistory.toStage, at: stageHistory.at })
      .from(stageHistory)
      .where(inLiveProject(stageHistory.projectId))
      .orderBy(stageHistory.projectId, stageHistory.at),
    // Loan status and payment mode are workflow facts, not amounts — the
    // projects list already shows both to executives.
    db
      .select({ status: financeApplications.status })
      .from(financeApplications)
      .where(inWorkingProject(financeApplications.projectId)),
    db.select({ mode: paymentPlans.mode }).from(paymentPlans).where(inWorkingProject(paymentPlans.projectId)),
    // The subsidy lives with the money: admins only.
    showMoney
      ? db.select({ status: subsidies.status }).from(subsidies).where(inLiveProject(subsidies.projectId))
      : Promise.resolve([]),
  ]);

  const now = Date.now();
  const nameOf = (r: { firstName: string; lastName: string | null }) =>
    [r.firstName, r.lastName].filter(Boolean).join(" ");
  const daysSince = (date: Date | string | null) =>
    date ? Math.max(Math.floor((now - new Date(date).getTime()) / DAY_MS), 0) : 0;
  const ago = (date: Date | string) => {
    const days = daysSince(date);
    if (days === 0) return d("today");
    return d("daysAgo", { count: days });
  };
  const stageTitle = (no: number) => {
    const key = STAGES[no - 1]?.key;
    return key ? tl(`stageTitles.${key}`) : String(no);
  };

  // ── Projects ───────────────────────────────────────────────────────────
  const lost = (r: (typeof projectRows)[number]) => r.lifecycle === "LEAD" && r.leadStatus === "LOST";
  // Archived jobs are off the working figures, but stay in the history ones
  // below (closed, converted, new this month) — that work still happened.
  const active = projectRows.filter((r) => !r.closedAt && !r.archivedAt && !lost(r));
  const leads = projectRows.filter((r) => r.lifecycle === "LEAD" && !r.archivedAt);
  const openLeads = leads.filter((r) => r.leadStatus !== "LOST");
  const inPipeline = active.filter((r) => r.lifecycle !== "LEAD");
  const closed = projectRows.filter((r) => r.closedAt);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const newThisMonth = projectRows.filter((r) => new Date(r.createdAt) >= monthStart).length;
  const converted = projectRows.filter((r) => r.lifecycle !== "LEAD").length;
  const conversion = projectRows.length > 0 ? Math.round((converted / projectRows.length) * 100) : 0;

  const stuckList = inPipeline
    .map((r) => ({ ...r, days: daysSince(r.stageEnteredAt) }))
    .filter((r) => r.days >= STUCK_DAYS)
    .sort((a, b) => b.days - a.days);

  // ── How long each stage takes ──────────────────────────────────────────
  // A stage's duration is the gap between entering it and the next move.
  // The current stage of a live project counts up to today, so a stage
  // where work is sitting right now still shows up as slow.
  const stageDays = new Map<number, number[]>();
  const pushDays = (stage: number, days: number) => {
    const list = stageDays.get(stage) ?? [];
    list.push(days);
    stageDays.set(stage, list);
  };
  for (let i = 0; i < history.length; i += 1) {
    const h = history[i]!;
    const next = history[i + 1];
    if (next && next.projectId === h.projectId) {
      pushDays(h.toStage, (new Date(next.at).getTime() - new Date(h.at).getTime()) / DAY_MS);
    }
  }
  for (const r of inPipeline) pushDays(r.stage, daysSince(r.stageEnteredAt));
  const stageSpeed = STAGES.map((s) => {
    const list = stageDays.get(s.no) ?? [];
    const avg = list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
    return { no: s.no, title: stageTitle(s.no), avg, samples: list.length };
  });
  const slowest = Math.max(...stageSpeed.map((s) => s.avg), 1);
  const startToClose = closed
    .map((r) => (new Date(r.closedAt!).getTime() - new Date(r.createdAt).getTime()) / DAY_MS)
    .filter((v) => v >= 0);
  const avgCycle = startToClose.length ? startToClose.reduce((a, b) => a + b, 0) / startToClose.length : 0;

  // ── Lifecycle, payment mode, loans, subsidy ────────────────────────────
  const lifecycleSlices = (["LEAD", "PROSPECT", "CUSTOMER"] as const).map((l, i) => ({
    key: l,
    label: te(`lifecyclePlural.${l}`),
    value: active.filter((r) => r.lifecycle === l).length,
    color: ["var(--data-1)", "var(--data-2)", "var(--green)"][i]!,
    href: l === "PROSPECT" ? undefined : `/projects?lifecycle=${l}`,
  }));
  const modeSlices = (["CASH", "FINANCE", "SPLIT"] as const).map((m, i) => ({
    key: m,
    label: te(`payMode.${m}`),
    value: planRows.filter((p) => p.mode === m).length,
    color: seriesColor(i),
    href: `/projects?pay=${m}`,
  }));
  const LOAN_ORDER = ["NOT_APPLIED", "APPLIED", "SANCTIONED", "DISBURSED", "REJECTED"] as const;
  const LOAN_COLOR = ["var(--data-rest)", "var(--data-1)", "var(--gold)", "var(--green)", "var(--red-text)"];
  const loanParts = LOAN_ORDER.map((s, i) => ({
    key: s,
    label: te(`financeStatus.${s}`),
    value: loanRows.filter((l) => l.status === s).length,
    color: LOAN_COLOR[i]!,
  }));
  const SUBSIDY_ORDER = ["NOT_APPLIED", "APPLIED", "APPROVED", "RECEIVED"] as const;
  const subsidyParts = SUBSIDY_ORDER.map((s, i) => ({
    key: s,
    label: te(`subsidyStatus.${s}`),
    value: subsidyRows.filter((r) => r.status === s).length,
    color: ["var(--data-rest)", "var(--data-1)", "var(--gold)", "var(--green)"][i]!,
  }));

  // ── Leads ──────────────────────────────────────────────────────────────
  const leadParts = LEAD_STATUS_ORDER.map((status) => ({
    key: status,
    label: te(`leadStatus.${status}`),
    value: leads.filter((r) => r.leadStatus === status).length,
    color: LEAD_STATUS_COLOR[status]!,
  }));
  const sources = new Map<string, number>();
  for (const r of projectRows) {
    const key = (r.leadSource ?? "").trim().toUpperCase() || "OTHER";
    sources.set(key, (sources.get(key) ?? 0) + 1);
  }
  const sourceRows = [...sources.entries()]
    .map(([key, value]) => ({
      key,
      label: te.has(`leadSource.${key}`) ? te(`leadSource.${key}`) : titleCase(key.toLowerCase().replace(/_/g, " ")),
      value,
    }))
    .sort((a, b) => b.value - a.value);

  // ── Flags ──────────────────────────────────────────────────────────────
  const flagCount = (s: string) => flagTotals.find((f) => f.status === s)?.c ?? 0;
  const flagsOpen = openFlags.length;
  const flagsClosed = flagCount("RESOLVED") + flagCount("WAIVED");
  const flagsByType = (["NAME_MISMATCH", "LOAD_ENHANCEMENT", "DCR_SERIAL_MISMATCH"] as const).map((type) => ({
    key: type,
    label: tl(`flags.${type}`),
    value: openFlags.filter((f) => f.type === type).length,
    color: FLAG_TONE[type]!,
  }));
  const flaggedProjects = new Set(openFlags.map((f) => f.projectId)).size;

  // ── Hardware ───────────────────────────────────────────────────────────
  const kwOf = (r: (typeof hwRows)[number]) =>
    num(r.totalCapacityKw) || (num(r.totalPanels) * num(r.panelWattPeak)) / 1000;
  const modules = hwRows.reduce((s, r) => s + num(r.totalPanels), 0);
  const dcKw = hwRows.reduce((s, r) => s + kwOf(r), 0);
  const acKw = hwRows.reduce((s, r) => s + num(r.inverterCapacityKw) * Math.max(num(r.inverterCount), 1), 0);
  const inverterUnits = hwRows.reduce(
    (s, r) => s + Math.max(num(r.inverterCount), r.inverterManufacturer ? 1 : 0),
    0,
  );
  const dailyKwh = dcKw * YIELD_KWH_PER_KWP_DAY;
  const co2 = ((dailyKwh * 365) / 1000) * GRID_CO2_T_PER_MWH;
  const makes = new Map<string, { label: string; modules: number; kw: number }>();
  for (const r of hwRows) {
    const raw = (r.panelCompany ?? "").trim().replace(/\s+/g, " ");
    const key = raw.toLowerCase() || "—";
    const entry = makes.get(key) ?? { label: raw ? titleCase(raw) : d("notRecorded"), modules: 0, kw: 0 };
    entry.modules += num(r.totalPanels);
    entry.kw += kwOf(r);
    makes.set(key, entry);
  }
  const byMake = [...makes.values()].filter((m) => m.modules > 0).sort((a, b) => b.modules - a.modules).slice(0, 5);

  // ── Six months of activity ─────────────────────────────────────────────
  const MONTH = new Intl.DateTimeFormat("en-IN", { month: "short" });
  const months = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(monthStart);
    date.setMonth(date.getMonth() - (5 - i));
    return { key: `${date.getFullYear()}-${date.getMonth()}`, label: MONTH.format(date), values: [0, 0, 0] };
  });
  const bump = (date: Date | string | null, slot: number) => {
    if (!date) return;
    const dt = new Date(date);
    const m = months.find((x) => x.key === `${dt.getFullYear()}-${dt.getMonth()}`);
    if (m) m.values[slot]! += 1;
  };
  for (const r of projectRows) {
    bump(r.createdAt, 0);
    bump(r.closedAt, 2);
  }
  for (const r of hwRows) bump(r.installationDate, 1);

  // ── Flags over time ────────────────────────────────────────────────────
  const flagMonths = months.map((m) => ({ key: m.key, label: m.label, values: [0, 0] }));
  const bumpFlag = (date: Date | string | null, slot: number) => {
    if (!date) return;
    const dt = new Date(date);
    const m = flagMonths.find((x) => x.key === `${dt.getFullYear()}-${dt.getMonth()}`);
    if (m) m.values[slot]! += 1;
  };
  const resolveDays: number[] = [];
  for (const f of allFlags) {
    bumpFlag(f.detectedAt, 0);
    if (f.resolvedAt && (f.status === "RESOLVED" || f.status === "WAIVED")) {
      bumpFlag(f.resolvedAt, 1);
      resolveDays.push((new Date(f.resolvedAt).getTime() - new Date(f.detectedAt).getTime()) / DAY_MS);
    }
  }
  const avgResolve = resolveDays.length ? resolveDays.reduce((a, b) => a + b, 0) / resolveDays.length : 0;
  const oldestOpen = openFlags.length ? daysSince(openFlags[0]!.detectedAt) : 0;
  const flagStatusSlices = [
    { key: "OPEN", color: "var(--red-text)" },
    { key: "IN_PROGRESS", color: "var(--gold)" },
    { key: "RESOLVED", color: "var(--green)" },
    { key: "WAIVED", color: "var(--data-rest)" },
  ].map((s) => ({ ...s, label: te(`flagStatus.${s.key}`), value: flagCount(s.key) }));

  // ── Capacity growth, twelve months ─────────────────────────────────────
  const year = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(monthStart);
    date.setMonth(date.getMonth() - (11 - i));
    return { key: `${date.getFullYear()}-${date.getMonth()}`, date, label: MONTH.format(date), step: 0, total: 0 };
  });
  let before = 0;
  for (const r of hwRows) {
    if (!r.installationDate) continue;
    const dt = new Date(r.installationDate);
    const slot = year.find((y) => y.key === `${dt.getFullYear()}-${dt.getMonth()}`);
    if (slot) slot.step += kwOf(r);
    else if (dt < year[0]!.date) before += kwOf(r);
  }
  let running = before;
  for (const y of year) {
    running += y.step;
    y.total = running;
  }
  const addedThisYear = year.reduce((s, y) => s + y.step, 0);

  // ── Plant sizes ────────────────────────────────────────────────────────
  const BANDS = [
    { key: "lt3", label: "< 3 kW", test: (kw: number) => kw < 3 },
    { key: "3to5", label: "3 – 5 kW", test: (kw: number) => kw >= 3 && kw < 5 },
    { key: "5to10", label: "5 – 10 kW", test: (kw: number) => kw >= 5 && kw < 10 },
    { key: "10plus", label: "10 kW +", test: (kw: number) => kw >= 10 },
  ];
  const sized = hwRows.map(kwOf).filter((kw) => kw > 0);
  const bands = BANDS.map((b) => ({ ...b, value: sized.filter(b.test).length }));
  const avgPlant = sized.length ? sized.reduce((a, b) => a + b, 0) / sized.length : 0;

  // ── Money (admin only) ─────────────────────────────────────────────────
  const money = ledger
    ? (() => {
        const value = ledger.rows.reduce((s, r) => s + r.value + r.given, 0);
        const received = ledger.rows.reduce((s, r) => s + r.received, 0);
        const outstanding = ledger.rows.reduce((s, r) => s + Math.max(r.outstanding, 0), 0);
        const monthIso = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, "0")}`;
        const thisMonth = ledger.payments
          .filter((p) => p.receivedOn.startsWith(monthIso))
          .reduce((s, p) => s + p.amount, 0);
        const topDue = [...ledger.rows]
          .filter((r) => r.outstanding > 0)
          .sort((a, b) => b.outstanding - a.outstanding)
          .slice(0, 5);
        const loansPending = ledger.rows.filter(
          (r) => r.loanStatus === "APPLIED" || r.loanStatus === "SANCTIONED",
        ).length;
        const byMonth = months.map((m) => {
          const [y, mo] = m.key.split("-").map(Number) as [number, number];
          const iso = `${y}-${String(mo + 1).padStart(2, "0")}`;
          const values: Record<string, number> = Object.fromEntries(MODE_SERIES.map((s) => [s.key, 0]));
          let count = 0;
          for (const p of ledger.payments) {
            if (!p.receivedOn.startsWith(iso)) continue;
            values[p.mode] = (values[p.mode] ?? 0) + p.amount;
            count += 1;
          }
          return { key: m.key, label: m.label, values, count };
        });
        const discount = ledger.rows.reduce((s, r) => s + Math.max(r.discount, 0), 0);
        return { value, received, outstanding, thisMonth, topDue, loansPending, byMonth, discount };
      })()
    : null;

  const firstName = (me?.name ?? "").split(" ")[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? d("goodMorning") : hour < 17 ? d("goodAfternoon") : d("goodEvening");
  const today = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" }).format(new Date());

  const action =
    "inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-[13.5px] font-semibold text-[var(--ink)] no-underline hover:border-[var(--orange-border)]";

  return (
    <main className="mx-auto max-w-[1280px] px-4 pt-6 pb-16 md:px-6">
      {/* ── Heading and quick actions ── */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-[13px] font-medium text-[var(--muted)]">{today}</p>
          <h1 className="text-[27px] font-extrabold">
            {firstName ? d("greetingName", { greeting, name: firstName }) : t("nav.dashboard")}
          </h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--muted)]">
            {d("summaryLine", { active: active.length, flags: flagsOpen, stuck: stuckList.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canLead ? (
            <Link href="/leads/new" className={`${action} border-transparent bg-[var(--orange)] text-[var(--orange-ink)]`}>
              <UserPlus size={16} aria-hidden /> {d("newLead")}
            </Link>
          ) : null}
          {canQuote ? (
            <Link href="/quotations/new" className={action}>
              <FilePlus2 size={16} aria-hidden /> {d("newQuotation")}
            </Link>
          ) : null}
          <Link href="/projects" className={action}>
            <FolderKanban size={16} aria-hidden /> {d("allProjects")}
          </Link>
        </div>
      </div>

      {/* ── Headline figures ── */}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi
          href="/projects"
          icon={FolderKanban}
          tone="navy"
          label={d("kpiActive")}
          value={n(inPipeline.length)}
          hint={d("kpiActiveHint", { count: closed.length })}
        />
        <Kpi
          href="/leads"
          icon={Users}
          tone="amber"
          label={d("kpiLeads")}
          value={n(openLeads.length)}
          hint={d("kpiLeadsHint", { count: newThisMonth })}
        />
        <Kpi
          href="#flags"
          icon={Flag}
          tone={flagsOpen > 0 ? "red" : "green"}
          label={d("kpiFlags")}
          value={n(flagsOpen)}
          hint={d("kpiFlagsHint", { count: flaggedProjects })}
        />
        <Kpi
          href="#stuck"
          icon={Clock}
          tone={stuckList.length > 0 ? "amber" : "green"}
          label={d("kpiStuck")}
          value={n(stuckList.length)}
          hint={d("kpiStuckHint", { days: STUCK_DAYS })}
        />
        {money ? (
          <>
            <Kpi
              href="/finance"
              icon={Banknote}
              tone="green"
              label={d("kpiCollected")}
              value={compact(money.thisMonth)}
              unit="₹"
              hint={d("kpiCollectedHint", { total: compact(money.received) })}
            />
            <Kpi
              href="/finance"
              icon={Wallet}
              tone="red"
              label={d("kpiOutstanding")}
              value={compact(money.outstanding)}
              unit="₹"
              hint={d("kpiOutstandingHint", { count: money.loansPending })}
            />
          </>
        ) : (
          <>
            <Kpi icon={Sun} tone="gold" label={d("kpiCapacity")} value={n(dcKw, 1)} unit="kWp" hint={d("kpiCapacityHint", { count: n(modules) })} />
            <Kpi icon={CircleCheck} tone="green" label={d("kpiConversion")} value={`${conversion}%`} hint={d("kpiConversionHint", { count: converted })} />
          </>
        )}
      </div>

      {/* ── 45-day portal installation deadlines ── */}
      <PortalDeadlines />

      {/* ── Activity and where every job stands ── */}
      <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHead title={d("trendTitle")} note={d("trendNote")} />
          <TrendBars
            months={months}
            series={[
              { label: d("trendLeads"), color: "var(--data-1)" },
              { label: d("trendInstalled"), color: "var(--gold)" },
              { label: d("trendClosed"), color: "var(--green)" },
            ]}
          />
        </Panel>
        <Panel>
          <PanelHead title={d("lifecycleTitle")} note={d("lifecycleNote")} href="/projects" linkLabel={d("openList")} />
          <Ring slices={lifecycleSlices} centerValue={n(active.length)} centerLabel={d("openJobs")} />
          <div className="grid grid-cols-3 border-t border-[var(--line-soft)]">
            {[
              { label: d("statClosed"), value: n(closed.length) },
              { label: d("statLost"), value: n(leads.filter((r) => r.leadStatus === "LOST").length) },
              { label: d("statCycle"), value: avgCycle > 0 ? d("days", { count: Math.round(avgCycle) }) : "—" },
            ].map((s) => (
              <div key={s.label} className="border-r border-[var(--line-soft)] px-4 py-3 last:border-r-0">
                <div className="num text-[17px] font-extrabold">{s.value}</div>
                <div className="text-[11.5px] leading-tight text-[var(--muted)]">{s.label}</div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      {/* ── Flags ── */}
      <div id="flags" className="mb-4 grid scroll-mt-20 gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHead title={d("flagsTitle")} note={d("flagsNote", { open: flagsOpen, closed: flagsClosed })} />
          <div className="border-b border-[var(--line-soft)] px-5 py-4">
            <StackBar parts={flagsByType} />
          </div>
          {openFlags.length === 0 ? (
            <Empty>{d("noFlags")}</Empty>
          ) : (
            <ul className="max-h-[420px] overflow-y-auto">
              {openFlags.slice(0, 15).map((f) => (
                <li key={f.id} className="border-b border-[var(--line-soft)] last:border-b-0">
                  <Link
                    href={`/projects/${f.projectId}/flags`}
                    className="flex items-center gap-3 px-5 py-3 text-inherit no-underline hover:bg-[var(--surface-2)]"
                  >
                    <AlertTriangle size={16} aria-hidden className="shrink-0" style={{ color: FLAG_TONE[f.type] }} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold">{nameOf(f)}</div>
                      <div className="truncate text-[12px] text-[var(--muted)]">
                        <span className="font-mono">{f.code}</span> · {tl(`flags.${f.type}`)}
                      </div>
                    </div>
                    <Chip tone={f.status === "IN_PROGRESS" ? "amber" : "red"}>{te(`flagStatus.${f.status}`)}</Chip>
                    <span className="num w-16 shrink-0 text-right text-[12px] text-[var(--muted-soft)]">{ago(f.detectedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel>
          <PanelHead title={d("flagHealth")} note={d("flagHealthNote")} />
          <div className="grid grid-cols-3 border-b border-[var(--line-soft)]">
            {[
              { label: d("flagAvgResolve"), value: resolveDays.length ? d("days", { count: Math.round(avgResolve) }) : "—" },
              { label: d("flagOldest"), value: openFlags.length ? d("days", { count: oldestOpen }) : "—" },
              { label: d("flagProjects"), value: n(flaggedProjects) },
            ].map((s) => (
              <div key={s.label} className="border-r border-[var(--line-soft)] px-4 py-3 last:border-r-0">
                <div className="num text-[17px] font-extrabold">{s.value}</div>
                <div className="text-[11.5px] leading-tight text-[var(--muted)]">{s.label}</div>
              </div>
            ))}
          </div>
          <Ring slices={flagStatusSlices} centerValue={n(allFlags.length)} centerLabel={d("flagsRaised")} />
          <div className="border-t border-[var(--line-soft)]">
            <TrendBars
              months={flagMonths}
              series={[
                { label: d("flagsRaisedMonth"), color: "var(--red-text)" },
                { label: d("flagsClosedMonth"), color: "var(--green)" },
              ]}
            />
          </div>
        </Panel>
      </div>

      {/* ── Where time goes ── */}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Panel>
          <div id="stuck" className="scroll-mt-20" />
          <PanelHead title={d("stuckTitle")} note={d("stuckNote", { days: STUCK_DAYS })} />
          {stuckList.length === 0 ? (
            <Empty>{d("noStuck")}</Empty>
          ) : (
            <ul className="max-h-[420px] overflow-y-auto">
              {stuckList.slice(0, 12).map((r) => (
                <li key={r.id} className="border-b border-[var(--line-soft)] last:border-b-0">
                  <Link
                    href={`/projects/${r.id}`}
                    className="flex items-center gap-3 px-5 py-3 text-inherit no-underline hover:bg-[var(--surface-2)]"
                  >
                    <span className="num grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--surface-sunken)] text-[13px] font-extrabold">
                      {r.stage}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold">{nameOf(r)}</div>
                      <div className="truncate text-[12px] text-[var(--muted)]">
                        <span className="font-mono">{r.code}</span> · {stageTitle(r.stage)}
                      </div>
                    </div>
                    <Chip tone={r.days >= STUCK_DAYS * 2 ? "red" : "amber"}>{d("days", { count: r.days })}</Chip>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel>
          <PanelHead title={d("speedTitle")} note={d("speedNote")} />
          <ul>
            {stageSpeed.map((s) => (
              <BarRow
                key={s.no}
                label={`${s.no}. ${s.title}`}
                share={s.avg / slowest}
                color={s.avg >= STUCK_DAYS ? "var(--red-text)" : s.avg >= STUCK_DAYS / 2 ? "var(--gold)" : "var(--green)"}
                primary={s.samples ? d("days", { count: Math.round(s.avg) }) : "—"}
              />
            ))}
          </ul>
        </Panel>
      </div>

      {/* ── Capacity ── */}
      <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHead title={d("growthTitle")} note={d("growthNote", { kw: n(addedThisYear, 1) })} />
          <GrowthChart points={year} unit="kWp" totalLabel={d("growthTotal")} stepLabel={d("growthStep")} />
        </Panel>
        <Panel>
          <PanelHead title={d("sizesTitle")} note={d("sizesNote", { kw: n(avgPlant, 1) })} />
          {sized.length === 0 ? (
            <Empty>{d("emptyHint")}</Empty>
          ) : (
            <ul>
              {bands.map((b, i) => (
                <BarRow
                  key={b.key}
                  label={b.label}
                  share={sized.length ? b.value / sized.length : 0}
                  color={seriesColor(i)}
                  primary={n(b.value)}
                  secondary={sized.length ? `${Math.round((b.value / sized.length) * 100)}%` : undefined}
                />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* ── Leads, payment mode and loans ── */}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHead title={d("leadsTitle")} note={d("leadsNote", { rate: conversion })} href="/leads" linkLabel={d("openList")} />
          <div className="border-b border-[var(--line-soft)] px-5 py-4">
            <StackBar parts={leadParts} />
          </div>
          <p className="px-5 pt-3 text-[12px] font-bold tracking-wide text-[var(--muted-soft)] uppercase">
            {d("sourcesTitle")}
          </p>
          <ul>
            {sourceRows.slice(0, 5).map((s, i) => (
              <BarRow
                key={s.key}
                label={s.label}
                share={projectRows.length > 0 ? s.value / projectRows.length : 0}
                color={seriesColor(i)}
                primary={n(s.value)}
              />
            ))}
          </ul>
        </Panel>

        <Panel>
          <PanelHead title={d("modeTitle")} note={d("modeNote")} />
          <Ring slices={modeSlices} centerValue={n(planRows.length)} centerLabel={d("plansSaved")} />
          <div className="border-t border-[var(--line-soft)] px-5 py-4">
            <p className="mb-3 text-[12px] font-bold tracking-wide text-[var(--muted-soft)] uppercase">{d("loanTitle")}</p>
            <StackBar parts={loanParts} />
          </div>
        </Panel>
      </div>

      {/* ── Money (admin only) ── */}
      {money ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Panel>
            <PanelHead title={d("collectMonthTitle")} note={d("collectMonthNote")} href="/finance" linkLabel={d("openFinance")} />
            <div className="px-5 pt-4 pb-5">
              <MonthlyBars months={money.byMonth} series={MODE_SERIES} />
            </div>
          </Panel>
          <Panel>
            <PanelHead title={d("moneyTitle")} note={d("moneyNote")} />
            <div className="px-5 pt-4 pb-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-medium text-[var(--muted)]">{d("collectedOf")}</span>
                <span className="num text-[13px] font-bold">
                  {inr(money.received)} / {inr(money.value)}
                </span>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[var(--data-track)]">
                <div
                  className="h-full rounded-full bg-[var(--green)]"
                  style={{ width: `${money.value > 0 ? Math.min((money.received / money.value) * 100, 100) : 0}%` }}
                />
              </div>
            </div>
            <Line label={d("discountGiven")} value={inr(money.discount)} />
            <div className="border-b border-[var(--line-soft)] px-5 py-4">
              <p className="mb-3 text-[12px] font-bold tracking-wide text-[var(--muted-soft)] uppercase">{d("subsidyTitle")}</p>
              <StackBar parts={subsidyParts} />
            </div>
            <p className="px-5 pt-3 text-[12px] font-bold tracking-wide text-[var(--muted-soft)] uppercase">{d("topDue")}</p>
            {money.topDue.length === 0 ? (
              <Empty>{d("nothingDue")}</Empty>
            ) : (
              <ul>
                {money.topDue.map((r) => (
                  <li key={r.projectId} className="border-b border-[var(--line-soft)] last:border-b-0">
                    <Link
                      href={`/projects/${r.projectId}/payments`}
                      className="flex items-center gap-3 px-5 py-2.5 text-inherit no-underline hover:bg-[var(--surface-2)]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-semibold">{r.customer}</div>
                        <div className="text-[12px] text-[var(--muted)]">
                          <span className="font-mono">{r.code}</span> · {Math.round(r.progress * 100)}%
                        </div>
                      </div>
                      <span className="num text-[14px] font-bold text-[var(--red-text)]">{inr(r.outstanding)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      ) : null}

      {/* ── Recent activity ── */}
      <Panel className="mb-4">
        <PanelHead title={d("recentTitle")} note={d("recentNote")} />
        {recent.length === 0 ? (
          <Empty>{d("noRecent")}</Empty>
        ) : (
          <ol className="grid md:grid-cols-2">
            {recent.map((h) => (
              <li key={h.id} className="border-b border-[var(--line-soft)] md:odd:border-r">
                <Link
                  href={`/projects/${h.projectId}`}
                  className="flex items-start gap-3 px-5 py-3 text-inherit no-underline hover:bg-[var(--surface-2)]"
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--orange-soft)] text-[var(--orange-text)]">
                    <ArrowRight size={14} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px]">
                      <span className="font-semibold">{nameOf(h)}</span>{" "}
                      <span className="text-[var(--muted)]">
                        {d("movedTo", { stage: `${h.toStage}. ${stageTitle(h.toStage)}` })}
                      </span>
                    </div>
                    <div className="truncate text-[12px] text-[var(--muted-soft)]">
                      <span className="font-mono">{h.code}</span>
                      {h.actor ? ` · ${h.actor}` : ""} · {ago(h.at)}
                    </div>
                  </div>
                  {h.override ? <Chip tone="amber">{d("override")}</Chip> : null}
                </Link>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      {/* ── Hardware on roofs ── */}
      <Panel>
        <PanelHead title={d("fleetTitle")} note={d("arraysOnRecord", { count: hwRows.length })} />
        <div className="grid gap-6 px-5 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              { icon: Sun, label: d("fleetDc"), value: n(dcKw, 1), unit: "kWp", tone: "text-[var(--gold-text)]" },
              { icon: Zap, label: d("inverterCapacity"), value: n(acKw, 1), unit: "kW", tone: "" },
              { icon: Leaf, label: d("co2PerYear"), value: n(co2), unit: "t", tone: "text-[var(--green-text)]" },
              { icon: Sun, label: d("modules"), value: n(modules), unit: "", tone: "" },
              { icon: Zap, label: d("inverters"), value: n(inverterUnits), unit: "", tone: "" },
              { icon: Zap, label: d("genPerDay"), value: n(dailyKwh), unit: "kWh", tone: "" },
            ].map((f) => (
              <div key={f.label} className="rounded-[10px] bg-[var(--surface-sunken)] px-3.5 py-3">
                <div className={`num text-[20px] leading-tight font-extrabold ${f.tone}`}>
                  {f.value}
                  {f.unit ? <span className="ml-1 text-[12px] font-bold text-[var(--muted)]">{f.unit}</span> : null}
                </div>
                <div className="mt-1 text-[12px] leading-tight text-[var(--muted)]">{f.label}</div>
              </div>
            ))}
          </div>
          <div>
            {byMake.length === 0 ? (
              <Empty>{d("emptyHint")}</Empty>
            ) : (
              <ul className="-mx-5">
                {byMake.map((m, i) => (
                  <BarRow
                    key={m.label}
                    label={m.label}
                    share={modules > 0 ? m.modules / modules : 0}
                    color={seriesColor(i)}
                    primary={n(m.modules)}
                    secondary={`${n(m.kw, 1)} kWp`}
                  />
                ))}
              </ul>
            )}
            <div className="mt-1">
              <Line label={d("batteryBanks")} value={n(batteryRow[0]?.c ?? 0)} />
              <Line label={d("hybrid")} value={n(hwRows.filter((r) => r.isHybrid).length)} />
            </div>
          </div>
        </div>
      </Panel>
    </main>
  );
}
