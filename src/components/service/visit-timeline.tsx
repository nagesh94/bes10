import Link from "next/link";
import { AlertTriangle, Star } from "lucide-react";
import { inr } from "@/lib/finance/ledger";
import type { ServiceVisitRow } from "@/lib/service/load";
import { CHECKLIST_ITEMS, VISIT_KIND_LABEL } from "@/lib/service/schedule";
import { DeleteVisitButton, VisitDialog, type VisitContext } from "./visit-form";

const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const fmtDay = (iso: string | null) => (iso ? DAY.format(new Date(`${iso}T00:00:00Z`)) : "—");

const STATUS_CHIP: Record<string, { label: string; cls: string }> = {
  DONE: { label: "Done", cls: "bg-[var(--green-soft)] text-[var(--green-text)]" },
  SCHEDULED: { label: "Booked", cls: "bg-[var(--navy-soft)] text-[var(--link)]" },
  SKIPPED: { label: "Skipped", cls: "bg-[var(--surface-2)] text-[var(--muted)]" },
  CANCELLED: { label: "Cancelled", cls: "bg-[var(--surface-2)] text-[var(--muted)]" },
};

export function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={13} className={n <= Math.round(value) ? "fill-[var(--gold)] text-[var(--gold)]" : "text-[var(--line)]"} aria-hidden />
      ))}
    </span>
  );
}

/**
 * The service history, newest first. A row says what happened, who went,
 * what they found and what the customer said; the money line appears only
 * when the loader handed amounts over, i.e. for an admin.
 */
export function VisitTimeline({
  visits,
  ctx,
  canWrite,
  showCustomer,
}: {
  visits: ServiceVisitRow[];
  /** Null when the viewer cannot write — rows are read-only. */
  ctx: VisitContext | ((projectId: string) => VisitContext) | null;
  canWrite: boolean;
  /** For the board's activity feed: name the customer on each row. */
  showCustomer?: Map<string, { code: string; name: string }>;
}) {
  if (!visits.length) {
    return <p className="px-5 py-8 text-center text-[13px] text-[var(--muted)]">No service visit recorded yet.</p>;
  }
  return (
    <ol className="divide-y divide-[var(--line-soft)]">
      {visits.map((v) => {
        const chip = STATUS_CHIP[v.status] ?? STATUS_CHIP.DONE!;
        const c = typeof ctx === "function" ? ctx(v.projectId) : ctx;
        const checked = v.checklist ? CHECKLIST_ITEMS.filter((i) => v.checklist![i.key] !== undefined) : [];
        const problems = checked.filter((i) => v.checklist![i.key] === false);
        const who = showCustomer?.get(v.projectId);
        const gain =
          v.outputBeforeKw != null && v.outputAfterKw != null && v.outputBeforeKw > 0
            ? Math.round(((v.outputAfterKw - v.outputBeforeKw) / v.outputBeforeKw) * 100)
            : null;
        return (
          <li key={v.id} className="flex gap-3 px-5 py-3.5">
            <div className="w-[5.5rem] shrink-0 pt-0.5 text-[12.5px] font-semibold whitespace-nowrap">{fmtDay(v.date)}</div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {who ? (
                  <Link href={`/projects/${v.projectId}/service`} className="text-[13.5px] font-bold text-[var(--ink)] no-underline hover:underline">
                    {who.name} <span className="ref text-[11.5px] font-medium text-[var(--muted)]">{who.code}</span>
                  </Link>
                ) : null}
                <span className="text-[13.5px] font-semibold">{VISIT_KIND_LABEL[v.kind] ?? v.kind}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10.5px] font-bold tracking-[0.05em] uppercase ${chip.cls}`}>{chip.label}</span>
                {v.status === "DONE" ? (
                  <span className={`rounded px-1.5 py-0.5 text-[10.5px] font-bold tracking-[0.05em] uppercase ${v.isFree ? "bg-[var(--green-soft)] text-[var(--green-text)]" : "bg-[var(--gold-soft)] text-[var(--gold-text)]"}`}>
                    {v.isFree ? "Free" : "Paid"}
                  </span>
                ) : null}
                {v.followUpNeeded ? (
                  <span className="inline-flex items-center gap-1 rounded bg-[var(--red-soft)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--red-text)] uppercase">
                    <AlertTriangle size={11} aria-hidden /> Follow-up
                  </span>
                ) : null}
              </div>

              <div className="mt-0.5 text-[12.5px] text-[var(--muted)]">
                {v.technicianName ? <>By {v.technicianName}{v.technicianPhone ? <span className="ref"> · {v.technicianPhone}</span> : null}</> : v.status === "SCHEDULED" ? "Nobody assigned yet" : null}
                {v.skipReason ? <> {v.technicianName ? "· " : ""}{v.skipReason}</> : null}
              </div>

              {v.status === "DONE" ? (
                <div className="mt-1.5 space-y-1 text-[12.5px]">
                  {checked.length ? (
                    <div>
                      <span className={problems.length ? "font-semibold text-[var(--red-text)]" : "font-semibold text-[var(--green-text)]"}>
                        {checked.length - problems.length}/{checked.length} checks OK
                      </span>
                      {problems.length ? <span className="text-[var(--muted)]"> · Issue: {problems.map((p) => p.label.split(" (")[0]).join(", ")}</span> : null}
                    </div>
                  ) : null}
                  {v.outputBeforeKw != null || v.outputAfterKw != null || v.inverterReadingKwh != null ? (
                    <div className="ref text-[12px] text-[var(--muted)]">
                      {v.outputBeforeKw != null ? `${v.outputBeforeKw} kW` : "—"} → {v.outputAfterKw != null ? `${v.outputAfterKw} kW` : "—"}
                      {gain != null ? <span className={gain > 0 ? " font-bold text-[var(--green-text)]" : ""}> ({gain > 0 ? "+" : ""}{gain}%)</span> : null}
                      {v.inverterReadingKwh != null ? ` · meter ${v.inverterReadingKwh.toLocaleString("en-IN")} kWh` : ""}
                      {v.inverterError ? ` · fault ${v.inverterError}` : ""}
                    </div>
                  ) : null}
                  {v.issuesFound ? <div><span className="font-semibold">Found:</span> {v.issuesFound}</div> : null}
                  {v.actionTaken ? <div><span className="font-semibold">Done:</span> {v.actionTaken}</div> : null}
                  {v.feedbackRating || v.feedbackComment ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {v.feedbackRating ? <Stars value={v.feedbackRating} /> : null}
                      {v.feedbackComment ? <span className="italic text-[var(--muted)]">&ldquo;{v.feedbackComment}&rdquo;</span> : null}
                    </div>
                  ) : null}
                  {v.customerCharge != null || v.technicianPay != null ? (
                    <div className="ref text-[12px]">
                      {v.customerCharge != null ? (
                        <span>
                          Customer paid {inr(v.customerCharge)}
                          {v.customerPaymentMode ? ` (${v.customerPaymentMode})` : ""}
                          {!v.customerPaid ? <span className="font-bold text-[var(--red-text)]"> · not received</span> : null}
                        </span>
                      ) : null}
                      {v.customerCharge != null && v.technicianPay != null ? " · " : ""}
                      {v.technicianPay != null ? <span>Technician paid {inr(v.technicianPay)}</span> : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {v.notes ? <div className="mt-1 text-[12px] text-[var(--muted)]">Note: {v.notes}</div> : null}
            </div>
            {canWrite && c ? (
              <div className="flex shrink-0 items-start gap-1">
                <VisitDialog ctx={c} mode="edit" visit={v} />
                <DeleteVisitButton id={v.id} summary={`${VISIT_KIND_LABEL[v.kind]} on ${fmtDay(v.date)}`} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
