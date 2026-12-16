import Link from "next/link";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { applicationDetails, contacts, projects } from "@/lib/db/schema";
import { isWorking } from "@/lib/projects/live";
import { installDeadline, isoDay, portalDay } from "@/lib/portal/deadline";
import { todayIST } from "@/lib/service/schedule";
import { DeadlineBadge } from "@/components/projects/deadline-badge";
import { Panel } from "./fleet";
import { Empty, PanelHead } from "./ops";

/**
 * Every job still waiting for its installation details on the national
 * portal, most urgent first — overdue at the top, then by days left.
 *
 * Submitted with no portal installation date is the whole test; a job whose
 * details are on the portal drops off by itself the next time the portal
 * export is imported, or when someone types the date into stage 1.
 */
export async function PortalDeadlines() {
  const [d, rows] = await Promise.all([
    getTranslations("dashboard.deadlines"),
    db
      .select({
        id: projects.id,
        code: projects.code,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        submitted: applicationDetails.portalSubmittedOn,
      })
      .from(applicationDetails)
      .innerJoin(projects, eq(projects.id, applicationDetails.projectId))
      .innerJoin(contacts, eq(contacts.id, projects.contactId))
      .where(
        and(
          isNotNull(applicationDetails.portalSubmittedOn),
          isNull(applicationDetails.portalInstallationOn),
          isNull(projects.closedAt),
          isWorking(),
        ),
      ),
  ]);

  const today = todayIST();
  const open = rows
    .map((r) => ({ ...r, deadline: installDeadline(isoDay(r.submitted), null, today) }))
    .filter((r) => r.deadline.kind === "open")
    .sort(
      (a, b) =>
        (a.deadline.kind === "open" ? a.deadline.daysLeft : 0) -
        (b.deadline.kind === "open" ? b.deadline.daysLeft : 0),
    );

  return (
    <Panel className="mb-4">
      <PanelHead title={d("title")} note={d("blurb")}/>
      {open.length === 0 ? (
        <Empty>{d("none")}</Empty>
      ) : (
        <ul className="grid gap-x-6 px-5 py-2 sm:grid-cols-2 xl:grid-cols-3">
          {open.map((r) => (
            <li key={r.id} className="border-b border-[var(--line-soft)] py-2.5 last:border-b-0">
              <Link href={`/projects/${r.id}`} className="flex items-center gap-3 no-underline">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold text-[var(--ink)]">
                    {`${r.firstName} ${r.lastName ?? ""}`.trim()}
                  </span>
                  <span className="ref block text-[11.5px] text-[var(--muted)]">
                    {r.code} · {d("submitted", { date: portalDay(r.submitted) })}
                  </span>
                </span>
                <DeadlineBadge deadline={r.deadline} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
