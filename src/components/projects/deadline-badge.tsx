import { useTranslations } from "next-intl";
import { DEADLINE_TONE, type InstallDeadline } from "@/lib/portal/deadline";

/**
 * The 45-day portal installation deadline as one pill.
 *
 * Used down the projects list, in the project's portal panel and on the
 * dashboard, so "4d left" reads the same and is the same colour everywhere.
 * A finished deadline shows only when `showDone` is set — on a list of 50
 * jobs, a green tick on every finished one is noise.
 */
export function DeadlineBadge({
  deadline,
  showDone = false,
}: {
  deadline: InstallDeadline;
  showDone?: boolean;
}) {
  const t = useTranslations("projects.deadline");
  const pill = "inline-block rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap";

  if (deadline.kind === "none") return null;
  if (deadline.kind === "done") {
    if (!showDone) return null;
    return (
      <span
        className={`${pill} ${deadline.late > 0 ? "bg-[var(--chip-soft)] text-[var(--muted)]" : "bg-[var(--green-soft)] text-[var(--green-text)]"}`}
      >
        {deadline.late > 0 ? t("doneLate", { days: deadline.late }) : t("done")}
      </span>
    );
  }

  const { daysLeft, level, dueOn } = deadline;
  const label =
    daysLeft < 0 ? t("overdue", { days: -daysLeft }) : daysLeft === 0 ? t("dueToday") : t("daysLeft", { days: daysLeft });
  return (
    <span className={`${pill} ${DEADLINE_TONE[level]}`} title={t("dueOnTitle", { date: dueOn })}>
      {label}
    </span>
  );
}
