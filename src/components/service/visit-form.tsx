"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CalendarPlus, CheckCircle2, Pencil, SkipForward, Star, Trash2 } from "lucide-react";
import { deleteServiceVisit, saveServiceVisit, type VisitInput } from "@/app/actions/service";
import { Combobox } from "@/components/finance/combobox";
import { useConfirm } from "@/components/shell/confirm";
import type { ServiceChecklist } from "@/lib/db/schema";
import { PAID_OUT_MODES, RECEIVED_MODE_LABELS } from "@/lib/payments/schedule";
import type { ServiceVisitRow, Technician } from "@/lib/service/load";
import {
  CHECKLIST_ITEMS,
  VISIT_KINDS,
  VISIT_KIND_LABEL,
  type VisitKind,
  type VisitStatus,
} from "@/lib/service/schedule";

const field =
  "h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-[15px] text-[var(--ink)] outline-none focus:border-[var(--orange)]";
const area =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-[15px] text-[var(--ink)] outline-none focus:border-[var(--orange)]";
const labelCls = "mb-1.5 block text-xs font-semibold text-[var(--muted)]";
const OUTSIDE = "__outside";

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export type VisitMode = "record" | "book" | "skip" | "edit";

export interface VisitContext {
  projectId: string;
  customerName: string;
  technicians: Technician[];
  pastNames: Array<{ name: string; phone: string | null }>;
  money: boolean;
  inFreePeriod: boolean;
  chargePerVisit: number | null;
  /** The booked date to suggest when booking: the start of the due window. */
  suggestedDate?: string | null;
}

const MODE_META: Record<Exclude<VisitMode, "edit">, { label: string; Icon: typeof CheckCircle2; status: VisitStatus }> = {
  record: { label: "Record visit", Icon: CheckCircle2, status: "DONE" },
  book: { label: "Book visit", Icon: CalendarPlus, status: "SCHEDULED" },
  skip: { label: "Skip this cycle", Icon: SkipForward, status: "SKIPPED" },
};

/**
 * One dialog for everything that happens to a service cycle.
 *
 * "Record" is the full on-site sheet: who went, the checklist, readings
 * before and after cleaning, what was found, what it cost, and what the
 * customer said. "Book" is a date and a name. "Skip" is a reason — the
 * cycle moves on from the day it was skipped. A booked visit is completed
 * by editing it and switching it to done.
 */
export function VisitDialog({
  ctx,
  mode,
  visit,
  size = "md",
  variant,
}: {
  ctx: VisitContext;
  mode: VisitMode;
  visit?: ServiceVisitRow;
  size?: "sm" | "md";
  variant?: "primary" | "ghost";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  const meta = mode === "edit" ? null : MODE_META[mode];
  const ModeIcon = meta?.Icon ?? CheckCircle2;
  const look = variant ?? (mode === "record" ? "primary" : "ghost");
  const title =
    mode === "edit"
      ? visit?.status === "SCHEDULED"
        ? "Complete or change booked visit"
        : "Edit visit"
      : meta!.label;

  return (
    <>
      {mode === "edit" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={title}
          title={title}
          className={
            visit?.status === "SCHEDULED"
              ? "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--orange)] px-2.5 text-[12px] font-bold text-[var(--orange-ink)] hover:bg-[var(--orange-hover)]"
              : "grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
          }
        >
          {visit?.status === "SCHEDULED" ? (
            <>
              <CheckCircle2 size={13} aria-hidden /> Mark done
            </>
          ) : (
            <Pencil size={14} aria-hidden />
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg font-bold ${
            look === "primary"
              ? "bg-[var(--orange)] text-[var(--orange-ink)] hover:bg-[var(--orange-hover)]"
              : "border border-[var(--line)] bg-[var(--surface)] text-[var(--navy-text)] hover:bg-[var(--surface-2)]"
          } ${size === "sm" ? "h-8 px-2.5 text-[12px]" : "h-10 px-4 text-[13.5px]"}`}
        >
          <ModeIcon size={size === "sm" ? 13 : 15} strokeWidth={2.4} aria-hidden />
          {meta!.label}
        </button>
      )}
      <dialog
        ref={ref}
        aria-label={title}
        onCancel={(e) => {
          e.preventDefault();
          setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === ref.current) setOpen(false);
        }}
        className="m-auto w-[calc(100vw-2rem)] max-w-[44rem] rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] p-0 text-left text-[var(--ink)] shadow-[var(--shadow-float)] backdrop:bg-[rgba(2,11,24,0.78)] backdrop:backdrop-blur-[3px]"
      >
        {open ? (
          <div className="max-h-[90vh] overflow-y-auto px-5 py-5 sm:px-6">
            <h2 className="text-[19px] font-bold tracking-[-0.01em]">{title}</h2>
            <p className="mt-1 mb-4 text-[13px] text-[var(--muted)]">{ctx.customerName}</p>
            <VisitForm
              ctx={ctx}
              initialStatus={mode === "edit" ? (visit!.status === "SCHEDULED" ? "DONE" : (visit!.status as VisitStatus)) : meta!.status}
              visit={visit}
              onDone={() => setOpen(false)}
            />
          </div>
        ) : null}
      </dialog>
    </>
  );
}

type Tri = boolean | undefined;

function VisitForm({
  ctx,
  initialStatus,
  visit,
  onDone,
}: {
  ctx: VisitContext;
  initialStatus: VisitStatus;
  visit?: ServiceVisitRow;
  onDone: () => void;
}) {
  const router = useRouter();
  const today = localToday();
  const [status, setStatus] = useState<VisitStatus>(initialStatus);
  const [kind, setKind] = useState<VisitKind>(visit?.kind ?? "CLEANING");
  const [tech, setTech] = useState(
    visit?.technicianUserId ?? (visit?.technicianName ? OUTSIDE : ""),
  );
  const [techName, setTechName] = useState(visit?.technicianUserId ? "" : (visit?.technicianName ?? ""));
  const [techPhone, setTechPhone] = useState(visit?.technicianPhone ?? "");
  const [checklist, setChecklist] = useState<ServiceChecklist>(visit?.checklist ?? {});
  const [isFree, setIsFree] = useState(visit ? visit.isFree : ctx.inFreePeriod);
  const [rating, setRating] = useState<number | null>(visit?.feedbackRating ?? null);
  const [followUp, setFollowUp] = useState(visit?.followUpNeeded ?? false);
  const [paid, setPaid] = useState(visit?.customerPaid ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  const done = status === "DONE";
  const skip = status === "SKIPPED" || status === "CANCELLED";

  const setItem = (key: keyof ServiceChecklist, v: Tri) =>
    setChecklist((c) => {
      const next = { ...c };
      if (v === undefined) delete next[key];
      else next[key] = v;
      return next;
    });

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const data = new FormData(e.currentTarget);
        const text = (k: string) => (data.get(k) == null ? null : String(data.get(k)));
        const payload: VisitInput = {
          id: visit?.id,
          projectId: ctx.projectId,
          kind,
          status,
          scheduledOn: status === "SCHEDULED" ? text("date") : (visit?.scheduledOn ?? null),
          doneOn: status === "SCHEDULED" ? null : text("date"),
          technicianUserId: tech && tech !== OUTSIDE ? tech : null,
          technicianName: tech === OUTSIDE ? techName : null,
          technicianPhone: techPhone,
          isFree,
          customerCharge: text("customerCharge"),
          customerPaymentMode: text("customerPaymentMode"),
          customerPaid: paid,
          technicianPay: text("technicianPay"),
          technicianPaymentMode: text("technicianPaymentMode"),
          checklist,
          inverterReadingKwh: text("inverterReadingKwh"),
          outputBeforeKw: text("outputBeforeKw"),
          outputAfterKw: text("outputAfterKw"),
          inverterError: text("inverterError"),
          issuesFound: text("issuesFound"),
          actionTaken: text("actionTaken"),
          followUpNeeded: followUp,
          feedbackRating: rating,
          feedbackComment: text("feedbackComment"),
          skipReason: text("skipReason"),
          notes: text("notes"),
        };
        setPending(true);
        let result: Awaited<ReturnType<typeof saveServiceVisit>>;
        try {
          result = await saveServiceVisit(payload);
        } catch {
          result = { ok: false, error: "Could not save. Check the connection and try again." };
        }
        setPending(false);
        if (!result.ok) return setError({ message: result.error, field: result.field });
        onDone();
        router.refresh();
      }}
    >
      <div className="mb-4 flex flex-wrap gap-1.5" role="radiogroup" aria-label="What happened">
        {(
          [
            ["DONE", "Visit done"],
            ["SCHEDULED", "Booked for later"],
            ["SKIPPED", "Skip this cycle"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={status === value}
            onClick={() => setStatus(value)}
            className={`h-9 cursor-pointer rounded-full border px-3.5 text-[13px] font-semibold ${
              status === value
                ? "border-[var(--orange)] bg-[var(--orange-soft)] text-[var(--orange-text)]"
                : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {!skip ? (
          <div>
            <label className={labelCls} htmlFor="svc-kind">Type of service</label>
            <select id="svc-kind" value={kind} onChange={(e) => setKind(e.target.value as VisitKind)} className={field}>
              {VISIT_KINDS.map((k) => (
                <option key={k} value={k}>{VISIT_KIND_LABEL[k]}</option>
              ))}
            </select>
          </div>
        ) : null}
        <div className={skip ? "sm:col-span-2" : ""}>
          <label className={labelCls} htmlFor="svc-date">
            {status === "SCHEDULED" ? "Booked for" : skip ? "Skipped on" : "Date of visit"}
          </label>
          <input
            id="svc-date"
            name="date"
            type="date"
            required
            key={status}
            defaultValue={
              status === "SCHEDULED"
                ? (visit?.scheduledOn ?? (ctx.suggestedDate && ctx.suggestedDate > today ? ctx.suggestedDate : today))
                : (visit?.doneOn ?? today)
            }
            min={status === "SCHEDULED" ? today : undefined}
            max={status === "SCHEDULED" ? undefined : today}
            className={field}
          />
        </div>

        {skip ? (
          <div className="sm:col-span-2">
            <label className={labelCls} htmlFor="svc-skip">Why is this cycle skipped?</label>
            <textarea
              id="svc-skip"
              name="skipReason"
              rows={2}
              required
              defaultValue={visit?.skipReason ?? ""}
              placeholder="e.g. Customer out of town / panels cleaned by customer / rain washed panels"
              className={area}
            />
            <span className="mt-1 block text-[11.5px] text-[var(--muted)]">
              The next cycle is counted from this date. To stop visits altogether, turn service off in the plan.
            </span>
          </div>
        ) : (
          <>
            <div className={tech === OUTSIDE ? "" : "sm:col-span-2"}>
              <label className={labelCls} htmlFor="svc-tech">
                {done ? "Who went" : "Who will go (optional)"}
              </label>
              <Combobox
                id="svc-tech"
                placeholder="Search staff, or pick an outside cleaner"
                value={tech}
                onChange={(v) => {
                  setTech(v);
                  const staff = ctx.technicians.find((t) => t.id === v);
                  if (staff?.phone) setTechPhone(staff.phone);
                }}
                invalid={error?.field === "technician"}
                options={[
                  ...ctx.technicians.map((t) => ({ value: t.id, label: t.name })),
                  { value: OUTSIDE, label: "Outside cleaner / technician…" },
                ]}
              />
            </div>
            {tech === OUTSIDE ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={labelCls} htmlFor="svc-tech-name">Name</label>
                  <input
                    id="svc-tech-name"
                    list="svc-past-names"
                    value={techName}
                    onChange={(e) => {
                      setTechName(e.target.value);
                      const past = ctx.pastNames.find((p) => p.name === e.target.value);
                      if (past?.phone) setTechPhone(past.phone);
                    }}
                    required={done}
                    className={field}
                  />
                  <datalist id="svc-past-names">
                    {ctx.pastNames.map((p) => (
                      <option key={p.name} value={p.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className={labelCls} htmlFor="svc-tech-phone">Phone</label>
                  <input
                    id="svc-tech-phone"
                    inputMode="tel"
                    value={techPhone}
                    onChange={(e) => setTechPhone(e.target.value)}
                    className={`${field} ref`}
                  />
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {done ? (
        <>
          <Section title="On-site checklist" note="Tap OK or Issue. Leave blank if not checked.">
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setChecklist(Object.fromEntries(CHECKLIST_ITEMS.map((i) => [i.key, true])))}
                className="cursor-pointer text-[12px] font-semibold text-[var(--navy-text)] hover:underline"
              >
                Mark all OK
              </button>
            </div>
            <ul className="divide-y divide-[var(--line-soft)] rounded-lg border border-[var(--line)]">
              {CHECKLIST_ITEMS.map((item) => {
                const v = checklist[item.key];
                return (
                  <li key={item.key} className="flex items-center gap-3 px-3 py-2">
                    <span className="min-w-0 flex-1 text-[13.5px]">{item.label}</span>
                    {([true, false] as const).map((opt) => (
                      <button
                        key={String(opt)}
                        type="button"
                        aria-pressed={v === opt}
                        onClick={() => setItem(item.key, v === opt ? undefined : opt)}
                        className={`h-7 cursor-pointer rounded-md border px-2.5 text-[12px] font-bold ${
                          v === opt
                            ? opt
                              ? "border-[var(--green-border)] bg-[var(--green-soft)] text-[var(--green-text)]"
                              : "border-[var(--red-border)] bg-[var(--red-soft)] text-[var(--red-text)]"
                            : "border-[var(--line)] text-[var(--muted)]"
                        }`}
                      >
                        {opt ? "OK" : "Issue"}
                      </button>
                    ))}
                  </li>
                );
              })}
            </ul>
          </Section>

          <Section title="Readings" note="Output before and after cleaning shows the customer the difference.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Num name="inverterReadingKwh" label="Inverter total (kWh)" value={visit?.inverterReadingKwh} placeholder="4,820" />
              <Num name="outputBeforeKw" label="Output before (kW)" value={visit?.outputBeforeKw} placeholder="2.1" />
              <Num name="outputAfterKw" label="Output after (kW)" value={visit?.outputAfterKw} placeholder="2.6" />
            </div>
          </Section>

          <Section title="Findings">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className={labelCls} htmlFor="svc-issues">Issues found</label>
                <textarea id="svc-issues" name="issuesFound" rows={2} defaultValue={visit?.issuesFound ?? ""} placeholder="e.g. One MC4 connector loose, bird nest under array" className={area} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls} htmlFor="svc-action">Work done / action taken</label>
                <textarea id="svc-action" name="actionTaken" rows={2} defaultValue={visit?.actionTaken ?? ""} placeholder="e.g. Cleaned 8 panels, tightened connector, removed nest" className={area} />
              </div>
              <div>
                <label className={labelCls} htmlFor="svc-err">Inverter fault code</label>
                <input id="svc-err" name="inverterError" defaultValue={visit?.inverterError ?? ""} placeholder="none" className={`${field} ref`} />
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 self-end pb-2.5 text-[13.5px] font-semibold">
                <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} className="h-4.5 w-4.5 accent-[var(--orange)]" />
                Needs a follow-up visit
              </label>
            </div>
          </Section>

          {ctx.money ? (
            <Section title="Money" note="Only admins see this. Technician pay is also booked as an expense on this project.">
              <label className="mb-3 flex cursor-pointer items-center gap-2.5 text-[13.5px] font-semibold">
                <input type="checkbox" checked={isFree} onChange={(e) => setIsFree(e.target.checked)} className="h-4.5 w-4.5 accent-[var(--orange)]" />
                Free service {ctx.inFreePeriod ? "(inside free O&M period)" : "(goodwill)"}
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {!isFree ? (
                  <div className="rounded-lg border border-[var(--line)] p-3">
                    <div className="mb-2 text-[12.5px] font-bold">Paid by customer</div>
                    <input
                      name="customerCharge"
                      inputMode="decimal"
                      aria-label="Amount paid by customer"
                      defaultValue={visit?.customerCharge ?? ctx.chargePerVisit ?? ""}
                      placeholder="₹ 500"
                      className={`${field} ref mb-2`}
                    />
                    <div className="flex items-center gap-2">
                      <select name="customerPaymentMode" aria-label="How the customer paid" defaultValue={visit?.customerPaymentMode ?? "UPI"} className={`${field} h-9 text-[13.5px]`}>
                        {PAID_OUT_MODES.map((m) => (
                          <option key={m} value={m}>{RECEIVED_MODE_LABELS[m]}</option>
                        ))}
                      </select>
                      <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[12.5px] font-semibold">
                        <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="accent-[var(--orange)]" />
                        Received
                      </label>
                    </div>
                  </div>
                ) : null}
                <div className={`rounded-lg border border-[var(--line)] p-3 ${isFree ? "sm:col-span-2" : ""}`}>
                  <div className="mb-2 text-[12.5px] font-bold">Paid to technician / cleaner</div>
                  <input
                    name="technicianPay"
                    inputMode="decimal"
                    aria-label="Amount paid to technician"
                    defaultValue={visit?.technicianPay ?? ""}
                    placeholder="₹ 300"
                    className={`${field} ref mb-2`}
                  />
                  <select name="technicianPaymentMode" aria-label="How the technician was paid" defaultValue={visit?.technicianPaymentMode ?? "CASH"} className={`${field} h-9 text-[13.5px]`}>
                    {PAID_OUT_MODES.map((m) => (
                      <option key={m} value={m}>{RECEIVED_MODE_LABELS[m]}</option>
                    ))}
                  </select>
                </div>
              </div>
            </Section>
          ) : null}

          <Section title="Customer feedback">
            <div className="mb-2.5 flex items-center gap-1" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} star${n > 1 ? "s" : ""}`}
                  onClick={() => setRating(rating === n ? null : n)}
                  className="cursor-pointer p-0.5"
                >
                  <Star
                    size={24}
                    className={rating && n <= rating ? "fill-[var(--gold)] text-[var(--gold)]" : "text-[var(--line)]"}
                    aria-hidden
                  />
                </button>
              ))}
              <span className="ml-2 text-[12.5px] text-[var(--muted)]">{rating ? `${rating}/5` : "Not asked yet"}</span>
            </div>
            <textarea name="feedbackComment" rows={2} aria-label="Customer comment" defaultValue={visit?.feedbackComment ?? ""} placeholder="What the customer said" className={area} />
          </Section>
        </>
      ) : null}

      {!skip ? (
        <div className="mt-3.5">
          <label className={labelCls} htmlFor="svc-notes">Notes</label>
          <textarea id="svc-notes" name="notes" rows={2} defaultValue={visit?.notes ?? ""} placeholder={status === "SCHEDULED" ? "e.g. Call before 9 am, gate code 1234" : ""} className={area} />
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3.5 rounded-lg border border-[var(--red-border)] bg-[var(--red-surface)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--red-text)]">
          {error.message}
        </p>
      ) : null}

      <div className="mt-4 flex gap-2">
        <button type="submit" disabled={pending} className="h-11 cursor-pointer rounded-lg bg-[var(--orange)] px-5 text-sm font-bold text-[var(--orange-ink)] disabled:opacity-60">
          {pending ? "Saving…" : status === "SCHEDULED" ? "Book visit" : skip ? "Skip cycle" : "Save visit"}
        </button>
        <button type="button" onClick={onDone} className="h-11 cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--surface)] px-5 text-sm font-semibold">
          Cancel
        </button>
      </div>
    </form>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <fieldset className="mt-5 border-t border-[var(--line-soft)] pt-4">
      <legend className="sr-only">{title}</legend>
      <div className="mb-2.5">
        <div className="text-[14px] font-bold">{title}</div>
        {note ? <div className="text-[12px] text-[var(--muted)]">{note}</div> : null}
      </div>
      {children}
    </fieldset>
  );
}

function Num({ name, label, value, placeholder }: { name: string; label: string; value?: number | null; placeholder: string }) {
  return (
    <div>
      <label className={labelCls} htmlFor={`svc-${name}`}>{label}</label>
      <input id={`svc-${name}`} name={name} inputMode="decimal" defaultValue={value ?? ""} placeholder={placeholder} className={`${field} ref`} />
    </div>
  );
}

export function DeleteVisitButton({ id, summary }: { id: string; summary: string }) {
  const router = useRouter();
  const ask = useConfirm();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Remove ${summary}`}
      title="Remove"
      onClick={async () => {
        const answer = await ask({
          title: "Remove this visit?",
          body: `${summary}. Any technician payment booked for it is removed from expenses too.`,
          confirmLabel: "Remove",
          reason: { label: "Why", placeholder: "e.g. Recorded twice" },
        });
        if (!answer.confirmed) return;
        setPending(true);
        const result = await deleteServiceVisit(id, answer.reason);
        setPending(false);
        if (!result.ok) alert(result.error);
        router.refresh();
      }}
      className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--red-soft)] hover:text-[var(--red-text)] disabled:opacity-50"
    >
      <Trash2 size={14} aria-hidden />
    </button>
  );
}
