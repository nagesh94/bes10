/**
 * When a customer's next service visit falls due.
 *
 * Pure date arithmetic on ISO day strings (YYYY-MM-DD), done in UTC so a
 * server in another timezone never moves a due date by a day.
 *
 * The cycle is a window, not a date: the next visit is due `min` days after
 * the last one and overdue after `max` (30–45 by default). A skipped cycle
 * counts as a visit for this purpose — the window starts again from the day
 * it was skipped.
 */

export const VISIT_KINDS = [
  "CLEANING",
  "MAINTENANCE",
  "CLEANING_MAINTENANCE",
  "INSPECTION",
  "REPAIR",
  "COMPLAINT",
] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];

export const VISIT_KIND_LABEL: Record<VisitKind, string> = {
  CLEANING: "Panel cleaning",
  MAINTENANCE: "Preventive maintenance",
  CLEANING_MAINTENANCE: "Cleaning + maintenance",
  INSPECTION: "Inspection / health check",
  REPAIR: "Repair / breakdown",
  COMPLAINT: "Customer complaint",
};

/** Kinds that count as the routine cycle. A repair call does not reset it. */
export const CYCLE_KINDS: readonly VisitKind[] = ["CLEANING", "MAINTENANCE", "CLEANING_MAINTENANCE", "INSPECTION"];

export const VISIT_STATUSES = ["SCHEDULED", "DONE", "SKIPPED", "CANCELLED"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export const CHECKLIST_ITEMS = [
  { key: "panelsCleaned", label: "Panels cleaned (soft brush, clean water)" },
  { key: "panelsDamageFree", label: "No cracks, hotspots or bird droppings left" },
  { key: "shadingClear", label: "No new shading (trees, water tank, construction)" },
  { key: "structureTight", label: "Structure bolts tight, no rust" },
  { key: "cablesOk", label: "DC / AC cables, MC4 connectors OK" },
  { key: "earthingOk", label: "Earthing and lightning arrester OK" },
  { key: "acdbDcdbOk", label: "ACDB / DCDB, MCB, SPD OK" },
  { key: "inverterOk", label: "Inverter running, no fault code" },
  { key: "netMeterOk", label: "Net meter showing import / export" },
  { key: "wifiMonitoringOk", label: "Wi-Fi / app monitoring online" },
] as const;

/** Under PM Surya Ghar the installer owes free O&M for five years. */
export const FREE_YEARS = 5;
export const DEFAULT_MIN_DAYS = 30;
export const DEFAULT_MAX_DAYS = 45;
/** "Due soon" — upcoming within this many days. */
export const SOON_DAYS = 7;

const DAY_MS = 86_400_000;

export function toDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayIST(now = new Date()): string {
  // India has no DST; +5:30 is always right.
  return toDay(new Date(now.getTime() + 330 * 60_000));
}

export function addDays(iso: string, days: number): string {
  return toDay(new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS));
}

export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  // 29 Feb + 1 year → 28 Feb, not 1 Mar.
  const out = new Date(Date.UTC(y + years, m - 1, d));
  if (out.getUTCMonth() !== m - 1) out.setUTCDate(0);
  return toDay(out);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS);
}

export type DueState =
  | "OFF" // not on the service list
  | "PAUSED"
  | "SCHEDULED" // a visit is booked
  | "OVERDUE"
  | "DUE" // inside the window
  | "SOON" // window opens within SOON_DAYS
  | "UPCOMING"
  | "FIRST"; // never visited and no commissioning date to count from

export interface DueInput {
  today: string;
  active: boolean;
  minDays: number;
  maxDays: number;
  pausedUntil: string | null;
  /** Commissioning date, the anchor before any visit. */
  startDate: string | null;
  /** Latest DONE or SKIPPED routine visit. */
  lastCycleDate: string | null;
  /** Earliest SCHEDULED visit, if one is booked. */
  scheduledOn: string | null;
}

export interface Due {
  state: DueState;
  /** Window opens. Null only for OFF / FIRST. */
  dueFrom: string | null;
  /** Overdue after this. */
  dueBy: string | null;
  /** Days until dueFrom (negative = days past dueBy when overdue). */
  days: number | null;
}

export function computeDue(i: DueInput): Due {
  const anchor = i.lastCycleDate ?? i.startDate;
  const min = Math.max(1, i.minDays);
  const max = Math.max(min, i.maxDays);
  const dueFrom = anchor ? addDays(anchor, min) : null;
  const dueBy = anchor ? addDays(anchor, max) : null;

  if (!i.active) return { state: "OFF", dueFrom, dueBy, days: null };
  if (i.pausedUntil && i.pausedUntil >= i.today) {
    return { state: "PAUSED", dueFrom, dueBy, days: daysBetween(i.today, i.pausedUntil) };
  }
  if (i.scheduledOn) {
    return { state: "SCHEDULED", dueFrom, dueBy, days: daysBetween(i.today, i.scheduledOn) };
  }
  if (!dueFrom || !dueBy) return { state: "FIRST", dueFrom: null, dueBy: null, days: null };

  if (i.today > dueBy) return { state: "OVERDUE", dueFrom, dueBy, days: -daysBetween(dueBy, i.today) };
  if (i.today >= dueFrom) return { state: "DUE", dueFrom, dueBy, days: daysBetween(i.today, dueBy) };
  const until = daysBetween(i.today, dueFrom);
  return { state: until <= SOON_DAYS ? "SOON" : "UPCOMING", dueFrom, dueBy, days: until };
}

/** Sort order for the work list: what needs a phone call first. */
export const DUE_RANK: Record<DueState, number> = {
  OVERDUE: 0,
  DUE: 1,
  FIRST: 2,
  SCHEDULED: 3,
  SOON: 4,
  UPCOMING: 5,
  PAUSED: 6,
  OFF: 7,
};

export const DUE_LABEL: Record<DueState, string> = {
  OVERDUE: "Overdue",
  DUE: "Due now",
  FIRST: "First visit",
  SCHEDULED: "Booked",
  SOON: "Due soon",
  UPCOMING: "Upcoming",
  PAUSED: "Paused",
  OFF: "Not on service",
};

export const DUE_CHIP: Record<DueState, string> = {
  OVERDUE: "bg-[var(--red-soft)] text-[var(--red-text)]",
  DUE: "bg-[var(--orange-soft)] text-[var(--orange-text)]",
  FIRST: "bg-[var(--orange-soft)] text-[var(--orange-text)]",
  SCHEDULED: "bg-[var(--navy-soft)] text-[var(--link)]",
  SOON: "bg-[var(--amber-soft)] text-[var(--amber-text)]",
  UPCOMING: "bg-[var(--green-soft)] text-[var(--green-text)]",
  PAUSED: "bg-[var(--surface-2)] text-[var(--muted)]",
  OFF: "bg-[var(--surface-2)] text-[var(--muted-soft)]",
};
