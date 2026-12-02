CREATE TABLE "service_plans" (
	"project_id" text PRIMARY KEY NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"cycle_min_days" integer DEFAULT 30 NOT NULL,
	"cycle_max_days" integer DEFAULT 45 NOT NULL,
	"free_until" date,
	"charge_per_visit" numeric(12, 2),
	"paused_until" date,
	"pause_reason" text,
	"notes" text,
	"updated_by" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_visits" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"kind" text DEFAULT 'CLEANING' NOT NULL,
	"status" text DEFAULT 'DONE' NOT NULL,
	"scheduled_on" date,
	"done_on" date,
	"technician_user_id" text,
	"technician_name" text,
	"technician_phone" text,
	"is_free" boolean DEFAULT true NOT NULL,
	"customer_charge" numeric(12, 2),
	"customer_payment_mode" text,
	"customer_paid" boolean DEFAULT false NOT NULL,
	"technician_pay" numeric(12, 2),
	"technician_payment_mode" text,
	"expense_id" text,
	"checklist" jsonb,
	"inverter_reading_kwh" numeric(12, 1),
	"output_before_kw" numeric(8, 2),
	"output_after_kw" numeric(8, 2),
	"inverter_error" text,
	"issues_found" text,
	"action_taken" text,
	"follow_up_needed" boolean DEFAULT false NOT NULL,
	"feedback_rating" integer,
	"feedback_comment" text,
	"skip_reason" text,
	"notes" text,
	"recorded_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"deleted_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_visits" ADD CONSTRAINT "service_visits_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_visits" ADD CONSTRAINT "service_visits_technician_user_id_user_id_fk" FOREIGN KEY ("technician_user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_visits" ADD CONSTRAINT "service_visits_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_visits" ADD CONSTRAINT "service_visits_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "service_visits_project_idx" ON "service_visits" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "service_visits_done_idx" ON "service_visits" USING btree ("done_on");--> statement-breakpoint
CREATE INDEX "service_visits_scheduled_idx" ON "service_visits" USING btree ("scheduled_on");