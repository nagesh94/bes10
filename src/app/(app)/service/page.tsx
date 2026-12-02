import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CalendarClock, CalendarPlus, CheckCircle2, Clock, Star, Wallet } from "lucide-react";
import { Panel } from "@/components/dashboard/fleet";
import { FinanceFilters } from "@/components/finance/finance-filters";
import { ListPager } from "@/components/shell/list-controls";
import { DueBlock } from "@/components/service/due-block";
import { VisitDialog, type VisitContext } from "@/components/service/visit-form";
import { Stars, VisitTimeline, fmtDay } from "@/components/service/visit-timeline";
import { compact, inr, paginate, readPaging } from "@/lib/finance/ledger";
import { loadPastTechnicianNames, loadServiceBoard, loadTechnicians, type ServiceCustomer } from "@/lib/service/load";
import { DUE_LABEL, SOON_DAYS, addDays, type DueState } from "@/lib/service/schedule";
import { can } from "@/lib/rbac/permissions";
import { getActor } from "@/lib/session";

/**
 * The service desk.
 *
 * Opens on the work list — every customer whose cleaning is overdue, due or
 * coming up, the ones to phone first at the top — with the visit log and a
 * per-technician tally behind tabs. Booking, recording and skipping happen
 * from the row, so a morning's calls never leave this page.
 */

export const metadata: Metadata = { title: "Service" };

type Raw = Record<string, string | string[] | undefined>;
const one = (raw: Raw, k: string) => ((Array.isArray(raw[k]) ? raw[k]![0] : raw[k]) as string | undefined)?.trim() ?? "";

const VIEWS = [
  { key: "due", label: "Due list" },
  { key: "all", label: "All customers" },
  { key: "visits", label: "Visit log" },
  { key: "team", label: "Technicians" },
] as const;
type View = (typeof VIEWS)[number]["key"];

const WORK_STATES: DueState[] = ["OVERDUE", "DUE", "FIRST", "SCHEDULED", "SOON"];

export default async function ServicePage({ searchParams }: { searchParams: Promise<Raw> }) {
  const actor = await getActor();
  if (!actor || !can(actor, "service.read")) notFound();
  const canWrite = can(actor, "service.write");

  const raw = await searchParams;
  const view: View = (VIEWS.map((v) => v.key) as string[]).includes(one(raw, "view")) ? (one(raw, "view") as View) : "due";
  const q = one(raw, "q").slice(0, 80).toLowerCase();
  const state = one(raw, "state");
  const paging = readPaging(raw);

  const [board, technicians, pastNames] = await Promise.all([
    loadServiceBoard(),
    canWrite ? loadTechnicians() : Promise.resolve([]),
    canWrite ? loadPastTechnicianNames() : Promise.resolve([]),
  ]);
  const { today, money, customers, visits, nameBy } = board;
  const month = today.slice(0, 7);
  const byId = new Map(customers.map((c) => [c.projectId, c]));

  const ctxFor = (c: ServiceCustomer): VisitContext => ({
    projectId: c.projectId,
    customerName: `${c.name} · ${c.code}`,
    technicians,
    pastNames,
    money,
    inFreePeriod: c.inFreePeriod,
    chargePerVisit: c.plan.chargePerVisit,
    suggestedDate: c.due.dueFrom,
  });

  // ── Figures ──
  const count = (s: DueState) => customers.filter((c) => c.due.state === s).length;
  const weekEnd = addDays(today, 7);
  const bookedThisWeek = visits.filter((v) => v.status === "SCHEDULED" && v.scheduledOn && v.scheduledOn <= weekEnd).length;
  const doneMonth = visits.filter((v) => v.status === "DONE" && v.doneOn?.startsWith(month));
  const skippedMonth = visits.filter((v) => v.status === "SKIPPED" && v.doneOn?.startsWith(month)).length;
  const since90 = addDays(today, -90);
  const rated = visits.filter((v) => v.status === "DONE" && v.feedbackRating && (v.doneOn ?? "") >= since90);
  const avgRating = rated.length ? rated.reduce((s, v) => s + v.feedbackRating!, 0) / rated.length : null;
  const followUps = visits.filter((v) => v.status === "DONE" && v.followUpNeeded).length;
  const revenueMonth = doneMonth.reduce((s, v) => s + (v.customerCharge ?? 0), 0);
  const costMonth = doneMonth.reduce((s, v) => s + (v.technicianPay ?? 0), 0);
  const unpaid = visits
    .filter((v) => v.status === "DONE" && v.customerCharge && !v.customerPaid)
    .reduce((s, v) => s + (v.customerCharge ?? 0), 0);

  const tiles = [
    { Icon: AlertTriangle, label: "Overdue", value: String(count("OVERDUE")), hint: "past the 45-day window", href: "/service?state=OVERDUE", tone: count("OVERDUE") ? "text-[var(--red-text)]" : "" },
    { Icon: Clock, label: "Due now", value: String(count("DUE") + count("FIRST")), hint: `window open · ${count("SOON")} due in ${SOON_DAYS} days`, href: "/service?state=DUE" },
    { Icon: CalendarClock, label: "Booked this week", value: String(bookedThisWeek), hint: `${count("SCHEDULED")} customers booked`, href: "/service?state=SCHEDULED" },
    { Icon: CheckCircle2, label: "Done this month", value: String(doneMonth.length), hint: `${doneMonth.filter((v) => v.isFree).length} free · ${skippedMonth} skipped`, href: "/service?view=visits" },
    { Icon: Star, label: "Feedback (90 days)", value: avgRating ? `${avgRating.toFixed(1)}/5` : "—", hint: `${rated.length} rated · ${followUps} follow-ups`, href: "/service?view=visits" },
    ...(money
      ? [{ Icon: Wallet, label: "This month", value: `₹${compact(revenueMonth - costMonth)}`, hint: `₹${compact(revenueMonth)} in − ₹${compact(costMonth)} to technicians${unpaid ? ` · ₹${compact(unpaid)} due` : ""}`, href: "/service?view=team" }]
      : []),
  ];

  // ── Customer lists ──
  const matchQ = (c: ServiceCustomer) =>
    !q || `${c.name} ${c.code} ${c.phone} ${c.address ?? ""} ${c.lastVisit?.technicianName ?? ""}`.toLowerCase().includes(q);
  const stateMatch = (c: ServiceCustomer) =>
    !state ? true : state === "DUE" ? c.due.state === "DUE" || c.due.state === "FIRST" : c.due.state === state;
  const listed = customers.filter((c) => {
    if (!matchQ(c) || !stateMatch(c)) return false;
    if (view === "due" && !state) return WORK_STATES.includes(c.due.state);
    return true;
  });
  const visitRows = visits
    .filter((v) => {
      if (!q) return true;
      const c = byId.get(v.projectId);
      return `${c?.name ?? ""} ${c?.code ?? ""} ${v.technicianName ?? ""} ${v.issuesFound ?? ""} ${v.feedbackComment ?? ""}`.toLowerCase().includes(q);
    })
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  // ── Per technician ──
  const team = new Map<string, { visits: number; month: number; ratings: number[]; pay: number; followUps: number; last: string }>();
  for (const v of visits) {
    if (v.status !== "DONE" || !v.technicianName) continue;
    const t = team.get(v.technicianName) ?? { visits: 0, month: 0, ratings: [], pay: 0, followUps: 0, last: "" };
    t.visits += 1;
    if (v.doneOn?.startsWith(month)) t.month += 1;
    if (v.feedbackRating) t.ratings.push(v.feedbackRating);
    t.pay += v.technicianPay ?? 0;
    if (v.followUpNeeded) t.followUps += 1;
    if ((v.doneOn ?? "") > t.last) t.last = v.doneOn ?? "";
    team.set(v.technicianName, t);
  }
  const teamList = [...team.entries()].sort((a, b) => b[1].month - a[1].month || b[1].visits - a[1].visits);

  const pageCustomers = paginate(listed, paging);
  const pageVisits = paginate(visitRows, paging);
  const tabHref = (k: View) => (k === "due" ? "/service" : `/service?view=${k}`);

  return (
    <main className="mx-auto max-w-[1280px] px-4 pt-5 pb-14 sm:px-6">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-60 flex-1">
          <h1 className="mb-1 text-[25px] font-bold tracking-[-0.02em]">Service &amp; maintenance</h1>
          <p className="text-sm text-[var(--muted)]">
            Panel cleaning and O&amp;M for every commissioned customer. Each next visit falls due 30–45 days after the last.
          </p>
        </div>
      </div>

      <section className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(165px,1fr))] gap-3">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-4.5 py-4 text-[var(--ink)] no-underline shadow-[var(--shadow-card)] hover:border-[var(--orange-border)]">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--muted)]">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-[var(--surface-2)] text-[var(--navy-text)]">
                <t.Icon size={15} strokeWidth={2.2} aria-hidden />
              </span>
              {t.label}
            </div>
            <div className={`num mt-2.5 text-[24px] leading-tight font-extrabold ${"tone" in t ? t.tone : ""}`}>{t.value}</div>
            <div className="mt-0.5 truncate text-[12px] text-[var(--muted)]" title={t.hint}>{t.hint}</div>
          </Link>
        ))}
      </section>

      <nav className="mb-3 flex flex-wrap gap-0.5 border-b border-[var(--line)]" aria-label="Service views">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={tabHref(v.key)}
            aria-current={view === v.key ? "page" : undefined}
            className={
              view === v.key
                ? "px-3.5 py-2.5 text-sm font-semibold text-[var(--ink)] no-underline shadow-[inset_0_-2.5px_0_var(--orange)]"
                : "px-3.5 py-2.5 text-sm font-medium text-[var(--muted)] no-underline hover:text-[var(--ink)]"
            }
          >
            {v.label}
          </Link>
        ))}
      </nav>

      {view !== "team" ? (
        <FinanceFilters
          placeholder={view === "visits" ? "Search customer, technician, issue, feedback…" : "Search customer, code, phone, address…"}
          showDates={false}
          per={view === "visits" ? pageVisits.per : pageCustomers.per}
          filters={
            view === "visits"
              ? []
              : [
                  {
                    name: "state",
                    anyLabel: view === "due" ? "Needs action" : "Any status",
                    options: (["OVERDUE", "DUE", "SCHEDULED", "SOON", "UPCOMING", "PAUSED", "OFF"] as DueState[]).map((s) => ({ value: s, label: DUE_LABEL[s] })),
                  },
                ]
          }
        />
      ) : null}

      {view === "visits" ? (
        <Panel title="Visit log" note={`${visitRows.length} entries`} className="overflow-hidden">
          <VisitTimeline
            visits={pageVisits.items}
            ctx={canWrite ? (pid) => ctxFor(byId.get(pid) ?? fallbackCustomer(pid)) : null}
            canWrite={canWrite}
            showCustomer={nameBy}
          />
          <div className="border-t border-[var(--line-soft)] px-5 pb-3.5">
            <ListPager total={visitRows.length} page={pageVisits.page} per={pageVisits.per} noun="visits" />
          </div>
        </Panel>
      ) : view === "team" ? (
        <Panel title="Technicians & cleaners" note="completed visits, all time" className="overflow-hidden">
          {teamList.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13px] text-[var(--muted)]">No visit recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--surface-2)] text-[11.5px] font-bold tracking-[0.04em] text-[var(--muted)] uppercase">
                    <th className="px-5 py-2.5">Name</th>
                    <th className="px-3 py-2.5 text-right">This month</th>
                    <th className="px-3 py-2.5 text-right">All visits</th>
                    <th className="px-3 py-2.5">Feedback</th>
                    <th className="px-3 py-2.5 text-right">Follow-ups</th>
                    <th className="px-3 py-2.5">Last visit</th>
                    {money ? <th className="px-3 py-2.5 text-right">Paid</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {teamList.map(([name, t]) => {
                    const avg = t.ratings.length ? t.ratings.reduce((a, b) => a + b, 0) / t.ratings.length : null;
                    return (
                      <tr key={name} className="border-b border-[var(--line-soft)] last:border-b-0">
                        <td className="px-5 py-3 text-[13.5px] font-semibold">{name}</td>
                        <td className="num px-3 py-3 text-right text-[14px] font-bold">{t.month}</td>
                        <td className="num px-3 py-3 text-right text-[13.5px]">{t.visits}</td>
                        <td className="px-3 py-3 text-[12.5px]">{avg ? <><Stars value={avg} /> <span className="ref">{avg.toFixed(1)} ({t.ratings.length})</span></> : "—"}</td>
                        <td className="num px-3 py-3 text-right text-[13.5px]">{t.followUps || "—"}</td>
                        <td className="px-3 py-3 text-[13px]">{fmtDay(t.last || null)}</td>
                        {money ? <td className="num px-3 py-3 text-right text-[13.5px] font-bold">{inr(t.pay)}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ) : (
        <Panel
          title={view === "due" ? "Who to visit" : "All customers"}
          note={view === "due" ? "overdue first, then due, booked and coming up" : `${listed.length} customers`}
          className="overflow-hidden"
        >
          {listed.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13px] text-[var(--muted)]">
              {customers.length === 0
                ? "No customers yet. A project appears here once it is marked Customer."
                : view === "due" && !state && !q
                  ? "Nothing due. Every customer is serviced or booked."
                  : "Nothing matches these filters."}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--line-soft)]">
              {pageCustomers.items.map((c) => (
                <li key={c.projectId} className="flex flex-wrap items-start gap-x-5 gap-y-3 px-5 py-3.5">
                  <div className="min-w-56 flex-[1.3]">
                    <Link href={`/projects/${c.projectId}/service`} className="text-[14.5px] font-bold text-[var(--ink)] no-underline hover:underline">
                      {c.name}
                    </Link>
                    <div className="mt-0.5 text-[12px] text-[var(--muted)]">
                      <span className="ref">{c.code}</span>
                      {c.plantKw ? ` · ${c.plantKw}` : ""}
                      {" · "}
                      <a href={`tel:${c.phone}`} className="ref text-[var(--muted)]">{c.phone}</a>
                    </div>
                    {c.address ? <div className="max-w-80 truncate text-[12px] text-[var(--muted)]">{c.address}</div> : null}
                  </div>
                  <div className="min-w-52 flex-[1.2]">
                    <DueBlock due={c.due} />
                  </div>
                  <div className="min-w-40 flex-1 text-[12.5px]">
                    <div className="font-semibold">{c.lastVisit ? `Last: ${fmtDay(c.lastVisit.doneOn)}` : "Never visited"}</div>
                    <div className="text-[var(--muted)]">
                      {c.lastVisit?.technicianName ?? ""}
                      {c.avgRating ? <> · <Stars value={c.avgRating} /></> : null}
                    </div>
                    <div className={`mt-0.5 text-[11.5px] font-semibold ${c.inFreePeriod ? "text-[var(--green-text)]" : "text-[var(--gold-text)]"}`}>
                      {c.inFreePeriod ? `Free until ${fmtDay(c.plan.freeUntil)}` : c.plan.freeUntil ? "Paid service" : "Free period not set"}
                    </div>
                  </div>
                  {canWrite && c.due.state !== "OFF" ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {c.nextBooked ? (
                        <VisitDialog ctx={ctxFor(c)} mode="edit" visit={c.nextBooked} />
                      ) : (
                        <VisitDialog ctx={ctxFor(c)} mode="book" size="sm" />
                      )}
                      {!c.nextBooked ? <VisitDialog ctx={ctxFor(c)} mode="record" size="sm" /> : null}
                      <VisitDialog ctx={ctxFor(c)} mode="skip" size="sm" />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-[var(--line-soft)] px-5 pb-3.5">
            <ListPager total={listed.length} page={pageCustomers.page} per={pageCustomers.per} noun="customers" />
          </div>
        </Panel>
      )}

      {view === "due" ? (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
          <CalendarPlus size={13} aria-hidden /> Change a customer&rsquo;s cycle, free period or pause it from their own service page.
        </p>
      ) : null}
    </main>
  );
}

/** A visit whose project is no longer a customer still needs an edit context. */
function fallbackCustomer(projectId: string): ServiceCustomer {
  return {
    projectId,
    code: "",
    name: "",
    phone: "",
    address: null,
    plantKw: null,
    commissionedOn: null,
    plan: { active: true, cycleMinDays: 30, cycleMaxDays: 45, freeUntil: null, freeUntilDefault: true, chargePerVisit: null, pausedUntil: null, pauseReason: null, notes: null },
    due: { state: "FIRST", dueFrom: null, dueBy: null, days: null },
    inFreePeriod: true,
    lastVisit: null,
    nextBooked: null,
    visitsDone: 0,
    openFollowUps: 0,
    avgRating: null,
  };
}
