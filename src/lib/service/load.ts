import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  contacts,
  externalRefs,
  projects,
  rooftopDetails,
  servicePlans,
  serviceVisits,
  user,
  type ServiceChecklist,
} from "@/lib/db/schema";
import { inWorkingProject, isWorking } from "@/lib/projects/live";
import { assertCan, canSeeMoney } from "@/lib/rbac/permissions";
import { getActor } from "@/lib/session";
import {
  CYCLE_KINDS,
  DEFAULT_MAX_DAYS,
  DEFAULT_MIN_DAYS,
  DUE_RANK,
  FREE_YEARS,
  addYears,
  computeDue,
  toDay,
  todayIST,
  type Due,
  type VisitKind,
} from "./schedule";

/**
 * Everything the service pages read.
 *
 * Customers are few hundred at most and visits a few a day, so the board
 * reads all of them in three parallel queries and works the due dates out in
 * memory — one round trip to Neon instead of one per customer.
 *
 * Amounts are dropped here, not in the view, for anyone who may not see
 * money: an employee's payload never carries what the cleaner was paid.
 */

export interface ServiceVisitRow {
  id: string;
  projectId: string;
  kind: VisitKind;
  status: string;
  scheduledOn: string | null;
  doneOn: string | null;
  technicianUserId: string | null;
  technicianName: string | null;
  technicianPhone: string | null;
  isFree: boolean;
  customerCharge: number | null;
  customerPaymentMode: string | null;
  customerPaid: boolean;
  technicianPay: number | null;
  technicianPaymentMode: string | null;
  checklist: ServiceChecklist | null;
  inverterReadingKwh: number | null;
  outputBeforeKw: number | null;
  outputAfterKw: number | null;
  inverterError: string | null;
  issuesFound: string | null;
  actionTaken: string | null;
  followUpNeeded: boolean;
  feedbackRating: number | null;
  feedbackComment: string | null;
  skipReason: string | null;
  notes: string | null;
  /** The date that places it on the timeline: done, else booked. */
  date: string | null;
}

export interface ServicePlanView {
  active: boolean;
  cycleMinDays: number;
  cycleMaxDays: number;
  freeUntil: string | null;
  /** True when freeUntil is the 5-year default rather than set by hand. */
  freeUntilDefault: boolean;
  chargePerVisit: number | null;
  pausedUntil: string | null;
  pauseReason: string | null;
  notes: string | null;
}

export interface ServiceCustomer {
  projectId: string;
  code: string;
  name: string;
  phone: string;
  address: string | null;
  plantKw: string | null;
  commissionedOn: string | null;
  plan: ServicePlanView;
  due: Due;
  inFreePeriod: boolean;
  lastVisit: ServiceVisitRow | null;
  nextBooked: ServiceVisitRow | null;
  visitsDone: number;
  openFollowUps: number;
  avgRating: number | null;
}

const num = (v: string | null) => (v == null ? null : Number(v));
const day = (v: Date | string | null | undefined) =>
  v == null ? null : typeof v === "string" ? v.slice(0, 10) : toDay(v);

type VisitRecord = typeof serviceVisits.$inferSelect;

function shapeVisit(v: VisitRecord, money: boolean): ServiceVisitRow {
  return {
    id: v.id,
    projectId: v.projectId,
    kind: v.kind as VisitKind,
    status: v.status,
    scheduledOn: v.scheduledOn,
    doneOn: v.doneOn,
    technicianUserId: v.technicianUserId,
    technicianName: v.technicianName,
    technicianPhone: v.technicianPhone,
    isFree: v.isFree,
    customerCharge: money ? num(v.customerCharge) : null,
    customerPaymentMode: money ? v.customerPaymentMode : null,
    customerPaid: money ? v.customerPaid : false,
    technicianPay: money ? num(v.technicianPay) : null,
    technicianPaymentMode: money ? v.technicianPaymentMode : null,
    checklist: v.checklist ?? null,
    inverterReadingKwh: num(v.inverterReadingKwh),
    outputBeforeKw: num(v.outputBeforeKw),
    outputAfterKw: num(v.outputAfterKw),
    inverterError: v.inverterError,
    issuesFound: v.issuesFound,
    actionTaken: v.actionTaken,
    followUpNeeded: v.followUpNeeded,
    feedbackRating: v.feedbackRating,
    feedbackComment: v.feedbackComment,
    skipReason: v.skipReason,
    notes: v.notes,
    date: v.doneOn ?? v.scheduledOn,
  };
}

function planView(
  plan: typeof servicePlans.$inferSelect | undefined,
  commissionedOn: string | null,
  money: boolean,
): ServicePlanView {
  const defaultFree = commissionedOn ? addYears(commissionedOn, FREE_YEARS) : null;
  return {
    active: plan?.active ?? true,
    cycleMinDays: plan?.cycleMinDays ?? DEFAULT_MIN_DAYS,
    cycleMaxDays: plan?.cycleMaxDays ?? DEFAULT_MAX_DAYS,
    freeUntil: plan?.freeUntil ?? defaultFree,
    freeUntilDefault: !plan?.freeUntil,
    chargePerVisit: money ? num(plan?.chargePerVisit ?? null) : null,
    pausedUntil: plan?.pausedUntil ?? null,
    pauseReason: plan?.pauseReason ?? null,
    notes: plan?.notes ?? null,
  };
}

function buildCustomer(
  p: {
    projectId: string;
    code: string;
    firstName: string;
    lastName: string | null;
    phone: string;
    address: string | null;
    plantKw: string | null;
    commissioningDate: Date | null;
    commissioningCompletedAt: Date | null;
    exportStartedAt: Date | null;
  },
  plan: typeof servicePlans.$inferSelect | undefined,
  visits: ServiceVisitRow[],
  today: string,
  money: boolean,
): ServiceCustomer {
  const commissionedOn =
    day(p.commissioningDate) ?? day(p.commissioningCompletedAt) ?? day(p.exportStartedAt);
  const view = planView(plan, commissionedOn, money);

  const cycle = visits
    .filter((v) => (v.status === "DONE" || v.status === "SKIPPED") && CYCLE_KINDS.includes(v.kind) && v.date)
    .sort((a, b) => b.date!.localeCompare(a.date!));
  const done = visits
    .filter((v) => v.status === "DONE" && v.doneOn)
    .sort((a, b) => b.doneOn!.localeCompare(a.doneOn!));
  const booked = visits
    .filter((v) => v.status === "SCHEDULED" && v.scheduledOn)
    .sort((a, b) => a.scheduledOn!.localeCompare(b.scheduledOn!));
  const rated = done.filter((v) => v.feedbackRating);

  const due = computeDue({
    today,
    active: view.active,
    minDays: view.cycleMinDays,
    maxDays: view.cycleMaxDays,
    pausedUntil: view.pausedUntil,
    startDate: commissionedOn,
    lastCycleDate: cycle[0]?.date ?? null,
    scheduledOn: booked[0]?.scheduledOn ?? null,
  });

  return {
    projectId: p.projectId,
    code: p.code,
    name: [p.firstName, p.lastName].filter(Boolean).join(" "),
    phone: p.phone,
    address: p.address,
    plantKw: p.plantKw ? `${Number(p.plantKw)} kW` : null,
    commissionedOn,
    plan: view,
    due,
    inFreePeriod: !!view.freeUntil && today <= view.freeUntil,
    lastVisit: done[0] ?? null,
    nextBooked: booked[0] ?? null,
    visitsDone: done.length,
    openFollowUps: done.filter((v) => v.followUpNeeded).length,
    avgRating: rated.length ? rated.reduce((s, v) => s + v.feedbackRating!, 0) / rated.length : null,
  };
}

const customerColumns = {
  projectId: projects.id,
  code: projects.code,
  firstName: contacts.firstName,
  lastName: contacts.lastName,
  phone: contacts.phone,
  address: contacts.address,
  plantKw: rooftopDetails.plantKw,
  commissioningDate: externalRefs.commissioningDate,
  commissioningCompletedAt: externalRefs.commissioningCompletedAt,
  exportStartedAt: externalRefs.exportStartedAt,
};

/** The service board: every customer with their due state, and every visit. */
export async function loadServiceBoard() {
  const actor = await getActor();
  assertCan(actor, "service.read");
  const money = canSeeMoney(actor.roles);
  const today = todayIST();

  const [customers, plans, visitRecords] = await Promise.all([
    db
      .select(customerColumns)
      .from(projects)
      .innerJoin(contacts, eq(contacts.id, projects.contactId))
      .leftJoin(rooftopDetails, eq(rooftopDetails.projectId, projects.id))
      .leftJoin(externalRefs, eq(externalRefs.projectId, projects.id))
      .where(and(eq(projects.lifecycleStage, "CUSTOMER"), isWorking()))
      .orderBy(desc(projects.code)),
    db.select().from(servicePlans),
    db
      .select()
      .from(serviceVisits)
      .where(and(isNull(serviceVisits.deletedAt), inWorkingProject(serviceVisits.projectId)))
      .orderBy(desc(serviceVisits.createdAt)),
  ]);

  const visits = visitRecords.map((v) => shapeVisit(v, money));
  const planBy = new Map(plans.map((p) => [p.projectId, p]));
  const visitsBy = new Map<string, ServiceVisitRow[]>();
  for (const v of visits) {
    const list = visitsBy.get(v.projectId) ?? [];
    list.push(v);
    visitsBy.set(v.projectId, list);
  }

  const list = customers
    .map((c) => buildCustomer(c, planBy.get(c.projectId), visitsBy.get(c.projectId) ?? [], today, money))
    .sort(
      (a, b) =>
        DUE_RANK[a.due.state] - DUE_RANK[b.due.state] ||
        (a.due.dueBy ?? a.nextBooked?.scheduledOn ?? "9").localeCompare(b.due.dueBy ?? b.nextBooked?.scheduledOn ?? "9"),
    );

  const nameBy = new Map(list.map((c) => [c.projectId, { code: c.code, name: c.name }]));
  return { today, money, customers: list, visits, nameBy };
}

export type ServiceBoard = Awaited<ReturnType<typeof loadServiceBoard>>;

/** One customer's service page. Null when the project does not exist. */
export async function loadCustomerService(projectId: string) {
  const actor = await getActor();
  assertCan(actor, "service.read");
  const money = canSeeMoney(actor.roles);
  const today = todayIST();

  const [[row], [plan], visitRecords] = await Promise.all([
    db
      .select({ ...customerColumns, lifecycleStage: projects.lifecycleStage })
      .from(projects)
      .innerJoin(contacts, eq(contacts.id, projects.contactId))
      .leftJoin(rooftopDetails, eq(rooftopDetails.projectId, projects.id))
      .leftJoin(externalRefs, eq(externalRefs.projectId, projects.id))
      .where(eq(projects.id, projectId))
      .limit(1),
    db.select().from(servicePlans).where(eq(servicePlans.projectId, projectId)).limit(1),
    db
      .select()
      .from(serviceVisits)
      .where(and(eq(serviceVisits.projectId, projectId), isNull(serviceVisits.deletedAt))),
  ]);
  if (!row) return null;

  const visits = visitRecords
    .map((v) => shapeVisit(v, money))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const customer = buildCustomer(row, plan, visits, today, money);
  return { today, money, customer, visits, lifecycleStage: row.lifecycleStage };
}

/** Who can be sent: every active staff account. Outside cleaners are typed. */
export async function loadTechnicians() {
  const actor = await getActor();
  assertCan(actor, "service.write");
  const rows = await db
    .select({ id: user.id, name: user.name, phone: user.phone, roles: user.roles })
    .from(user)
    .where(eq(user.active, true))
    .orderBy(asc(user.name));
  return rows
    .filter((r) => !r.roles?.length || r.roles.some((x) => x !== "PARTNER"))
    .map((r) => ({ id: r.id, name: r.name, phone: r.phone ?? null }));
}

export type Technician = Awaited<ReturnType<typeof loadTechnicians>>[number];

/** Names typed before for outside cleaners, so the next one is a pick, not a retype. */
export async function loadPastTechnicianNames(projectIds?: string[]) {
  const rows = await db
    .selectDistinct({ name: serviceVisits.technicianName, phone: serviceVisits.technicianPhone })
    .from(serviceVisits)
    .where(
      and(
        isNull(serviceVisits.technicianUserId),
        isNull(serviceVisits.deletedAt),
        projectIds?.length ? inArray(serviceVisits.projectId, projectIds) : undefined,
      ),
    );
  const seen = new Map<string, string | null>();
  for (const r of rows) if (r.name && !seen.has(r.name)) seen.set(r.name, r.phone);
  return [...seen.entries()].map(([name, phone]) => ({ name, phone }));
}
