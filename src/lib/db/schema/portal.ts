import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { projects } from "./core";

export type PortalEquipmentJson = {
  make: string | null;
  rating: number | null;
  quantity: number | null;
  serials: string[];
};

/**
 * What the PM Surya Ghar national portal says about an application.
 *
 * One row per project, written by the vendor-export import
 * (scripts/import-portal-csv.mjs) — the "My Applications List" CSV the
 * portal lets a vendor download. It is a snapshot of the portal, kept apart
 * from the CRM's own tables on purpose: the portal's installation date is
 * the day the details were *entered there*, the CRM's is the day the roof
 * went up, and the two are both true. The import fills a CRM field from
 * here only when the CRM has nothing in it.
 *
 * Column names follow the CSV headings so a row can be checked against the
 * download by eye. Lists the portal packs into one cell (module makes,
 * serials) stay as the text the portal gave.
 */
export const portalApplications = pgTable(
  "portal_applications",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    applicationNumber: text("application_number").notNull(),
    consumerRegistrationNo: text("consumer_registration_no"),
    scheme: text("scheme"),
    /** "Installation", "Subsidy Request", "Subsidy Disbursal", … */
    currentStatus: text("current_status"),
    submittedOn: date("submitted_on"),

    // Consumer, as the portal has them. Phone and email arrive masked.
    consumerName: text("consumer_name"),
    address: text("address"),
    district: text("district"),
    state: text("state"),
    consumerNumber: text("consumer_number"),
    connectionCategory: text("connection_category"),
    sanctionedLoadKw: numeric("sanctioned_load_kw", { precision: 8, scale: 2 }),
    proposedCapacityKw: numeric("proposed_capacity_kw", { precision: 8, scale: 3 }),
    discomName: text("discom_name"),
    circleName: text("circle_name"),
    divisionName: text("division_name"),
    subDivisionName: text("sub_division_name"),
    hasExistingCapacity: boolean("has_existing_capacity"),
    existingCapacityKw: numeric("existing_capacity_kw", { precision: 8, scale: 3 }),
    rwaHouses: integer("rwa_houses"),

    // Vendor
    vendorSelectedOn: date("vendor_selected_on"),
    vendorConsentOn: date("vendor_consent_on"),
    agreementUploaded: boolean("agreement_uploaded"),
    agreementUploadedOn: date("agreement_uploaded_on"),

    // Loan
    loanTaken: boolean("loan_taken"),
    loanAppliedOn: date("loan_applied_on"),
    loanBank: text("loan_bank"),
    loanBankBranch: text("loan_bank_branch"),
    loanStatus: text("loan_status"),
    loanSanctionedOn: date("loan_sanctioned_on"),
    loanRejectedOn: date("loan_rejected_on"),
    loanTranche1On: date("loan_tranche1_on"),
    loanTranche1Amount: numeric("loan_tranche1_amount", { precision: 14, scale: 2 }),
    loanTranche1Utr: text("loan_tranche1_utr"),
    loanTranche2On: date("loan_tranche2_on"),
    loanTranche2Amount: numeric("loan_tranche2_amount", { precision: 14, scale: 2 }),
    loanTranche2Utr: text("loan_tranche2_utr"),

    // Feasibility
    feasibilityAppliedKw: numeric("feasibility_applied_kw", { precision: 8, scale: 3 }),
    feasibilityApprovedOn: date("feasibility_approved_on"),
    feasibilityReturnedOn: date("feasibility_returned_on"),
    feasibilityReturnRemarks: text("feasibility_return_remarks"),

    // Installation, as entered on the portal
    installedOn: date("installed_on"),
    installedCapacityKw: numeric("installed_capacity_kw", { precision: 8, scale: 3 }),
    moduleMake: text("module_make"),
    moduleWattPeak: text("module_watt_peak"),
    moduleQuantity: text("module_quantity"),
    moduleSerials: text("module_serials"),
    inverterCapacityKw: numeric("inverter_capacity_kw", { precision: 8, scale: 3 }),
    inverterMake: text("inverter_make"),
    inverterQuantity: numeric("inverter_quantity", { precision: 6, scale: 2 }),

    // Inspection
    inspectionStatus: text("inspection_status"),
    inspectionOn: date("inspection_on"),
    inspectionReturnedOn: date("inspection_returned_on"),
    inspectionReturnComment: text("inspection_return_comment"),

    // Subsidy
    subsidyRedeemedOn: date("subsidy_redeemed_on"),
    subsidyAmount: numeric("subsidy_amount", { precision: 14, scale: 2 }),
    subsidyReturnedOn: date("subsidy_returned_on"),
    subsidyReturnTo: text("subsidy_return_to"),
    subsidyReturnComment: text("subsidy_return_comment"),
    subsidyVerifiedOn: date("subsidy_verified_on"),
    subsidyDisbursedOn: date("subsidy_disbursed_on"),

    lastComment: text("last_comment"),
    lastCommentOn: date("last_comment_on"),

    importedAt: timestamp("imported_at").notNull().defaultNow(),

    /* ── From the per-application details page (pasted in) ──────────────
       Only that page has these; the CSV import never touches them. The
       consumer's bank account is not kept here — it goes to
       `bank_accounts`, the one place the app already guards it. */
    mobile: text("mobile"),
    gender: text("gender"),
    pincode: text("pincode"),
    locationType: text("location_type"),
    ulbName: text("ulb_name"),
    scStStatus: text("sc_st_status"),
    dcrCategory: text("dcr_category"),
    giveUpSubsidy: boolean("give_up_subsidy"),
    bankAccountType: text("bank_account_type"),
    bankRemarks: text("bank_remarks"),
    totalCost: numeric("total_cost", { precision: 14, scale: 2 }),
    latitude: numeric("latitude", { precision: 10, scale: 7 }),
    longitude: numeric("longitude", { precision: 10, scale: 7 }),
    netEligibleCapacityKw: numeric("net_eligible_capacity_kw", { precision: 8, scale: 3 }),
    loanApplicationNo: text("loan_application_no"),
    loanSanctionAmount: numeric("loan_sanction_amount", { precision: 14, scale: 2 }),
    loanProcessingFees: numeric("loan_processing_fees", { precision: 14, scale: 2 }),
    feasibilityStatus: text("feasibility_status"),
    feasibilityPerson: text("feasibility_person"),
    feasibilityApprovedKw: numeric("feasibility_approved_kw", { precision: 8, scale: 3 }),
    /** The page's "Installation Date" — can differ from the CSV's `installed_on`. */
    detailInstalledOn: date("detail_installed_on"),
    solarConnectionType: text("solar_connection_type"),
    totalInverterKva: numeric("total_inverter_kva", { precision: 8, scale: 3 }),
    authorisedPartner: boolean("authorised_partner"),
    /** [{ make, rating, quantity, serials[] }] — one per row of the page's table. */
    inverters: jsonb("inverters").$type<PortalEquipmentJson[]>(),
    modules: jsonb("modules").$type<PortalEquipmentJson[]>(),
    inspectorName: text("inspector_name"),
    inspectorDesignation: text("inspector_designation"),
    inspectionOption: text("inspection_option"),
    inspectionRemarks: text("inspection_remarks"),
    netMeterOn: date("net_meter_on"),
    inspectionChecklist: jsonb("inspection_checklist").$type<Array<{ item: string; answer: string }>>(),
    subsidyStatus: text("subsidy_status"),
    claimSubmittedOn: date("claim_submitted_on"),
    pfmsStatus: text("pfms_status"),
    claimResubmittedOn: date("claim_resubmitted_on"),
    detailImportedAt: timestamp("detail_imported_at"),
  },
  (t) => [
    uniqueIndex("portal_applications_number_idx").on(t.applicationNumber),
    index("portal_applications_status_idx").on(t.currentStatus),
  ],
);
