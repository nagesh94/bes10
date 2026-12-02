import { notFound } from "next/navigation";
import { MessageCircle, Phone } from "lucide-react";
import { Panel } from "@/components/dashboard/fleet";
import { StageShell } from "@/components/projects/stage-shell";
import { PlanForm } from "@/components/service/plan-form";
import { VisitDialog, type VisitContext } from "@/components/service/visit-form";
import { Stars, VisitTimeline, fmtDay } from "@/components/service/visit-timeline";
import { inr } from "@/lib/finance/ledger";
import { loadCustomerService, loadPastTechnicianNames, loadTechnicians } from "@/lib/service/load";
import { DueBlock } from "@/components/service/due-block";
import { can } from "@/lib/rbac/permissions";
import { getActor } from "@/lib/session";

/**
 * One customer's after-sales service: where the cycle stands, the plan
 * (how often, free until when, paused or not), and every visit so far.
 */
export default async function ProjectServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  if (!actor || !can(actor, "service.read")) notFound();
  const canWrite = can(actor, "service.write");

  const [data, technicians, pastNames] = await Promise.all([
    loadCustomerService(id),
    canWrite ? loadTechnicians() : Promise.resolve([]),
    canWrite ? loadPastTechnicianNames() : Promise.resolve([]),
  ]);
  if (!data) notFound();
  const { customer: c, visits, money } = data;

  const ctx: VisitContext = {
    projectId: c.projectId,
    customerName: `${c.name} · ${c.code}`,
    technicians,
    pastNames,
    money,
    inFreePeriod: c.inFreePeriod,
    chargePerVisit: c.plan.chargePerVisit,
    suggestedDate: c.due.dueFrom,
  };

  const done = visits.filter((v) => v.status === "DONE");
  const charged = done.reduce((s, v) => s + (v.customerCharge ?? 0), 0);
  const unpaid = done.filter((v) => v.customerCharge && !v.customerPaid).reduce((s, v) => s + (v.customerCharge ?? 0), 0);
  const techCost = done.reduce((s, v) => s + (v.technicianPay ?? 0), 0);
  const phone = c.phone.replace(/\D/g, "").slice(-10);
  const reminder = encodeURIComponent(
    `Namaste ${c.name}, your solar panel cleaning / maintenance is due${c.due.dueFrom ? ` from ${fmtDay(c.due.dueFrom)}` : ""}. Please let us know a convenient day. — BHIM Energy Solutions`,
  );

  return (
    <StageShell
      projectId={id}
      stageNo={null}
      title="Service & maintenance"
      note="Panel cleaning and maintenance visits after commissioning — who went, what was found, what it cost, and when the next one is due."
      actions={
        canWrite && data.lifecycleStage === "CUSTOMER" ? (
          <div className="flex flex-wrap gap-2">
            <VisitDialog ctx={ctx} mode="skip" />
            <VisitDialog ctx={ctx} mode="book" />
            <VisitDialog ctx={ctx} mode="record" />
          </div>
        ) : null
      }
    >
      {data.lifecycleStage !== "CUSTOMER" ? (
        <p className="mb-4 rounded-lg border border-[var(--amber-border)] bg-[var(--amber-surface)] px-4 py-3 text-[13px] text-[var(--amber-text)]">
          Service starts once this project is a customer (commissioned). It is still a {data.lifecycleStage.toLowerCase()}.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <div className="space-y-4">
          <Panel title="Next service">
            <div className="px-5 py-4">
              <DueBlock due={c.due} />
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
                <Item k="Last visit" v={c.lastVisit ? `${fmtDay(c.lastVisit.doneOn)} · ${c.lastVisit.technicianName ?? ""}` : "None yet"} />
                <Item k="Commissioned" v={fmtDay(c.commissionedOn)} />
                <Item k="Free service until" v={c.plan.freeUntil ? `${fmtDay(c.plan.freeUntil)}${c.inFreePeriod ? "" : " (ended)"}` : "—"} />
                <Item k="Cycle" v={`${c.plan.cycleMinDays}–${c.plan.cycleMaxDays} days`} />
                <Item k="Visits done" v={String(c.visitsDone)} />
                <div>
                  <dt className="text-[11.5px] font-semibold text-[var(--muted)]">Avg. feedback</dt>
                  <dd className="mt-0.5 font-semibold">{c.avgRating ? <><Stars value={c.avgRating} /> <span className="ref text-[12px]">{c.avgRating.toFixed(1)}</span></> : "—"}</dd>
                </div>
                {money ? (
                  <>
                    <Item k="Collected from customer" v={inr(charged - unpaid)} />
                    <Item k="Paid to technicians" v={inr(techCost)} />
                    {unpaid ? <Item k="Not yet received" v={inr(unpaid)} danger /> : null}
                  </>
                ) : null}
              </dl>
              {c.openFollowUps ? (
                <p className="mt-3 rounded-lg bg-[var(--red-soft)] px-3 py-2 text-[12.5px] font-semibold text-[var(--red-text)]">
                  {c.openFollowUps} visit{c.openFollowUps > 1 ? "s" : ""} flagged for follow-up.
                </p>
              ) : null}
              {phone.length === 10 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <a href={`tel:+91${phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 text-[12.5px] font-semibold text-[var(--ink)] no-underline hover:bg-[var(--surface-2)]">
                    <Phone size={14} aria-hidden /> Call
                  </a>
                  <a href={`https://wa.me/91${phone}?text=${reminder}`} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 text-[12.5px] font-semibold text-[var(--ink)] no-underline hover:bg-[var(--surface-2)]">
                    <MessageCircle size={14} aria-hidden /> WhatsApp reminder
                  </a>
                </div>
              ) : null}
            </div>
          </Panel>

          <Panel title="Service plan">
            <div className="px-5 py-4">
              {canWrite ? (
                <PlanForm projectId={c.projectId} plan={c.plan} money={money} commissionedOn={c.commissionedOn} />
              ) : (
                <p className="text-[13px] text-[var(--muted)]">{c.plan.active ? "On service." : "Service is off."}</p>
              )}
            </div>
          </Panel>
        </div>

        <Panel title="Service history" note={`${visits.length} entr${visits.length === 1 ? "y" : "ies"}`} className="self-start overflow-hidden">
          <VisitTimeline visits={visits} ctx={canWrite ? ctx : null} canWrite={canWrite} />
        </Panel>
      </div>
    </StageShell>
  );
}

function Item({ k, v, danger }: { k: string; v: string; danger?: boolean }) {
  return (
    <div>
      <dt className="text-[11.5px] font-semibold text-[var(--muted)]">{k}</dt>
      <dd className={`mt-0.5 font-semibold ${danger ? "text-[var(--red-text)]" : ""}`}>{v}</dd>
    </div>
  );
}
