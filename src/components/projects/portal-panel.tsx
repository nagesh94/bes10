import { eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { applicationDetails, portalApplications } from "@/lib/db/schema";
import { installDeadline, isoDay, portalDay } from "@/lib/portal/deadline";
import { todayIST } from "@/lib/service/schedule";
import { inr } from "@/lib/quotations/content";
import { DeadlineBadge } from "./deadline-badge";
import { PortalPasteDialog } from "./portal-paste-dialog";

/**
 * What the national portal says, on the project overview.
 *
 * The 45-day installation deadline leads, as a banner when it is close or
 * missed. Under it, the portal's own view of the loan, inspection and
 * subsidy — read from the last vendor-export import, so it is only as fresh
 * as that file, which the footer says.
 */
export async function PortalPanel({
  projectId,
  canSeeMoney,
  canPaste,
}: {
  projectId: string;
  canSeeMoney: boolean;
  /** Pasting the portal page writes stage-1 fields, so it needs prospect.write. */
  canPaste: boolean;
}) {
  const [t, [app], [portal]] = await Promise.all([
    getTranslations("projects.portal"),
    db
      .select({
        submitted: applicationDetails.portalSubmittedOn,
        installed: applicationDetails.portalInstallationOn,
      })
      .from(applicationDetails)
      .where(eq(applicationDetails.projectId, projectId))
      .limit(1),
    db.select().from(portalApplications).where(eq(portalApplications.projectId, projectId)).limit(1),
  ]);

  const submitted = isoDay(app?.submitted);
  const installed = isoDay(app?.installed);
  if (!submitted && !portal) {
    // Nothing from the portal yet. Still offer the paste, which is how a
    // project gets its portal details in the first place.
    return canPaste ? (
      <section className="mt-3.5 flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-dashed border-[var(--line)] bg-[var(--surface-2)] px-5 py-3">
        <p className="flex-1 text-[13px] text-[var(--muted)]">{t("noData")}</p>
        <PortalPasteDialog projectId={projectId} compact />
      </section>
    ) : null;
  }

  const deadline = installDeadline(submitted, installed, todayIST());

  const banner =
    deadline.kind === "open" && deadline.level !== "ok"
      ? deadline.daysLeft < 0
        ? { tone: "border-[var(--red-border)] bg-[var(--red-surface)] text-[var(--red-text)]", text: t("overdueBanner", { days: -deadline.daysLeft, date: portalDay(deadline.dueOn) }) }
        : deadline.daysLeft === 0
          ? { tone: "border-[var(--red-border)] bg-[var(--red-surface)] text-[var(--red-text)]", text: t("dueTodayBanner", { date: portalDay(deadline.dueOn) }) }
          : {
              tone:
                deadline.level === "urgent"
                  ? "border-[var(--red-border)] bg-[var(--red-surface)] text-[var(--red-text)]"
                  : "border-[var(--amber-border)] bg-[var(--amber-surface)] text-[var(--amber-text)]",
              text: t("soonBanner", { days: deadline.daysLeft, date: portalDay(deadline.dueOn) }),
            }
      : null;

  const money = (v: string | null) => (v && canSeeMoney ? `₹${inr(Number(v))}` : null);
  const loanDisbursed =
    portal && (Number(portal.loanTranche1Amount ?? 0) + Number(portal.loanTranche2Amount ?? 0) || null);

  const subsidyLine = portal
    ? portal.subsidyDisbursedOn
      ? t("subsidyReceived", { date: portalDay(portal.subsidyDisbursedOn) })
      : portal.subsidyVerifiedOn
        ? t("subsidyVerified", { date: portalDay(portal.subsidyVerifiedOn) })
        : portal.subsidyRedeemedOn
          ? t("subsidyRedeemed", { date: portalDay(portal.subsidyRedeemedOn) })
          : null
    : null;

  const cell = "min-w-40 flex-1";
  const label = "mb-0.5 block text-[11px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase";
  const value = "block text-[13.5px] font-semibold text-[var(--ink)]";
  const sub = "mt-0.5 block text-[12px] text-[var(--muted)]";

  return (
    <section className="mt-3.5 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-[12px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase">{t("title")}</h2>
        {canPaste ? <PortalPasteDialog projectId={projectId} compact /> : null}
        {portal?.currentStatus ? (
          <span className="rounded-full bg-[var(--navy-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--link)]">
            {portal.currentStatus}
          </span>
        ) : null}
      </div>

      {banner ? (
        <p role="alert" className={`mb-3 rounded-[7px] border px-3.5 py-2.5 text-[13.5px] font-semibold ${banner.tone}`}>
          {banner.text}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <div className={cell}>
          <span className={label}>{t("submitted")}</span>
          <span className={`${value} ref`}>{submitted ? portalDay(submitted) : "—"}</span>
          {portal?.applicationNumber ? <span className={`${sub} ref`}>{portal.applicationNumber}</span> : null}
        </div>
        <div className={cell}>
          <span className={label}>{t("installed")}</span>
          <span className={`${value} ref`}>{installed ? portalDay(installed) : t("notYet")}</span>
          <span className="mt-1 block">
            {deadline.kind === "open" ? (
              <>
                <DeadlineBadge deadline={deadline} />{" "}
                <span className="text-[12px] text-[var(--muted)]">{t("due", { date: portalDay(deadline.dueOn) })}</span>
              </>
            ) : (
              <DeadlineBadge deadline={deadline} showDone />
            )}
          </span>
        </div>
        {portal && (portal.loanTaken || portal.loanStatus || loanDisbursed) ? (
          <div className={cell}>
            <span className={label}>{t("loan")}</span>
            <span className={value}>{portal.loanStatus ?? "—"}</span>
            <span className={sub}>
              {[portal.loanBank, loanDisbursed && canSeeMoney ? t("disbursed", { amount: money(String(loanDisbursed)) ?? "" }) : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        ) : null}
        {portal?.inspectionStatus ? (
          <div className={cell}>
            <span className={label}>{t("inspection")}</span>
            <span className={value}>{portal.inspectionStatus}</span>
            <span className={`${sub} ref`}>{portalDay(portal.inspectionOn)}</span>
          </div>
        ) : null}
        {subsidyLine ? (
          <div className={cell}>
            <span className={label}>{t("subsidy")}</span>
            <span className={value}>{subsidyLine}</span>
            {money(portal?.subsidyAmount ?? null) ? <span className={`${sub} ref`}>{money(portal!.subsidyAmount)}</span> : null}
          </div>
        ) : null}
      </div>

      {portal ? (
        <p className="mt-3 text-[11.5px] text-[var(--muted-soft)]">
          {t("lastImport", { date: portalDay(portal.importedAt) })}
          {portal.detailImportedAt ? ` · ${t("lastPaste", { date: portalDay(portal.detailImportedAt) })}` : ""}
        </p>
      ) : null}
    </section>
  );
}
