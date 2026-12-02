import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth";
import { projects } from "./core";
import { expenses } from "./expenses";

/**
 * After-sales service: cleaning, preventive maintenance, breakdown calls.
 *
 * A commissioned customer is on the service list by default. A plan row is
 * written only when something about that customer differs from the default
 * (a different cycle, a paid AMC, paused), so a new customer needs no setup
 * before their first cleaning can be booked.
 *
 * PM Surya Ghar makes the installing vendor responsible for cleaning and
 * full O&M for five years, which is why visits inside `free_until` default
 * to free — and why the record of who went and what they found matters.
 */
export const servicePlans = pgTable("service_plans", {
  projectId: text("project_id")
    .primaryKey()
    .references(() => projects.id, { onDelete: "cascade" }),
  /** Off means the customer is not visited at all (opted out, moved away). */
  active: boolean("active").notNull().default(true),
  /** The next visit falls due this many days after the last one... */
  cycleMinDays: integer("cycle_min_days").notNull().default(30),
  /** ...and is overdue after this many. */
  cycleMaxDays: integer("cycle_max_days").notNull().default(45),
  /** Visits up to this date are free. Defaults to commissioning + 5 years. */
  freeUntil: date("free_until"),
  /** What a visit costs the customer once the free period is over. */
  chargePerVisit: numeric("charge_per_visit", { precision: 12, scale: 2 }),
  /** Paused until this date — the customer is travelling, roof work, etc. */
  pausedUntil: date("paused_until"),
  pauseReason: text("pause_reason"),
  notes: text("notes"),
  updatedBy: text("updated_by").references(() => user.id),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** What the technician ticked on site. Every key optional: false = checked and not OK. */
export interface ServiceChecklist {
  panelsCleaned?: boolean;
  panelsDamageFree?: boolean;
  structureTight?: boolean;
  cablesOk?: boolean;
  earthingOk?: boolean;
  acdbDcdbOk?: boolean;
  inverterOk?: boolean;
  netMeterOk?: boolean;
  wifiMonitoringOk?: boolean;
  shadingClear?: boolean;
}

/**
 * One visit to one customer, or one cycle deliberately skipped.
 *
 * SKIPPED is a row rather than a missing visit so the next due date moves
 * on from the skip and the history says who decided it and why.
 */
export const serviceVisits = pgTable(
  "service_visits",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    /** CLEANING | MAINTENANCE | CLEANING_MAINTENANCE | REPAIR | INSPECTION | COMPLAINT */
    kind: text("kind").notNull().default("CLEANING"),
    /** SCHEDULED | DONE | SKIPPED | CANCELLED */
    status: text("status").notNull().default("DONE"),
    scheduledOn: date("scheduled_on"),
    doneOn: date("done_on"),

    /** A staff account, when the technician has one. */
    technicianUserId: text("technician_user_id").references(() => user.id),
    /** As saved: the staff name, or an outside cleaner's typed name. */
    technicianName: text("technician_name"),
    technicianPhone: text("technician_phone"),

    isFree: boolean("is_free").notNull().default(true),
    /** What the customer paid for this visit. Admin-only, like every amount. */
    customerCharge: numeric("customer_charge", { precision: 12, scale: 2 }),
    customerPaymentMode: text("customer_payment_mode"),
    customerPaid: boolean("customer_paid").notNull().default(false),
    /** What we paid the technician or cleaner. */
    technicianPay: numeric("technician_pay", { precision: 12, scale: 2 }),
    technicianPaymentMode: text("technician_payment_mode"),
    /** The expense row the technician pay was booked as, so margins include it. */
    expenseId: text("expense_id").references(() => expenses.id, { onDelete: "set null" }),

    checklist: jsonb("checklist").$type<ServiceChecklist>(),
    /** Inverter's lifetime generation counter, read on site. */
    inverterReadingKwh: numeric("inverter_reading_kwh", { precision: 12, scale: 1 }),
    /** Live output before and after cleaning — shows the customer what it bought. */
    outputBeforeKw: numeric("output_before_kw", { precision: 8, scale: 2 }),
    outputAfterKw: numeric("output_after_kw", { precision: 8, scale: 2 }),
    inverterError: text("inverter_error"),
    issuesFound: text("issues_found"),
    actionTaken: text("action_taken"),
    followUpNeeded: boolean("follow_up_needed").notNull().default(false),

    /** 1–5 stars, asked of the customer after the visit. */
    feedbackRating: integer("feedback_rating"),
    feedbackComment: text("feedback_comment"),

    /** Why a cycle was skipped or a booking cancelled. */
    skipReason: text("skip_reason"),
    notes: text("notes"),

    recordedBy: text("recorded_by").references(() => user.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    deletedAt: timestamp("deleted_at"),
  },
  (t) => [
    index("service_visits_project_idx").on(t.projectId),
    index("service_visits_done_idx").on(t.doneOn),
    index("service_visits_scheduled_idx").on(t.scheduledOn),
  ],
);
