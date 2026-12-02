import { DUE_CHIP, DUE_LABEL, type Due } from "@/lib/service/schedule";
import { fmtDay } from "./visit-timeline";

/** Where a customer's cycle stands, in one chip and one line. */
export function DueBlock({ due }: { due: Due }) {
  const line =
    due.state === "OVERDUE"
      ? `${-(due.days ?? 0)} days past the window (due by ${fmtDay(due.dueBy)})`
      : due.state === "DUE"
        ? `Window open — ${due.days} day${due.days === 1 ? "" : "s"} left, by ${fmtDay(due.dueBy)}`
        : due.state === "SOON" || due.state === "UPCOMING"
          ? `${fmtDay(due.dueFrom)} – ${fmtDay(due.dueBy)} (in ${due.days} days)`
          : due.state === "SCHEDULED"
            ? due.days === 0
              ? "Booked for today"
              : (due.days ?? 0) < 0
                ? `Booked visit is ${-(due.days ?? 0)} days old — mark it done or rebook`
                : `Booked in ${due.days} day${due.days === 1 ? "" : "s"}`
            : due.state === "PAUSED"
              ? `Paused for ${due.days} more day${due.days === 1 ? "" : "s"}`
              : due.state === "FIRST"
                ? "No commissioning date or visit yet — book the first cleaning"
                : "Service visits are off for this customer";
  return (
    <div>
      <span className={`rounded-full px-2.5 py-1 text-[11.5px] font-bold tracking-[0.04em] uppercase ${DUE_CHIP[due.state]}`}>
        {DUE_LABEL[due.state]}
      </span>
      <p className="mt-2 text-[14px] font-semibold">{line}</p>
    </div>
  );
}
