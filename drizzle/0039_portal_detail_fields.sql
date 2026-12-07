ALTER TABLE "portal_applications" ADD COLUMN "mobile" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "gender" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "pincode" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "location_type" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "ulb_name" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "sc_st_status" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "dcr_category" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "give_up_subsidy" boolean;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "bank_account_type" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "bank_remarks" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "total_cost" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "latitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "longitude" numeric(10, 7);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "net_eligible_capacity_kw" numeric(8, 3);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "loan_application_no" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "loan_sanction_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "loan_processing_fees" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "feasibility_status" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "feasibility_person" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "feasibility_approved_kw" numeric(8, 3);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "detail_installed_on" date;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "solar_connection_type" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "total_inverter_kva" numeric(8, 3);--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "authorised_partner" boolean;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "inverters" jsonb;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "modules" jsonb;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "inspector_name" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "inspector_designation" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "inspection_option" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "inspection_remarks" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "net_meter_on" date;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "inspection_checklist" jsonb;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "subsidy_status" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "claim_submitted_on" date;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "pfms_status" text;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "claim_resubmitted_on" date;--> statement-breakpoint
ALTER TABLE "portal_applications" ADD COLUMN "detail_imported_at" timestamp;