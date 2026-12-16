/**
 * Imports the national portal's vendor export ("My Applications List" CSV).
 *
 *   node --env-file-if-exists=.env scripts/import-portal-csv.mjs <file.csv> [--dry]
 *
 * Re-runnable: download a fresh CSV from the portal and run it again.
 *
 * For every CSV row whose Application Number matches a project's National
 * Portal ID it:
 *
 *   1. Replaces that project's `portal_applications` row — the portal snapshot.
 *   2. Sets the two deadline dates on `application_details`:
 *      portal_submitted_on, and portal_installation_on when the portal has one
 *      (a blank in the CSV never clears a date typed in by hand).
 *   3. Fills CRM fields the office has left EMPTY — address, consumer number,
 *      sanctioned load, plant size, circle/division/zone, installation
 *      details, panel serials, loan and subsidy. It never overwrites a value
 *      someone typed, and loan/subsidy statuses only ever move forward.
 *
 * Pipeline stage and lifecycle are left alone: they are the office's call.
 * Rows that match no project are listed at the end, not created.
 * Everything runs in one transaction; `--dry` rolls it back.
 */

import { readFileSync } from "node:fs";
import postgres from "postgres";

const file = process.argv[2];
const DRY = process.argv.includes("--dry");
if (!file) {
  console.error("Usage: node scripts/import-portal-csv.mjs <file.csv> [--dry]");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

/* ── CSV ─────────────────────────────────────────────────────────────── */

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  const head = rows.shift().map((h) => h.trim());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

/* ── Value helpers ───────────────────────────────────────────────────── */

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const pad = (n) => String(n).padStart(2, "0");

/** "11-MAR-2025" or "2026-09-12 00:00:00" → "2026-09-12"; anything else → null. */
function day(s) {
  if (!s) return null;
  let m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toUpperCase()]) return `${m[3]}-${pad(MONTHS[m[2].toUpperCase()])}-${pad(m[1])}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
const txt = (s) => {
  const v = String(s ?? "").replace(/\s+/g, " ").trim();
  return v === "" ? null : v;
};
const num = (s) => {
  const v = txt(s);
  if (v === null || v.includes(",")) return null;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : null;
};
const yes = (s) => (txt(s) === null ? null : /^y(es)?$/i.test(txt(s)));
/** The portal prefixes consumer numbers with ' so Excel keeps the leading digits. */
const consumerNo = (s) => txt(String(s ?? "").replace(/^'/, ""));
/** "540.000,580.000" → [540, 580] */
const list = (s) => (txt(s) ?? "").split(",").map((x) => x.trim()).filter(Boolean);

const FINANCE_RANK = { NOT_APPLIED: 0, APPLIED: 1, SANCTIONED: 2, DISBURSED: 3 };
const SUBSIDY_RANK = { NOT_APPLIED: 0, APPLIED: 1, APPROVED: 2, RECEIVED: 3 };

function portalRow(r) {
  return {
    application_number: txt(r["Application Number"]).toUpperCase(),
    consumer_registration_no: txt(r["Consumer Registration Number"]),
    scheme: txt(r["Scheme (PM Surya Ghar/ Scheme 4/Scheme 5)"]),
    current_status: txt(r["Current Status of Application"]),
    submitted_on: day(r["Application Submitted Date"]),
    consumer_name: txt(r["Consumer Name"]),
    address: txt(r["Consumer Address"]),
    district: txt(r["District Name"]),
    state: txt(r["State Name"]),
    consumer_number: consumerNo(r["Consumer Number"]),
    connection_category: txt(r["Connection Category Name (RWA/Domestic)"]),
    sanctioned_load_kw: num(r["Sanction Load (kWp)"]),
    proposed_capacity_kw: num(r["Proposed PV Capacity (kWp)"]),
    discom_name: txt(r["Discom Name"]),
    circle_name: txt(r["Circle Name"]),
    division_name: txt(r["Division Name"]),
    sub_division_name: txt(r["Sub Division Name"]),
    has_existing_capacity: yes(r["Has Existing Capacity (Y/N)"]),
    existing_capacity_kw: num(r["Existing Capacity (kWp)"]),
    rwa_houses: num(r["No. of House (RWA)"]) === null ? null : Math.round(Number(num(r["No. of House (RWA)"]))),
    vendor_selected_on: day(r["Vendor Selection Date By Consumer"]),
    vendor_consent_on: day(r["Vendor Consent Date"]),
    agreement_uploaded: yes(r["Vendor Consumer Agreement Uploaded (Yes/No)"]),
    agreement_uploaded_on: day(r["Vendor Consumer Agreement Uploading Date"]),
    loan_taken: yes(r["Loan Taken (Yes/No)"]),
    loan_applied_on: day(r["Loan Application Date"]),
    loan_bank: txt(r["Loan Applied at Bank"]),
    loan_bank_branch: txt(r["Bank Branch Address"]),
    loan_status: txt(r["Loan Status : Pending/ Sanctioned/Rejected"]),
    loan_sanctioned_on: day(r["Loan Sanctioned date"]),
    loan_rejected_on: day(r["Loan rejection Date"]),
    loan_tranche1_on: day(r["Loan Disbursed Date (First Tranche)"]),
    loan_tranche1_amount: num(r["Loan Disbursed Amount (First Tranche)"]),
    loan_tranche1_utr: txt(r["Loan First Tranche Disbursal UTR"]),
    loan_tranche2_on: day(r["Loan Disbursed Date (Second Tranche)"]),
    loan_tranche2_amount: num(r["Loan Disbursed Amount (Second Tranche)"]),
    loan_tranche2_utr: txt(r["Loan Second Tranche Disbursal UTR"]),
    feasibility_applied_kw: num(r["Feasibility Applied (kW)"]),
    feasibility_approved_on: day(r["Feasibility Approved Date"]),
    feasibility_returned_on: day(r["Feasibility Returned Date"]),
    feasibility_return_remarks: txt(r["Feasibility Return (Remarks)"]),
    installed_on: day(r["Solar Plant Installation Date"]),
    installed_capacity_kw: num(r["Installed PV Module Capacity (kWp)"]),
    module_make: txt(r["PV Module Make"]),
    module_watt_peak: txt(r["Module Capacity (WP)"]),
    module_quantity: txt(r["Module Quantity"]),
    module_serials: txt(r["PV Module Serial No"]),
    inverter_capacity_kw: num(r["Inverter Capacity (kW)"]),
    inverter_make: txt(r["Inverter Make"]),
    inverter_quantity: num(r["Inverter Quantity"]),
    inspection_status: txt(r["Inspection Status (Approved/Return)"]),
    inspection_on: day(r["Inspection Date"]),
    inspection_returned_on: day(r["Inspection Return Date"]),
    inspection_return_comment: txt(r["Inspection Return Comment"]),
    subsidy_redeemed_on: day(r["Subsidy Redeem Date"]),
    subsidy_amount: num(r["Subsidy Amount (Rs.)"]),
    subsidy_returned_on: day(r["Subsidy Return Date"]),
    subsidy_return_to: txt(r["Subsidy Return To (Installation / Inspection)"]),
    subsidy_return_comment: txt(r["Subsidy Return Comment"]),
    subsidy_verified_on: day(r["Subsidy Verified Date"]),
    subsidy_disbursed_on: day(r["Subsidy Disbursed Date"]),
    last_comment: txt(r["Last Comment"]),
    last_comment_on: day(r["Last Comment Date"]),
  };
}

function financeStatusOf(p) {
  const disbursed = Number(p.loan_tranche1_amount ?? 0) + Number(p.loan_tranche2_amount ?? 0) > 0;
  const s = (p.loan_status ?? "").toLowerCase();
  if (disbursed || s.includes("disburs")) return "DISBURSED";
  if (s.startsWith("sanction") || p.loan_sanctioned_on) return "SANCTIONED";
  if (s.startsWith("reject")) return "REJECTED";
  if (p.loan_taken || p.loan_applied_on || s) return "APPLIED";
  return null;
}

function subsidyStatusOf(p) {
  if (p.subsidy_disbursed_on) return "RECEIVED";
  if (p.subsidy_verified_on) return "APPROVED";
  if (p.subsidy_redeemed_on) return "APPLIED";
  return "NOT_APPLIED";
}

/* ── Import ──────────────────────────────────────────────────────────── */

const rows = parseCsv(readFileSync(file, "utf8")).map(portalRow).filter((r) => r.application_number);
const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  ssl: process.env.DATABASE_SSL === "disable" ? false : "require",
  onnotice: () => {},
});

const report = [];
const unmatched = [];

try {
  await sql.begin(async (tx) => {
    const projectsByAppNo = new Map(
      (
        await tx`select upper(trim(ad.national_portal_id)) app, p.id, p.code, p.contact_id
                 from application_details ad join projects p on p.id = ad.project_id and p.deleted_at is null
                 where ad.national_portal_id is not null`
      ).map((r) => [r.app, r]),
    );
    const [admin] = await tx`select id from "user" where 'ADMIN' = any(roles) order by created_at limit 1`;

    for (const p of rows) {
      const project = projectsByAppNo.get(p.application_number);
      if (!project) {
        unmatched.push(`${p.application_number}  ${p.consumer_name ?? ""}  (${p.current_status ?? ""})`);
        continue;
      }
      const pid = project.id;
      const filled = [];
      /** Runs an UPDATE … RETURNING and notes the field when a row changed. */
      const note = async (label, query) => {
        const res = await query;
        if (res.count > 0) filled.push(label);
      };

      // 1. Snapshot
      // Upsert only the CSV's own columns: the details-page fields on the
      // same row (pasted in per customer) must survive a fresh CSV import.
      const snap = { project_id: pid, ...p, imported_at: new Date() };
      const cols = Object.keys(snap).filter((k) => k !== "project_id");
      await tx`insert into portal_applications ${tx(snap)}
               on conflict (project_id) do update set ${tx(
                 Object.fromEntries(cols.map((c) => [c, snap[c]])),
                 ...cols,
               )}`;

      // 2. Deadline dates
      await note("portal dates", tx`
        update application_details set
          portal_submitted_on = coalesce(${p.submitted_on}::date, portal_submitted_on),
          portal_installation_on = coalesce(${p.installed_on}::date, portal_installation_on)
        where project_id = ${pid}
          and (portal_submitted_on is distinct from coalesce(${p.submitted_on}::date, portal_submitted_on)
            or portal_installation_on is distinct from coalesce(${p.installed_on}::date, portal_installation_on))`);
      await note("circle/division/zone", tx`
        update application_details set
          region_name = coalesce(nullif(region_name, ''), ${p.circle_name}),
          circle_name = coalesce(nullif(circle_name, ''), ${p.circle_name}),
          division_name = coalesce(nullif(division_name, ''), ${p.division_name}),
          zone_name = coalesce(nullif(zone_name, ''), ${p.sub_division_name})
        where project_id = ${pid}
          and (nullif(region_name, '') is null or nullif(circle_name, '') is null
            or nullif(division_name, '') is null or nullif(zone_name, '') is null)`);

      // 3a. Contact address
      if (p.address)
        await note("address", tx`update contacts set address = ${p.address}, updated_at = now()
                                 where id = ${project.contact_id} and nullif(trim(address), '') is null`);

      // 3b. Electricity connection
      await tx`insert into electricity_connections (project_id) values (${pid}) on conflict do nothing`;
      await note("consumer no / sanctioned load", tx`
        update electricity_connections set
          consumer_number = coalesce(nullif(consumer_number, ''), ${p.consumer_number}),
          sanctioned_load_kw = coalesce(sanctioned_load_kw, ${p.sanctioned_load_kw}::numeric),
          name_on_bill = coalesce(nullif(name_on_bill, ''), ${p.consumer_name})
        where project_id = ${pid}
          and ((nullif(consumer_number, '') is null and ${p.consumer_number}::text is not null)
            or (sanctioned_load_kw is null and ${p.sanctioned_load_kw}::numeric is not null)
            or (nullif(name_on_bill, '') is null and ${p.consumer_name}::text is not null))`);

      // 3c. Plant size
      if (p.proposed_capacity_kw) {
        await tx`insert into rooftop_details (project_id) values (${pid}) on conflict do nothing`;
        await note("plant kW", tx`update rooftop_details set plant_kw = ${p.proposed_capacity_kw}::numeric
                                  where project_id = ${pid} and plant_kw is null`);
      }

      // 3d. Installation — only once the portal has installation details.
      const makes = [...new Set(list(p.module_make))];
      const wps = [...new Set(list(p.module_watt_peak).map(Number))];
      const qty = list(p.module_quantity).reduce((a, q) => a + (Number(q) || 0), 0);
      if (p.installed_on || Number(p.installed_capacity_kw) > 0) {
        await tx`insert into installations (project_id) values (${pid}) on conflict do nothing`;
        await note("installation details", tx`
          update installations set
            installation_date = coalesce(installation_date, ${p.installed_on}::date),
            panel_company = coalesce(nullif(panel_company, ''), ${makes.join(", ") || null}),
            panel_watt_peak = coalesce(panel_watt_peak, ${wps.length === 1 ? Math.round(wps[0]) : null}::int),
            total_panels = coalesce(total_panels, ${qty > 0 ? Math.round(qty) : null}::int),
            total_capacity_kw = coalesce(total_capacity_kw, ${Number(p.installed_capacity_kw) > 0 ? p.installed_capacity_kw : null}::numeric),
            inverter_brand = coalesce(nullif(inverter_brand, ''), ${p.inverter_make}),
            inverter_capacity_kw = coalesce(inverter_capacity_kw, ${p.inverter_capacity_kw}::numeric),
            updated_at = now()
          where project_id = ${pid}
            and (installation_date is null or nullif(panel_company, '') is null or panel_watt_peak is null
              or total_panels is null or total_capacity_kw is null or nullif(inverter_brand, '') is null
              or inverter_capacity_kw is null)
          returning project_id`);
      }

      // 3e. Panel serials — only onto a project that has none.
      const serials = list(p.module_serials);
      if (serials.length) {
        const [{ n }] = await tx`select count(*)::int n from panel_serials where project_id = ${pid}`;
        if (n === 0) {
          await tx`insert into panel_serials ${tx(serials.map((s, i) => ({ project_id: pid, serial_no: s, sort_order: i })))}`;
          filled.push(`${serials.length} panel serials`);
        }
      }

      // 3f. Loan
      const fStatus = financeStatusOf(p);
      if (fStatus) {
        const loanTotal = Number(p.loan_tranche1_amount ?? 0) + Number(p.loan_tranche2_amount ?? 0);
        const disbursedOn = [p.loan_tranche1_on, p.loan_tranche2_on].filter(Boolean).sort()[0] ?? null;
        const [cur] = await tx`select status from finance_applications where project_id = ${pid}`;
        if (!cur) {
          await tx`insert into finance_applications (project_id, status) values (${pid}, 'NOT_APPLIED')`;
        }
        const was = cur?.status ?? "NOT_APPLIED";
        const advance =
          fStatus === "REJECTED"
            ? FINANCE_RANK[was] !== undefined && FINANCE_RANK[was] <= 1
            : FINANCE_RANK[fStatus] > (FINANCE_RANK[was] ?? 99);
        await note(advance ? `loan → ${fStatus}` : "loan details", tx`
          update finance_applications set
            status = ${advance ? fStatus : was}::finance_status,
            bank_name = coalesce(nullif(bank_name, ''), ${p.loan_bank}),
            loan_amount = coalesce(loan_amount, ${loanTotal > 0 ? String(loanTotal) : null}::numeric),
            applied_on = coalesce(applied_on, ${p.loan_applied_on}::date),
            sanctioned_on = coalesce(sanctioned_on, ${p.loan_sanctioned_on}::date),
            disbursed_on = coalesce(disbursed_on, ${disbursedOn}::date),
            updated_at = now()
          where project_id = ${pid}
            and (${advance} or (nullif(bank_name, '') is null and ${p.loan_bank}::text is not null)
              or (loan_amount is null and ${loanTotal > 0})
              or (applied_on is null and ${p.loan_applied_on}::date is not null)
              or (sanctioned_on is null and ${p.loan_sanctioned_on}::date is not null)
              or (disbursed_on is null and ${disbursedOn}::date is not null))`);
      }

      // 3g. Subsidy
      const sStatus = subsidyStatusOf(p);
      const [sCur] = await tx`select status from subsidies where project_id = ${pid}`;
      if (!sCur) await tx`insert into subsidies (project_id) values (${pid})`;
      const sWas = sCur?.status ?? "NOT_APPLIED";
      const sAdvance = SUBSIDY_RANK[sStatus] > SUBSIDY_RANK[sWas];
      const received = sStatus === "RECEIVED";
      await note(sAdvance ? `subsidy → ${sStatus}` : "subsidy amount", tx`
        update subsidies set
          status = ${sAdvance ? sStatus : sWas}::subsidy_status,
          expected_amount = coalesce(expected_amount, ${p.subsidy_amount}::numeric),
          received_amount = coalesce(received_amount, ${received ? p.subsidy_amount : null}::numeric),
          received_on = coalesce(received_on, ${received ? p.subsidy_disbursed_on : null}::date),
          updated_at = now()
        where project_id = ${pid}
          and (${sAdvance} or (expected_amount is null and ${p.subsidy_amount}::numeric is not null)
            or (received_amount is null and ${received}))`);

      await tx`insert into audit_log ${tx({
        actor_id: admin?.id ?? null,
        action: "portal.import",
        entity_type: "project",
        entity_id: pid,
        project_id: pid,
        after: tx.json({ applicationNumber: p.application_number, portalStatus: p.current_status, filled }),
      })}`;
      report.push(`${project.code}  ${p.application_number}  ${p.current_status ?? ""}  ·  ${filled.join(", ") || "snapshot only"}`);
    }

    if (DRY) throw Object.assign(new Error("dry run"), { dry: true });
  });
} catch (e) {
  if (!e.dry) {
    await sql.end();
    throw e;
  }
}
await sql.end();

console.log(report.join("\n"));
console.log(`\n${DRY ? "DRY RUN (rolled back) — " : ""}${report.length} projects updated from ${rows.length} CSV rows.`);
if (unmatched.length) {
  console.log(`\n${unmatched.length} CSV rows match no project (not created):`);
  console.log(unmatched.map((u) => "  " + u).join("\n"));
}
