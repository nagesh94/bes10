"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveServicePlan } from "@/app/actions/service";
import type { ServicePlanView } from "@/lib/service/load";

const field =
  "h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-[14.5px] text-[var(--ink)] outline-none focus:border-[var(--orange)]";
const labelCls = "mb-1.5 block text-xs font-semibold text-[var(--muted)]";

/**
 * How often this customer is visited, until when it is free, and whether
 * visits are on at all. Pausing keeps them on the list but quiet until the
 * date; turning service off takes them off the due list entirely.
 */
export function PlanForm({
  projectId,
  plan,
  money,
  commissionedOn,
}: {
  projectId: string;
  plan: ServicePlanView;
  money: boolean;
  commissionedOn: string | null;
}) {
  const router = useRouter();
  const [active, setActive] = useState(plan.active);
  const [pause, setPause] = useState(!!plan.pausedUntil);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg(null);
        const d = new FormData(e.currentTarget);
        const s = (k: string) => (d.get(k) == null ? null : String(d.get(k)));
        setPending(true);
        let r: Awaited<ReturnType<typeof saveServicePlan>>;
        try {
          r = await saveServicePlan({
            projectId,
            active,
            cycleMinDays: Number(s("cycleMinDays")),
            cycleMaxDays: Number(s("cycleMaxDays")),
            freeUntil: s("freeUntil"),
            chargePerVisit: s("chargePerVisit"),
            pausedUntil: pause ? s("pausedUntil") : null,
            pauseReason: pause ? s("pauseReason") : null,
            notes: s("notes"),
          });
        } catch {
          r = { ok: false, error: "Could not save. Try again." };
        }
        setPending(false);
        setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error });
        if (r.ok) router.refresh();
      }}
      className="space-y-3.5"
    >
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--line)] px-3 py-2.5">
        <span>
          <span className="block text-[13.5px] font-bold">Service visits on</span>
          <span className="block text-[12px] text-[var(--muted)]">Off removes this customer from the due list.</span>
        </span>
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-5 w-5 accent-[var(--orange)]" />
      </label>

      <div>
        <span className={labelCls}>Cycle — next visit due between</span>
        <div className="flex items-center gap-2">
          <input name="cycleMinDays" type="number" min={7} max={365} defaultValue={plan.cycleMinDays} aria-label="From (days)" className={`${field} ref w-20`} />
          <span className="text-[13px] text-[var(--muted)]">and</span>
          <input name="cycleMaxDays" type="number" min={7} max={400} defaultValue={plan.cycleMaxDays} aria-label="To (days)" className={`${field} ref w-20`} />
          <span className="text-[13px] text-[var(--muted)]">days after the last visit</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="plan-free">Free service until</label>
          <input id="plan-free" name="freeUntil" type="date" defaultValue={plan.freeUntil ?? ""} className={field} />
          <span className="mt-1 block text-[11.5px] text-[var(--muted)]">
            {plan.freeUntilDefault
              ? commissionedOn
                ? "Default: 5 years from commissioning (PM Surya Ghar O&M)."
                : "Set once commissioned — defaults to 5 years."
              : "Set by hand."}
          </span>
        </div>
        {money ? (
          <div>
            <label className={labelCls} htmlFor="plan-charge">Charge per visit after that (₹)</label>
            <input id="plan-charge" name="chargePerVisit" inputMode="decimal" defaultValue={plan.chargePerVisit ?? ""} placeholder="500" className={`${field} ref`} />
          </div>
        ) : null}
      </div>

      <div className="rounded-lg border border-[var(--line)] px-3 py-2.5">
        <label className="flex cursor-pointer items-center gap-2.5 text-[13.5px] font-bold">
          <input type="checkbox" checked={pause} onChange={(e) => setPause(e.target.checked)} className="h-4.5 w-4.5 accent-[var(--orange)]" />
          Pause visits for a while
        </label>
        {pause ? (
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-[10rem_1fr]">
            <input name="pausedUntil" type="date" required defaultValue={plan.pausedUntil ?? ""} aria-label="Paused until" className={field} />
            <input name="pauseReason" required defaultValue={plan.pauseReason ?? ""} placeholder="Why — e.g. house under renovation" aria-label="Pause reason" className={field} />
          </div>
        ) : null}
      </div>

      <div>
        <label className={labelCls} htmlFor="plan-notes">Site notes for the technician</label>
        <textarea
          id="plan-notes"
          name="notes"
          rows={2}
          defaultValue={plan.notes ?? ""}
          placeholder="e.g. Ladder needed, water tap on roof, call wife's number"
          className="w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[14.5px] outline-none focus:border-[var(--orange)]"
        />
      </div>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="h-10 cursor-pointer rounded-lg bg-[var(--navy)] px-4 text-[13.5px] font-bold text-[var(--navy-ink)] disabled:opacity-60">
          {pending ? "Saving…" : "Save plan"}
        </button>
        {msg ? (
          <span role="status" className={`text-[13px] font-semibold ${msg.ok ? "text-[var(--green-text)]" : "text-[var(--red-text)]"}`}>
            {msg.text}
          </span>
        ) : null}
      </div>
    </form>
  );
}
