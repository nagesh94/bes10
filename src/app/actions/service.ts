"use server";

import { and, eq, ilike, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { writeAudit } from "@/lib/admin/write-audit";
import { db } from "@/lib/db";
import {
  expenseCategories,
  expenses,
  projects,
  servicePlans,
  serviceVisits,
  user,
  type ServiceChecklist,
} from "@/lib/db/schema";
import { PAID_OUT_MODES, type PaidOutMode } from "@/lib/payments/schedule";
import { newId } from "@/lib/projects/code";
import { assertCan, canSeeMoney } from "@/lib/rbac/permissions";
import { getActor } from "@/lib/session";
import {
  CHECKLIST_ITEMS,
  VISIT_KINDS,
  VISIT_KIND_LABEL,
  VISIT_STATUSES,
  todayIST,
  type VisitKind,
  type VisitStatus,
} from "@/lib/service/schedule";

/**
 * Recording after-sales service.
 *
 * Anyone in the office can book, record and skip a visit. The money on a
 * visit — what the customer paid, what the cleaner was paid — is written
 * only for an actor who may see money, and kept as it was otherwise, so an
 * employee correcting a technician's name never wipes the admin's figures.
 *
 * The technician's pay is also booked as an expense against the project,
 * so the finance tab and the project's margin include service costs
 * without anyone typing them twice.
 */

export type ServiceResult = { ok: true; id?: string } | { ok: false; error: string; field?: string };

export interface VisitInput {
  id?: string;
  projectId: string;
  kind: VisitKind;
  status: VisitStatus;
  scheduledOn?: string | null;
  doneOn?: string | null;
  technicianUserId?: string | null;
  technicianName?: string | null;
  technicianPhone?: string | null;
  isFree: boolean;
  customerCharge?: string | null;
  customerPaymentMode?: string | null;
  customerPaid?: boolean;
  technicianPay?: string | null;
  technicianPaymentMode?: string | null;
  checklist?: ServiceChecklist | null;
  inverterReadingKwh?: string | null;
  outputBeforeKw?: string | null;
  outputAfterKw?: string | null;
  inverterError?: string | null;
  issuesFound?: string | null;
  actionTaken?: string | null;
  followUpNeeded?: boolean;
  feedbackRating?: number | null;
  feedbackComment?: string | null;
  skipReason?: string | null;
  notes?: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v: string | null | undefined, max = 500) => (v ?? "").trim().slice(0, max) || null;

/** "" → null, otherwise a non-negative number within reason, as a string. */
function amount(v: string | null | undefined, max = 1e7): string | null | "bad" {
  const s = String(v ?? "").replace(/[,\s₹]/g, "");
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > max) return "bad";
  return n.toFixed(2);
}

function refresh(projectId: string) {
  revalidatePath("/service", "layout");
  revalidatePath(`/projects/${projectId}/service`);
  revalidatePath("/finance", "layout");
}

const SERVICE_CATEGORY = "Service & cleaning labour";

/** The expense category technician pay is booked under, created on first use. */
async function serviceCategoryId(): Promise<number> {
  const [found] = await db
    .select({ id: expenseCategories.id })
    .from(expenseCategories)
    .where(ilike(expenseCategories.name, SERVICE_CATEGORY))
    .limit(1);
  if (found) return found.id;
  const [made] = await db
    .insert(expenseCategories)
    .values({
      name: SERVICE_CATEGORY,
      hint: "Panel cleaning, AMC visits, service technicians",
      perSite: true,
      sortOrder: 90,
    })
    .returning({ id: expenseCategories.id });
  return made!.id;
}

/**
 * Keeps the visit's expense row in step with the technician pay: creates it,
 * updates it, or soft-deletes it when the pay is cleared.
 */
async function syncExpense(
  visit: {
    id: string;
    projectId: string;
    kind: VisitKind;
    doneOn: string | null;
    status: string;
    technicianName: string | null;
    technicianUserId: string | null;
    technicianPay: string | null;
    technicianPaymentMode: string | null;
    expenseId: string | null;
  },
  actorId: string,
): Promise<string | null> {
  const pay = visit.status === "DONE" && visit.technicianPay ? Number(visit.technicianPay) : 0;
  if (!pay) {
    if (visit.expenseId) {
      await db.update(expenses).set({ deletedAt: new Date() }).where(eq(expenses.id, visit.expenseId));
    }
    return null;
  }

  const mode = (PAID_OUT_MODES as readonly string[]).includes(visit.technicianPaymentMode ?? "")
    ? (visit.technicianPaymentMode as PaidOutMode)
    : "CASH";
  const fields = {
    spentOn: visit.doneOn ?? todayIST(),
    amount: pay.toFixed(2),
    projectId: visit.projectId,
    paidTo: visit.technicianName,
    mode,
    personUserId: visit.technicianUserId,
    personName: visit.technicianName,
    details: `${VISIT_KIND_LABEL[visit.kind]} — service visit`,
    deletedAt: null,
  };

  if (visit.expenseId) {
    await db.update(expenses).set(fields).where(eq(expenses.id, visit.expenseId));
    return visit.expenseId;
  }
  const id = newId("exp");
  await db.insert(expenses).values({
    id,
    ...fields,
    categoryId: await serviceCategoryId(),
    recordedBy: actorId,
  });
  return id;
}

export async function saveServiceVisit(input: VisitInput): Promise<ServiceResult> {
  const actor = await getActor();
  assertCan(actor, "service.write");
  const money = canSeeMoney(actor.roles);

  if (!VISIT_KINDS.includes(input.kind)) return { ok: false, error: "Choose the type of visit.", field: "kind" };
  if (!VISIT_STATUSES.includes(input.status)) return { ok: false, error: "Choose what happened.", field: "status" };

  const today = todayIST();
  const scheduledOn = input.scheduledOn && ISO.test(input.scheduledOn) ? input.scheduledOn : null;
  let doneOn = input.doneOn && ISO.test(input.doneOn) ? input.doneOn : null;

  if (input.status === "SCHEDULED" && !scheduledOn) {
    return { ok: false, error: "Pick the date the visit is booked for.", field: "scheduledOn" };
  }
  if (input.status === "DONE") {
    if (!doneOn) return { ok: false, error: "Enter the date of the visit.", field: "doneOn" };
    if (doneOn > today) return { ok: false, error: "A visit can't be done in the future — book it instead.", field: "doneOn" };
  }
  if (input.status === "SKIPPED" || input.status === "CANCELLED") {
    doneOn = doneOn ?? today;
    if (!clean(input.skipReason)) {
      return { ok: false, error: "Say why this cycle is being skipped.", field: "skipReason" };
    }
  }
  if (input.status === "SCHEDULED") doneOn = null;

  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, input.projectId))
    .limit(1);
  if (!project) return { ok: false, error: "That customer no longer exists." };

  // A staff technician's own name is stored, so the history reads right
  // after the account is renamed or switched off.
  let technicianUserId: string | null = null;
  let technicianName = clean(input.technicianName, 120);
  let technicianPhone = clean(input.technicianPhone, 20);
  if (input.technicianUserId) {
    const [tech] = await db
      .select({ id: user.id, name: user.name, phone: user.phone })
      .from(user)
      .where(eq(user.id, input.technicianUserId))
      .limit(1);
    if (!tech) return { ok: false, error: "That technician is no longer a user.", field: "technician" };
    technicianUserId = tech.id;
    technicianName = tech.name;
    technicianPhone = technicianPhone ?? tech.phone ?? null;
  }
  if (input.status === "DONE" && !technicianName) {
    return { ok: false, error: "Say who went for the visit.", field: "technician" };
  }

  const rating = input.feedbackRating == null ? null : Math.round(Number(input.feedbackRating));
  if (rating != null && (rating < 1 || rating > 5)) {
    return { ok: false, error: "Rating is 1 to 5 stars.", field: "feedbackRating" };
  }

  const reading = amount(input.inverterReadingKwh, 1e9);
  const before = amount(input.outputBeforeKw, 1e4);
  const after = amount(input.outputAfterKw, 1e4);
  if (reading === "bad") return { ok: false, error: "The inverter reading looks wrong.", field: "inverterReadingKwh" };
  if (before === "bad" || after === "bad") return { ok: false, error: "The output reading looks wrong.", field: "output" };

  const checklist: ServiceChecklist = {};
  for (const item of CHECKLIST_ITEMS) {
    const v = input.checklist?.[item.key];
    if (typeof v === "boolean") checklist[item.key] = v;
  }

  const existing = input.id
    ? (
        await db
          .select()
          .from(serviceVisits)
          .where(and(eq(serviceVisits.id, input.id), isNull(serviceVisits.deletedAt)))
          .limit(1)
      )[0]
    : undefined;
  if (input.id && (!existing || existing.projectId !== project.id)) {
    return { ok: false, error: "That visit is no longer there." };
  }

  // Money: written by those who may see it, carried over for everyone else.
  let moneyFields: Pick<
    typeof serviceVisits.$inferInsert,
    "customerCharge" | "customerPaymentMode" | "customerPaid" | "technicianPay" | "technicianPaymentMode"
  >;
  if (money) {
    const charge = input.isFree ? null : amount(input.customerCharge);
    const pay = amount(input.technicianPay);
    if (charge === "bad") return { ok: false, error: "The amount charged looks wrong.", field: "customerCharge" };
    if (pay === "bad") return { ok: false, error: "The technician pay looks wrong.", field: "technicianPay" };
    moneyFields = {
      customerCharge: charge,
      customerPaymentMode: charge ? clean(input.customerPaymentMode, 20) : null,
      customerPaid: charge ? !!input.customerPaid : false,
      technicianPay: pay,
      technicianPaymentMode: pay ? clean(input.technicianPaymentMode, 20) : null,
    };
  } else {
    moneyFields = {
      customerCharge: existing?.customerCharge ?? null,
      customerPaymentMode: existing?.customerPaymentMode ?? null,
      customerPaid: existing?.customerPaid ?? false,
      technicianPay: existing?.technicianPay ?? null,
      technicianPaymentMode: existing?.technicianPaymentMode ?? null,
    };
  }

  const isVisit = input.status === "DONE";
  const row = {
    projectId: project.id,
    kind: input.kind,
    status: input.status,
    scheduledOn,
    doneOn,
    technicianUserId,
    technicianName,
    technicianPhone,
    isFree: !!input.isFree,
    ...moneyFields,
    checklist: isVisit && Object.keys(checklist).length ? checklist : null,
    inverterReadingKwh: isVisit ? reading : null,
    outputBeforeKw: isVisit ? before : null,
    outputAfterKw: isVisit ? after : null,
    inverterError: isVisit ? clean(input.inverterError, 120) : null,
    issuesFound: isVisit ? clean(input.issuesFound) : null,
    actionTaken: isVisit ? clean(input.actionTaken) : null,
    followUpNeeded: isVisit ? !!input.followUpNeeded : false,
    feedbackRating: isVisit ? rating : null,
    feedbackComment: isVisit ? clean(input.feedbackComment) : null,
    skipReason: input.status === "SKIPPED" || input.status === "CANCELLED" ? clean(input.skipReason) : null,
    notes: clean(input.notes),
    updatedAt: new Date(),
  };

  const id = existing?.id ?? newId("svc");
  const expenseId = money
    ? await syncExpense(
        {
          id,
          projectId: project.id,
          kind: input.kind,
          doneOn,
          status: input.status,
          technicianName,
          technicianUserId,
          technicianPay: moneyFields.technicianPay ?? null,
          technicianPaymentMode: moneyFields.technicianPaymentMode ?? null,
          expenseId: existing?.expenseId ?? null,
        },
        actor.id,
      )
    : (existing?.expenseId ?? null);

  if (existing) {
    await db.update(serviceVisits).set({ ...row, expenseId }).where(eq(serviceVisits.id, id));
  } else {
    await db.insert(serviceVisits).values({ id, ...row, expenseId, recordedBy: actor.id });
  }

  await writeAudit({
    actorId: actor.id,
    action: existing ? "service.visit.update" : `service.visit.${input.status.toLowerCase()}`,
    entityType: "service_visit",
    entityId: id,
    projectId: project.id,
    before: existing ?? null,
    after: row,
  });

  refresh(project.id);
  return { ok: true, id };
}

/** Removing a visit keeps the row for the audit trail, and its expense goes with it. */
export async function deleteServiceVisit(id: string, reason?: string): Promise<ServiceResult> {
  const actor = await getActor();
  assertCan(actor, "service.write");

  const [row] = await db
    .select()
    .from(serviceVisits)
    .where(and(eq(serviceVisits.id, id), isNull(serviceVisits.deletedAt)))
    .limit(1);
  if (!row) return { ok: false, error: "That visit is already gone." };
  // An expense is money; only someone who may see money removes one.
  if (row.expenseId && !canSeeMoney(actor.roles)) {
    return { ok: false, error: "This visit has a payment booked against it — ask an admin to remove it." };
  }

  await db.update(serviceVisits).set({ deletedAt: new Date() }).where(eq(serviceVisits.id, id));
  if (row.expenseId) {
    await db.update(expenses).set({ deletedAt: new Date() }).where(eq(expenses.id, row.expenseId));
  }
  await writeAudit({
    actorId: actor.id,
    action: "service.visit.delete",
    entityType: "service_visit",
    entityId: id,
    projectId: row.projectId,
    before: row,
    reason: reason?.trim() || null,
  });

  refresh(row.projectId);
  return { ok: true };
}

export interface PlanInput {
  projectId: string;
  active: boolean;
  cycleMinDays: number;
  cycleMaxDays: number;
  freeUntil?: string | null;
  chargePerVisit?: string | null;
  pausedUntil?: string | null;
  pauseReason?: string | null;
  notes?: string | null;
}

export async function saveServicePlan(input: PlanInput): Promise<ServiceResult> {
  const actor = await getActor();
  assertCan(actor, "service.write");
  const money = canSeeMoney(actor.roles);

  const min = Math.round(Number(input.cycleMinDays));
  const max = Math.round(Number(input.cycleMaxDays));
  if (!Number.isFinite(min) || min < 7 || min > 365) {
    return { ok: false, error: "The cycle should start between 7 and 365 days.", field: "cycleMinDays" };
  }
  if (!Number.isFinite(max) || max < min || max > 400) {
    return { ok: false, error: "The last day of the cycle must be on or after the first.", field: "cycleMaxDays" };
  }
  const freeUntil = input.freeUntil && ISO.test(input.freeUntil) ? input.freeUntil : null;
  const pausedUntil = input.pausedUntil && ISO.test(input.pausedUntil) ? input.pausedUntil : null;
  if (pausedUntil && !clean(input.pauseReason)) {
    return { ok: false, error: "Say why service is paused.", field: "pauseReason" };
  }

  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, input.projectId)).limit(1);
  if (!project) return { ok: false, error: "That customer no longer exists." };

  const [existing] = await db.select().from(servicePlans).where(eq(servicePlans.projectId, project.id)).limit(1);

  let charge: string | null = existing?.chargePerVisit ?? null;
  if (money) {
    const c = amount(input.chargePerVisit);
    if (c === "bad") return { ok: false, error: "The charge per visit looks wrong.", field: "chargePerVisit" };
    charge = c;
  }

  const row = {
    active: !!input.active,
    cycleMinDays: min,
    cycleMaxDays: max,
    freeUntil,
    chargePerVisit: charge,
    pausedUntil,
    pauseReason: pausedUntil ? clean(input.pauseReason, 300) : null,
    notes: clean(input.notes, 1000),
    updatedBy: actor.id,
    updatedAt: new Date(),
  };

  await db
    .insert(servicePlans)
    .values({ projectId: project.id, ...row })
    .onConflictDoUpdate({ target: servicePlans.projectId, set: row });

  await writeAudit({
    actorId: actor.id,
    action: "service.plan.save",
    entityType: "service_plan",
    entityId: project.id,
    projectId: project.id,
    before: existing ?? null,
    after: row,
  });

  refresh(project.id);
  return { ok: true };
}
