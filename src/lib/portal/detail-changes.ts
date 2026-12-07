import type { PortalDetail } from "./detail-parser";

/**
 * Which CRM fields a pasted portal details page fills, and how each compares
 * with what the CRM already holds.
 *
 * Pure: the action loads the CRM's current values into a flat map keyed like
 * the specs below, and this decides New / Same / Different for every field.
 * The save path runs the very same comparison again on the server, so what
 * gets written is what the preview showed.
 */

export type FieldKind = "text" | "num" | "date" | "bool" | "serials";
export type Table =
  | "contacts"
  | "application_details"
  | "electricity_connections"
  | "rooftop_details"
  | "bank_accounts"
  | "installations"
  | "finance_applications"
  | "subsidies"
  | "panel_serials";

export type Spec = {
  /** Also the translation key under projects.portalPaste.fields. */
  key: string;
  group: "consumer" | "application" | "rooftop" | "bank" | "installation" | "loan" | "subsidy";
  table: Table;
  column: string;
  kind: FieldKind;
  /** Loan and subsidy: the Finance section's, so neither shown to nor written by someone who cannot see money. */
  money?: boolean;
  /** Statuses that only ever move forward: a lower-ranked value is never offered. */
  rank?: Record<string, number>;
  incoming: (d: PortalDetail) => string | number | boolean | string[] | null;
};

const FINANCE_RANK = { NOT_APPLIED: 0, APPLIED: 1, SANCTIONED: 2, DISBURSED: 3, REJECTED: 1 };
const SUBSIDY_RANK = { NOT_APPLIED: 0, APPLIED: 1, APPROVED: 2, RECEIVED: 3 };

export function loanStatus(s: string | null): string | null {
  const v = (s ?? "").toLowerCase();
  if (!v) return null;
  if (v.includes("disburs")) return "DISBURSED";
  if (v.startsWith("sanction")) return "SANCTIONED";
  if (v.startsWith("reject")) return "REJECTED";
  return "APPLIED";
}

export function subsidyStatus(d: PortalDetail): string | null {
  const v = (d.subsidy?.status ?? "").toLowerCase();
  if (v.includes("disburs")) return "RECEIVED";
  if (v.includes("verif") || v.includes("approv")) return "APPROVED";
  if (v || d.subsidy?.claimSubmittedOn) return "APPLIED";
  return null;
}

const sum = (xs: Array<number | null>) => {
  const n = xs.reduce<number>((a, x) => a + (x ?? 0), 0);
  return n > 0 ? n : null;
};
const uniq = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => !!x))];

export const SPECS: Spec[] = [
  // Consumer
  { key: "gender", group: "consumer", table: "contacts", column: "gender", kind: "text", incoming: (d) => d.application.gender },
  { key: "mobile", group: "consumer", table: "contacts", column: "phone", kind: "text", incoming: (d) => d.application.mobile?.replace(/\D/g, "").slice(-10) || null },
  { key: "address", group: "consumer", table: "contacts", column: "address", kind: "text", incoming: (d) => d.application.address },
  { key: "pinCode", group: "consumer", table: "contacts", column: "pin_code", kind: "text", incoming: (d) => d.application.pincode },
  { key: "email", group: "consumer", table: "contacts", column: "email", kind: "text", incoming: (d) => d.application.email },

  // Application
  { key: "submittedOn", group: "application", table: "application_details", column: "portal_submitted_on", kind: "date", incoming: (d) => d.application.submittedOn },
  { key: "installationOnPortal", group: "application", table: "application_details", column: "portal_installation_on", kind: "date", incoming: (d) => d.installation?.on ?? null },
  { key: "circle", group: "application", table: "application_details", column: "circle_name", kind: "text", incoming: (d) => d.application.circle },
  { key: "division", group: "application", table: "application_details", column: "division_name", kind: "text", incoming: (d) => d.application.division },
  { key: "zone", group: "application", table: "application_details", column: "zone_name", kind: "text", incoming: (d) => d.application.subDivision },
  { key: "isDcr", group: "application", table: "application_details", column: "is_dcr", kind: "bool", incoming: (d) => (d.application.dcrCategory ? /with dcr/i.test(d.application.dcrCategory) : null) },
  { key: "wantsSubsidy", group: "application", table: "application_details", column: "wants_subsidy", kind: "bool", incoming: (d) => (d.application.giveUpSubsidy === null ? null : !d.application.giveUpSubsidy) },
  { key: "consumerNumber", group: "application", table: "electricity_connections", column: "consumer_number", kind: "text", incoming: (d) => d.application.consumerNumber },
  { key: "sanctionedLoad", group: "application", table: "electricity_connections", column: "sanctioned_load_kw", kind: "num", incoming: (d) => d.rooftop.sanctionedLoadKw },

  // Rooftop
  { key: "plantKw", group: "rooftop", table: "rooftop_details", column: "plant_kw", kind: "num", incoming: (d) => d.rooftop.proposedKw },
  { key: "latitude", group: "rooftop", table: "rooftop_details", column: "latitude", kind: "num", incoming: (d) => d.rooftop.latitude },
  { key: "longitude", group: "rooftop", table: "rooftop_details", column: "longitude", kind: "num", incoming: (d) => d.rooftop.longitude },

  // Consumer's bank account
  { key: "bankName", group: "bank", table: "bank_accounts", column: "bank_name", kind: "text", incoming: (d) => d.application.bankName },
  { key: "ifsc", group: "bank", table: "bank_accounts", column: "ifsc_code", kind: "text", incoming: (d) => d.application.ifsc },
  { key: "accountHolder", group: "bank", table: "bank_accounts", column: "account_holder_name", kind: "text", incoming: (d) => d.application.accountHolder },
  { key: "accountNumber", group: "bank", table: "bank_accounts", column: "account_number", kind: "text", incoming: (d) => d.application.accountNumber },

  // Installation
  { key: "installationDate", group: "installation", table: "installations", column: "installation_date", kind: "date", incoming: (d) => d.installation?.on ?? null },
  { key: "panelCompany", group: "installation", table: "installations", column: "panel_company", kind: "text", incoming: (d) => uniq(d.installation?.modules.map((m) => m.make) ?? []).join(", ") || null },
  {
    key: "panelWattPeak", group: "installation", table: "installations", column: "panel_watt_peak", kind: "num",
    incoming: (d) => {
      const r = [...new Set((d.installation?.modules ?? []).map((m) => m.rating).filter((x) => x !== null))];
      return r.length === 1 ? Math.round(r[0]!) : null;
    },
  },
  { key: "totalPanels", group: "installation", table: "installations", column: "total_panels", kind: "num", incoming: (d) => sum(d.installation?.modules.map((m) => m.quantity) ?? []) },
  { key: "totalCapacityKw", group: "installation", table: "installations", column: "total_capacity_kw", kind: "num", incoming: (d) => d.installation?.moduleKwp ?? null },
  { key: "inverterBrand", group: "installation", table: "installations", column: "inverter_brand", kind: "text", incoming: (d) => uniq(d.installation?.inverters.map((i) => i.make) ?? []).join(", ") || null },
  { key: "inverterCapacityKw", group: "installation", table: "installations", column: "inverter_capacity_kw", kind: "num", incoming: (d) => d.installation?.inverterKva ?? null },
  { key: "inverterCount", group: "installation", table: "installations", column: "inverter_count", kind: "num", incoming: (d) => sum(d.installation?.inverters.map((i) => i.quantity) ?? []) },
  { key: "inverterSerial", group: "installation", table: "installations", column: "inverter_serial", kind: "text", incoming: (d) => d.installation?.inverters.flatMap((i) => i.serials).join(", ") || null },
  {
    key: "inverterPhase", group: "installation", table: "installations", column: "inverter_phase", kind: "text",
    incoming: (d) => {
      const c = (d.installation?.connectionType ?? "").toLowerCase();
      return c.includes("three") || c.includes("3") ? "THREE" : c.includes("single") || c.includes("1") ? "SINGLE" : null;
    },
  },
  { key: "panelSerials", group: "installation", table: "panel_serials", column: "serial_no", kind: "serials", incoming: (d) => {
    const s = d.installation?.modules.flatMap((m) => m.serials) ?? [];
    return s.length ? s : null;
  } },

  // Loan
  { key: "loanStatus", group: "loan", table: "finance_applications", column: "status", kind: "text", money: true, rank: FINANCE_RANK, incoming: (d) => loanStatus(d.loan.status) },
  { key: "loanSanctionedOn", group: "loan", table: "finance_applications", column: "sanctioned_on", kind: "date", money: true, incoming: (d) => d.loan.sanctionedOn },
  { key: "loanAmount", group: "loan", table: "finance_applications", column: "loan_amount", kind: "num", money: true, incoming: (d) => d.loan.sanctionAmount },

  // Subsidy
  { key: "subsidyStatus", group: "subsidy", table: "subsidies", column: "status", kind: "text", money: true, rank: SUBSIDY_RANK, incoming: (d) => subsidyStatus(d) },
  { key: "subsidyExpected", group: "subsidy", table: "subsidies", column: "expected_amount", kind: "num", money: true, incoming: (d) => d.subsidy?.amount ?? null },
];

export type ChangeStatus = "new" | "same" | "different";
export type Change = {
  key: string;
  group: Spec["group"];
  current: string | null;
  incoming: string;
  status: ChangeStatus;
};

/** One display string per kind, so "3.240" and "3.24" compare equal. */
export function show(kind: FieldKind, v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (kind === "serials") return Array.isArray(v) && v.length ? (v as string[]).join(", ") : null;
  if (kind === "bool") return v === true || v === "true" ? "Yes" : "No";
  if (kind === "num") {
    const n = Number(v);
    return Number.isFinite(n) ? String(n) : String(v);
  }
  if (kind === "date") return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
  return String(v).replace(/\s+/g, " ").trim() || null;
}

const same = (kind: FieldKind, a: string, b: string, cur: unknown, inc: unknown) => {
  if (kind === "serials") {
    const x = new Set((cur as string[]).map((s) => s.toUpperCase()));
    const y = (inc as string[]).map((s) => s.toUpperCase());
    return x.size === y.length && y.every((s) => x.has(s));
  }
  return a.toLowerCase() === b.toLowerCase();
};

export function buildChanges(
  detail: PortalDetail,
  crm: Record<string, unknown>,
  opts: { canSeeMoney: boolean },
): Change[] {
  const out: Change[] = [];
  for (const spec of SPECS) {
    if (spec.money && !opts.canSeeMoney) continue;
    const inc = spec.incoming(detail);
    const incoming = show(spec.kind, inc);
    if (incoming === null) continue;
    const cur = crm[spec.key];
    const current = show(spec.kind, cur);
    let status: ChangeStatus;
    if (current === null) status = "new";
    else if (same(spec.kind, current, incoming, cur, inc)) status = "same";
    else if (spec.rank && (spec.rank[incoming] ?? -1) <= (spec.rank[current] ?? -1)) status = "same";
    else status = "different";
    out.push({ key: spec.key, group: spec.group, current, incoming, status });
  }
  return out;
}
