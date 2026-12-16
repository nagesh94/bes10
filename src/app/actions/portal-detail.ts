"use server";

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { applicationDetails, auditLog, panelSerials, portalApplications, projects } from "@/lib/db/schema";
import { notDeleted } from "@/lib/projects/live";
import { projectsUsingSerials, syncProjectDcr } from "@/lib/dcr/matching";
import { buildChanges, SPECS, type Change } from "@/lib/portal/detail-changes";
import { PortalDetailError, parsePortalDetail, type PortalDetail } from "@/lib/portal/detail-parser";
import { assertCan, canSeeMoney } from "@/lib/rbac/permissions";
import { getActor } from "@/lib/session";

/**
 * Paste the portal's per-application details page into a project.
 *
 * `previewPortalDetail` reads the text and says, field by field, what it
 * would do: fill an empty CRM field (new), nothing (same), or replace a
 * different value — which only happens for the keys the user ticks when
 * calling `savePortalDetail`. Save re-reads the text and re-compares on the
 * server; nothing from the browser is trusted beyond the pasted text and the
 * list of ticked keys.
 */

export type PreviewResult =
  | {
      ok: true;
      projectId: string;
      code: string;
      name: string;
      applicationNumber: string;
      changes: Change[];
      /** Sections the page had, so a half-copied page is visible. */
      sections: { installation: boolean; inspection: boolean; subsidy: boolean };
    }
  | { ok: false; error: string };

export type SaveResult = { ok: true; written: number } | { ok: false; error: string };

type Rows = Record<string, unknown>[];
const rowsOf = (r: unknown): Rows => ((Array.isArray(r) ? r : (r as { rows?: unknown[] }).rows) ?? []) as Rows;

async function findProject(appNo: string) {
  const [row] = await db
    .select({ id: projects.id, code: projects.code, contactId: projects.contactId })
    .from(applicationDetails)
    .innerJoin(projects, eq(projects.id, applicationDetails.projectId))
    .where(and(sql`upper(trim(${applicationDetails.nationalPortalId})) = ${appNo}`, notDeleted()))
    .limit(1);
  return row ?? null;
}

/** Every spec'd CRM field for one project, keyed by spec key. */
async function loadCrm(projectId: string, contactId: string): Promise<{ values: Record<string, unknown>; name: string }> {
  const [row] = rowsOf(
    await db.execute(sql`
      select c.first_name, c.last_name, c.gender, c.phone, c.address, c.pin_code, c.email,
             ad.portal_submitted_on, ad.portal_installation_on, ad.circle_name, ad.division_name, ad.zone_name,
             ad.is_dcr, ad.wants_subsidy,
             ec.consumer_number, ec.sanctioned_load_kw,
             rd.plant_kw, rd.latitude, rd.longitude,
             ba.bank_name, ba.ifsc_code, ba.account_holder_name, ba.account_number,
             i.installation_date, i.panel_company, i.panel_watt_peak, i.total_panels, i.total_capacity_kw,
             i.inverter_brand, i.inverter_capacity_kw, i.inverter_count, i.inverter_serial, i.inverter_phase,
             fa.status as loan_status, fa.sanctioned_on, fa.loan_amount,
             s.status as subsidy_status, s.expected_amount
      from contacts c
      left join application_details ad on ad.project_id = ${projectId}
      left join electricity_connections ec on ec.project_id = ${projectId}
      left join rooftop_details rd on rd.project_id = ${projectId}
      left join bank_accounts ba on ba.project_id = ${projectId}
      left join installations i on i.project_id = ${projectId}
      left join finance_applications fa on fa.project_id = ${projectId}
      left join subsidies s on s.project_id = ${projectId}
      where c.id = ${contactId}`),
  );
  const serials = await db
    .select({ s: panelSerials.serialNo })
    .from(panelSerials)
    .where(eq(panelSerials.projectId, projectId))
    .orderBy(panelSerials.sortOrder);

  const r = row ?? {};
  const col: Record<string, string> = {
    loanStatus: "loan_status",
    subsidyStatus: "subsidy_status",
  };
  const values: Record<string, unknown> = {};
  for (const spec of SPECS) {
    values[spec.key] = spec.kind === "serials" ? serials.map((x) => x.s) : r[col[spec.key] ?? spec.column];
  }
  return { values, name: `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim() };
}

async function prepare(text: string) {
  const actor = await getActor();
  assertCan(actor, "prospect.write");
  let detail: PortalDetail;
  try {
    detail = parsePortalDetail(text);
  } catch (e) {
    if (e instanceof PortalDetailError) return { error: e.message } as const;
    throw e;
  }
  const project = await findProject(detail.applicationNumber);
  if (!project) {
    return { error: `No project has the National Portal ID ${detail.applicationNumber}. Add it in stage 1 first.` } as const;
  }
  const crm = await loadCrm(project.id, project.contactId);
  const changes = buildChanges(detail, crm.values, { canSeeMoney: canSeeMoney(actor!.roles) });
  return { actor: actor!, detail, project, crm, changes } as const;
}

export async function previewPortalDetail(text: string, expectProjectId?: string): Promise<PreviewResult> {
  const p = await prepare(text);
  if ("error" in p) return { ok: false, error: p.error! };
  if (expectProjectId && p.project.id !== expectProjectId) {
    return {
      ok: false,
      error: `This page is for ${p.detail.applicationNumber}, which is project ${p.project.code} — not the one open here.`,
    };
  }
  return {
    ok: true,
    projectId: p.project.id,
    code: p.project.code,
    name: p.crm.name,
    applicationNumber: p.detail.applicationNumber,
    changes: p.changes,
    sections: {
      installation: !!p.detail.installation,
      inspection: !!p.detail.inspection,
      subsidy: !!p.detail.subsidy,
    },
  };
}

export async function savePortalDetail(text: string, projectId: string, replaceKeys: string[]): Promise<SaveResult> {
  const p = await prepare(text);
  if ("error" in p) return { ok: false, error: p.error! };
  if (p.project.id !== projectId) return { ok: false, error: "The pasted page belongs to a different project." };

  const { detail, changes, actor } = p;
  const replace = new Set(replaceKeys);
  const chosen = changes.filter((c) => c.status === "new" || (c.status === "different" && replace.has(c.key)));
  const specFor = new Map(SPECS.map((s) => [s.key, s]));
  const d = detail;
  const inst = d.installation;
  const insp = d.inspection;
  const sub = d.subsidy;
  let serialsChanged: { before: string[]; after: string[] } | null = null;

  await db.transaction(async (tx) => {
    // 1. The portal snapshot: every field the page has, always.
    const snapshot = {
      mobile: d.application.mobile,
      gender: d.application.gender,
      pincode: d.application.pincode,
      locationType: d.application.locationType,
      ulbName: d.application.ulbName,
      scStStatus: d.application.scStStatus,
      dcrCategory: d.application.dcrCategory,
      giveUpSubsidy: d.application.giveUpSubsidy,
      bankAccountType: d.application.bankAccountType,
      bankRemarks: d.application.bankRemarks,
      totalCost: d.application.totalCost?.toString() ?? null,
      latitude: d.rooftop.latitude?.toString() ?? null,
      longitude: d.rooftop.longitude?.toString() ?? null,
      netEligibleCapacityKw: d.rooftop.netEligibleKw?.toString() ?? null,
      loanApplicationNo: d.loan.applicationNo,
      loanSanctionAmount: d.loan.sanctionAmount?.toString() ?? null,
      loanProcessingFees: d.loan.processingFees?.toString() ?? null,
      feasibilityStatus: d.feasibility.status,
      feasibilityPerson: d.feasibility.person,
      feasibilityApprovedKw: d.feasibility.approvedKw?.toString() ?? null,
      detailInstalledOn: inst?.on ?? null,
      solarConnectionType: inst?.connectionType ?? null,
      totalInverterKva: inst?.inverterKva?.toString() ?? null,
      authorisedPartner: inst?.authorisedPartner ?? null,
      inverters: inst?.inverters ?? null,
      modules: inst?.modules ?? null,
      inspectorName: insp?.inspector ?? null,
      inspectorDesignation: insp?.designation ?? null,
      inspectionOption: insp?.option ?? null,
      inspectionRemarks: insp?.remarks ?? null,
      netMeterOn: insp?.netMeterOn ?? null,
      inspectionChecklist: insp?.checklist ?? null,
      subsidyStatus: sub?.status ?? null,
      claimSubmittedOn: sub?.claimSubmittedOn ?? null,
      pfmsStatus: sub?.pfmsStatus ?? null,
      claimResubmittedOn: sub?.claimResubmittedOn ?? null,
      detailImportedAt: new Date(),
    };
    // Fields the CSV also carries: filled from the page only where the CSV
    // left nothing, so the two sources do not fight over one column.
    const shared = {
      applicationNumber: d.applicationNumber,
      consumerName: d.application.ownerName,
      address: d.application.address,
      district: d.application.district,
      state: d.application.state,
      consumerNumber: d.application.consumerNumber,
      scheme: d.application.scheme,
      discomName: d.application.discom,
      circleName: d.application.circle,
      divisionName: d.application.division,
      subDivisionName: d.application.subDivision,
      submittedOn: d.application.submittedOn,
      sanctionedLoadKw: d.rooftop.sanctionedLoadKw?.toString() ?? null,
      proposedCapacityKw: d.rooftop.proposedKw?.toString() ?? null,
      connectionCategory: d.rooftop.category,
      existingCapacityKw: d.rooftop.existingKw?.toString() ?? null,
      loanStatus: d.loan.status,
      loanSanctionedOn: d.loan.sanctionedOn,
      feasibilityApprovedOn: d.feasibility.on,
      feasibilityReturnRemarks: d.feasibility.remarks,
      inspectionOn: insp?.on ?? null,
      subsidyAmount: sub?.amount?.toString() ?? null,
    };
    const [existing] = await tx
      .select()
      .from(portalApplications)
      .where(eq(portalApplications.projectId, projectId))
      .limit(1);
    if (!existing) {
      // An application number is unique here. One held by a deleted customer is
      // this same application entered again, so its snapshot gives way.
      const deleted = tx.select({ id: projects.id }).from(projects).where(isNotNull(projects.deletedAt));
      await tx
        .delete(portalApplications)
        .where(
          and(
            eq(portalApplications.applicationNumber, shared.applicationNumber),
            inArray(portalApplications.projectId, deleted),
          ),
        );
      await tx.insert(portalApplications).values({ projectId, ...shared, ...snapshot });
    } else {
      const fill = Object.fromEntries(
        Object.entries(shared).filter(
          ([k, v]) => v !== null && (existing as Record<string, unknown>)[k] == null,
        ),
      );
      await tx
        .update(portalApplications)
        .set({ ...fill, ...snapshot })
        .where(eq(portalApplications.projectId, projectId));
    }

    // 2. The CRM fields the preview offered and the user accepted.
    for (const c of chosen) {
      const spec = specFor.get(c.key)!;
      const value = spec.incoming(detail);
      if (spec.kind === "serials") {
        const list = value as string[];
        const before = (
          await tx.select({ s: panelSerials.serialNo }).from(panelSerials).where(eq(panelSerials.projectId, projectId))
        ).map((r) => r.s);
        await tx.delete(panelSerials).where(eq(panelSerials.projectId, projectId));
        await tx.insert(panelSerials).values(list.map((serialNo, i) => ({ projectId, serialNo, sortOrder: i })));
        serialsChanged = { before, after: list };
        continue;
      }
      const v = typeof value === "number" ? String(value) : value;
      if (spec.table === "contacts") {
        await tx.execute(
          sql`update contacts set ${sql.identifier(spec.column)} = ${v}, updated_at = now() where id = ${p.project.contactId}`,
        );
        continue;
      }
      const table = sql.identifier(spec.table);
      await tx.execute(sql`insert into ${table} (project_id) values (${projectId}) on conflict do nothing`);
      const cast =
        spec.column === "status"
          ? sql.raw(spec.table === "subsidies" ? "::subsidy_status" : "::finance_status")
          : spec.column === "inverter_phase"
            ? sql.raw("::inverter_phase")
            : sql.raw("");
      await tx.execute(
        sql`update ${table} set ${sql.identifier(spec.column)} = ${v}${cast} where project_id = ${projectId}`,
      );
    }

    await tx.insert(auditLog).values({
      actorId: actor.id,
      action: "portal.detail",
      entityType: "project",
      entityId: projectId,
      projectId,
      after: {
        applicationNumber: d.applicationNumber,
        written: chosen.map((c) => c.key),
        replaced: chosen.filter((c) => c.status === "different").map((c) => ({ key: c.key, from: c.current, to: c.incoming })),
      },
    });
  });

  // New serials: match them against the stored DCR certificates, the same
  // way saving them on stage 3 does — and refresh any other project that
  // shared a serial that was added or removed.
  if (serialsChanged) {
    const { before, after } = serialsChanged as { before: string[]; after: string[] };
    await syncProjectDcr(projectId);
    const others = (await projectsUsingSerials([...before, ...after])).filter((id) => id !== projectId);
    for (const other of others) {
      await syncProjectDcr(other);
      revalidatePath(`/projects/${other}`, "layout");
    }
  }

  revalidatePath(`/projects/${projectId}`, "layout");
  revalidatePath("/projects");
  revalidatePath("/dashboard");
  return { ok: true, written: chosen.length };
}
