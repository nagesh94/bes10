/**
 * Reads the national portal's per-application details page, copied whole
 * (Ctrl+A, Ctrl+C) and pasted in.
 *
 * The page is a fixed run of "Label:" lines each followed by its value,
 * grouped under section headings, plus two tables (inverters, modules) whose
 * serial numbers spill onto the lines after their row. No model is involved:
 * every value is found by its section and label, so a field the page does not
 * have comes back null rather than guessed.
 *
 * Labels repeat across sections ("Status:", "Remarks:", "Name of Vendor:"),
 * which is why each value is keyed by section as well as label.
 */

export type PortalEquipment = { make: string | null; rating: number | null; quantity: number | null; serials: string[] };

export type PortalDetail = {
  applicationNumber: string;
  application: {
    state: string | null;
    discom: string | null;
    ownerName: string | null;
    gender: string | null;
    address: string | null;
    pincode: string | null;
    locationType: string | null;
    ulbName: string | null;
    consumerNumber: string | null;
    mobile: string | null;
    email: string | null;
    district: string | null;
    submittedOn: string | null;
    scStStatus: string | null;
    circle: string | null;
    division: string | null;
    subDivision: string | null;
    scheme: string | null;
    bankName: string | null;
    ifsc: string | null;
    accountHolder: string | null;
    nameAsPerBank: string | null;
    accountNumber: string | null;
    bankRemarks: string | null;
    giveUpSubsidy: boolean | null;
    dcrCategory: string | null;
    bankAccountType: string | null;
    totalCost: number | null;
  };
  rooftop: {
    sanctionedLoadKw: number | null;
    proposedKw: number | null;
    latitude: number | null;
    longitude: number | null;
    category: string | null;
    existingKw: number | null;
    netEligibleKw: number | null;
    vendor: string | null;
  };
  loan: {
    status: string | null;
    applicationNo: string | null;
    sanctionedOn: string | null;
    sanctionAmount: number | null;
    processingFees: number | null;
  };
  feasibility: {
    on: string | null;
    status: string | null;
    remarks: string | null;
    person: string | null;
    approvedKw: number | null;
  };
  /** Null when the page has no Installation Details section yet. */
  installation: {
    on: string | null;
    vendor: string | null;
    inverterKva: number | null;
    connectionType: string | null;
    moduleKwp: number | null;
    authorisedPartner: boolean | null;
    inverters: PortalEquipment[];
    modules: PortalEquipment[];
  } | null;
  inspection: {
    on: string | null;
    designation: string | null;
    option: string | null;
    inspector: string | null;
    netMeterOn: string | null;
    remarks: string | null;
    checklist: Array<{ item: string; answer: string }>;
  } | null;
  subsidy: {
    amount: number | null;
    claimSubmittedOn: string | null;
    status: string | null;
    pfmsStatus: string | null;
    claimResubmittedOn: string | null;
  } | null;
};

const SECTIONS: Record<string, string> = {
  "application details": "app",
  "solar rooftop details": "roof",
  "loan details": "loan",
  "feasibility details": "feas",
  "installation details": "inst",
  "inspection details": "insp",
  "subsidy details": "sub",
};

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/\s*:\s*$/, "").trim();

const val = (s: string | undefined): string | null => {
  if (s === undefined) return null;
  const v = s.replace(/\s+/g, " ").trim();
  return v === "" || v === "-" || v === "--" ? null : v;
};
const num = (s: string | undefined): number | null => {
  const v = val(s);
  if (v === null) return null;
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
/** "11/03/2025" → "2025-03-11" */
const day = (s: string | undefined): string | null => {
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(val(s) ?? "");
  return m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : null;
};
const yesNo = (s: string | undefined): boolean | null => {
  const v = val(s);
  return v === null ? null : /^y(es)?$/i.test(v) ? true : /^no?$/i.test(v) ? false : null;
};

export class PortalDetailError extends Error {}

export function parsePortalDetail(text: string): PortalDetail {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/ /g, " ").trimEnd());

  const appNo = /NP-[A-Z0-9]+-\d+/i.exec(text)?.[0]?.toUpperCase();
  if (!appNo) throw new PortalDetailError("No application number (NP-…) found in the pasted text.");

  const fields = new Map<string, string>();
  const seen = new Set<string>();
  const inverters: PortalEquipment[] = [];
  const modules: PortalEquipment[] = [];
  const checklist: Array<{ item: string; answer: string }> = [];

  let section = "";
  let table: PortalEquipment[] | null = null;
  let row: PortalEquipment | null = null;
  let inChecklist = false;

  const isLabel = (l: string) => /:\s*$/.test(l.trim()) && l.trim().length > 1;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trim();
    if (!line) continue;

    const sec = SECTIONS[norm(line)];
    if (sec) {
      section = sec;
      seen.add(sec);
      table = null;
      row = null;
      inChecklist = false;
      continue;
    }

    // Equipment tables: "Sr.No.<tab>Manufacturer of Inverter<tab>…"
    if (/^sr\.?\s*no/i.test(line) && raw.includes("\t")) {
      table = /inverter/i.test(line) ? inverters : /module/i.test(line) ? modules : null;
      row = null;
      continue;
    }

    // Inspection checklist: "1.<tab>Copy of electricity bill…<tab>YES"
    if (inChecklist) {
      const m = /^\d+\.?\s*\t\s*(.+?)\s*\t\s*(\S+)\s*$/.exec(raw.trim());
      if (m) {
        checklist.push({ item: m[1]!.trim(), answer: m[2]!.trim().toUpperCase() });
        continue;
      }
    }

    if (table) {
      const cells = raw.split("\t").map((c) => c.trim());
      if (cells.length >= 3 && /^\d+$/.test(cells[0]!)) {
        row = {
          make: val(cells[1]),
          rating: num(cells[2]),
          quantity: num(cells[3]),
          serials: cells.slice(4).flatMap((c) => c.split(/[\s,]+/)).filter(Boolean),
        };
        table.push(row);
        continue;
      }
      if (row && !isLabel(line)) {
        row.serials.push(...line.split(/[\s,]+/).filter(Boolean));
        continue;
      }
      table = null;
      row = null;
    }

    if (isLabel(line)) {
      const label = norm(line);
      if (label === "checklist filled during inspection") {
        inChecklist = true;
        continue;
      }
      inChecklist = false;
      const next = lines.slice(i + 1).find((l) => l.trim() !== "");
      const nextTrim = next?.trim() ?? "";
      const nextIsStructure =
        next === undefined ||
        isLabel(nextTrim) ||
        SECTIONS[norm(nextTrim)] !== undefined ||
        /^sr\.?\s*no/i.test(nextTrim);
      const key = `${section}|${label}`;
      if (!fields.has(key)) fields.set(key, nextIsStructure ? "" : nextTrim);
      if (!nextIsStructure) i = lines.indexOf(next!, i + 1);
      continue;
    }

    // "Label: value" on one line, as some browsers copy it.
    const inline = /^([^:]{2,60}?)\s*:\s*(.+)$/.exec(line);
    if (inline && !/^NP-/i.test(line)) {
      const key = `${section}|${norm(inline[1]!)}`;
      if (!fields.has(key)) fields.set(key, inline[2]!);
    }
  }

  const f = (sec: string, label: string) => fields.get(`${sec}|${label}`);

  return {
    applicationNumber: appNo,
    application: {
      state: val(f("app", "state")),
      discom: val(f("app", "name of discom")),
      ownerName: val(f("app", "full name of premises owner person")),
      gender: val(f("app", "gender")),
      address: val(f("app", "address of premises for installation")),
      pincode: val(f("app", "pincode")),
      locationType: val(f("app", "type of location")),
      ulbName: val(f("app", "urban local body name")),
      consumerNumber: val(f("app", "consumer account number (ca no.)")),
      mobile: val(f("app", "mobile")),
      email: val(f("app", "email")),
      district: val(f("app", "district")),
      submittedOn: day(f("app", "application submission date")),
      scStStatus: val(f("app", "sc/st status")),
      circle: val(f("app", "circle name")),
      division: val(f("app", "division name")),
      subDivision: val(f("app", "subdivision name")),
      scheme: val(f("app", "scheme name")),
      bankName: val(f("app", "bank name")),
      ifsc: val(f("app", "ifsc code"))?.toUpperCase() ?? null,
      accountHolder: val(f("app", "account holder name")),
      nameAsPerBank: val(f("app", "name as per bank")),
      accountNumber: val(f("app", "account number")),
      bankRemarks: val(f("app", "bank remarks")),
      giveUpSubsidy: yesNo(f("app", "give up subsidy")),
      dcrCategory: val(f("app", "dcr category type")),
      bankAccountType: val(f("app", "bank account type")),
      totalCost: num(f("app", "total cost of rts installation")),
    },
    rooftop: {
      sanctionedLoadKw: num(f("roof", "sanctioned load (kw)")),
      proposedKw: num(f("roof", "proposed capacity (kwp)")),
      latitude: num(f("roof", "latitude")),
      longitude: num(f("roof", "longitude")),
      category: val(f("roof", "category name")),
      existingKw: num(f("roof", "existing installed capacity (kwp)")),
      netEligibleKw: num(f("roof", "net eligible capacity (kwp)")),
      vendor: val(f("roof", "name of vendor")),
    },
    loan: {
      status: val(f("loan", "current status of loan")),
      applicationNo: val(f("loan", "loan application number")),
      sanctionedOn: day(f("loan", "sanction date")),
      sanctionAmount: num(f("loan", "sanction amount (rs)")),
      processingFees: num(f("loan", "processing fees (rs)")),
    },
    feasibility: {
      on: day(f("feas", "feasibility date")),
      status: val(f("feas", "status")),
      remarks: val(f("feas", "remarks")),
      person: val(f("feas", "feasibility person")),
      approvedKw: num(f("feas", "approved capacity (kwp)")),
    },
    installation: seen.has("inst")
      ? {
          on: day(f("inst", "installation date")),
          vendor: val(f("inst", "name of vendor")),
          inverterKva: num(f("inst", "total inverter capacity (kva)")),
          connectionType: val(f("inst", "solar connection type")),
          moduleKwp: num(f("inst", "total module capacity (kwp)")),
          authorisedPartner: yesNo(f("inst", "is authorised partner")),
          inverters,
          modules,
        }
      : null,
    inspection: seen.has("insp")
      ? {
          on: day(f("insp", "final inspection date")),
          designation: val(f("insp", "designation")),
          option: val(f("insp", "option selected during inspection")),
          inspector: val(f("insp", "name of inspecting person")),
          netMeterOn: day(f("insp", "net meter date")),
          remarks: val(f("insp", "remarks filled during inspection")),
          checklist,
        }
      : null,
    subsidy: seen.has("sub")
      ? {
          amount: num(f("sub", "subsidy amount (rs)")),
          claimSubmittedOn: day(f("sub", "claim submission date")),
          status: val(f("sub", "subsidy status")),
          pfmsStatus: val(f("sub", "pfms status")),
          claimResubmittedOn: day(f("sub", "claim resubmission date")),
        }
      : null,
  };
}
