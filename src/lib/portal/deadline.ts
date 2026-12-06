import { addDays, daysBetween } from "@/lib/service/schedule";

/**
 * The national portal's installation deadline.
 *
 * Installation details must be on the portal within 45 days of the
 * application being submitted there. The clock starts at
 * `application_details.portal_submitted_on` and stops at
 * `portal_installation_on` — both portal dates, not the office's own.
 */
export const INSTALL_DEADLINE_DAYS = 45;
/** Amber from here: 15 days or fewer left. */
export const DEADLINE_SOON_DAYS = 15;
/** Red from here: 5 days or fewer left. */
export const DEADLINE_URGENT_DAYS = 5;

export type DeadlineLevel = "ok" | "soon" | "urgent" | "overdue";

export type InstallDeadline =
  /** No portal submission date on file — nothing to count from. */
  | { kind: "none" }
  /** Installation is on the portal. `late` is how many days past 45 it went. */
  | { kind: "done"; on: string; tookDays: number; late: number }
  /** Still waiting. `daysLeft` is negative once overdue. */
  | { kind: "open"; dueOn: string; daysLeft: number; level: DeadlineLevel };

export function installDeadline(
  submittedOn: string | null | undefined,
  installedOn: string | null | undefined,
  today: string,
): InstallDeadline {
  if (!submittedOn) return { kind: "none" };
  const dueOn = addDays(submittedOn, INSTALL_DEADLINE_DAYS);
  if (installedOn) {
    const tookDays = daysBetween(submittedOn, installedOn);
    return { kind: "done", on: installedOn, tookDays, late: Math.max(0, tookDays - INSTALL_DEADLINE_DAYS) };
  }
  const daysLeft = daysBetween(today, dueOn);
  const level: DeadlineLevel =
    daysLeft < 0
      ? "overdue"
      : daysLeft <= DEADLINE_URGENT_DAYS
        ? "urgent"
        : daysLeft <= DEADLINE_SOON_DAYS
          ? "soon"
          : "ok";
  return { kind: "open", dueOn, daysLeft, level };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-22" → "22 Oct 2026". A date column arrives as a string or a Date. */
export function portalDay(d: string | Date | null | undefined): string {
  if (!d) return "";
  const iso = typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
  const [y, m, day] = iso.split("-");
  return `${day} ${MON[Number(m) - 1] ?? m} ${y}`;
}

/** A date column as "YYYY-MM-DD", whichever way the driver returned it. */
export function isoDay(d: string | Date | null | undefined): string | null {
  if (!d) return null;
  return typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
}

/** Badge colours, shared by the list, the project header and the dashboard. */
export const DEADLINE_TONE: Record<DeadlineLevel, string> = {
  ok: "bg-[var(--chip-soft)] text-[var(--muted)]",
  soon: "bg-[var(--amber-soft)] text-[var(--amber-text)]",
  urgent: "bg-[var(--red-soft)] text-[var(--red-text)]",
  overdue: "bg-[var(--red-text)] text-white",
};
