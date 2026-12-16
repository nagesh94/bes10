# Selling the CRM as a subscription: readiness and plan

Audited 16 December 2026 against the working tree and the live database (read-only).

## Verdict

**Not ready for a second company yet.** The solar workflow itself is strong. The app
assumes there is only one company, everywhere: in the database, the document
generator, the numbering and the branding.

If a second company were given logins today, its admin would see all of BHIM's
customers, money and files, and its quotations would print BHIM's bank account.

## Readiness by area

Percentages are judgement, not measurement.

| Area | Ready | What the audit found |
|---|---|---|
| Solar workflow (leads to subsidy, documents, finance) | 85% | Complete and in daily use. Typecheck clean, 271 tests pass |
| Roles and permissions inside one company | 85% | One central permission matrix, used throughout |
| Company data separation | 0% | No tenant column on any table |
| Row-level security | 0% | Off on all 87 tables, and the app's database user bypasses it |
| Company branding and settings | 25% | Name, address, GSTIN and bank are in a table, but no screen edits them |
| File separation | 20% | Files are behind login, but not separated by company |
| Use outside Madhya Pradesh | 40% | DISCOMs are data; some document wording is fixed to MP and Bhopal |
| Signup, password reset, email | 5% | Admin creates every account; the app sends no email |
| Plans, billing, usage limits | 0% | Nothing exists |
| Operations (hosting, backup, monitoring) | 40% | Backup script and health check exist; no staging or error alerts |

Overall: about 35% of the way to a sellable product.

## Fix first, regardless of the subscription plan

1. **URGENT: live secrets are public.** The GitHub repository `nagesh94/bes10` is
   public, and an old `.env` can be read there without signing in. The current
   database URL, login secret, Aadhaar encryption key, storage key and backup key
   all match values in old commits of `.env` (for example `503b5a0`, `605d66a`).
   Deleting the file did not remove them. Make the repository private
   today, then replace every secret, since copies may already exist. The repository
   also holds the signature and seal images. The Aadhaar key needs
   a small script that re-encrypts existing rows before the old key is dropped.
2. **The live database has 11 `inventory_*` tables this code does not know about.**
   Find out which app owns them before any migration.
3. **Development uses the live database.** Create a separate staging database
   before changing 70+ tables.

## What would go wrong with two companies today

| Problem | Where |
|---|---|
| An admin or executive sees every company's records, because scope `all` means the whole database | `src/lib/rbac/permissions.ts` |
| Documents use "the default branch", of which there is only one. Company B's quotation would show BHIM's bank account | `quotations.ts`, `agreements.ts`, `generate.ts` in `src/app/actions` |
| BHIM's signature and seal are placed on every generated DISCOM form | `loadVendorSignature` in `src/lib/documents/docx-kit.ts` |
| Every project is `BHIM-2026-…`, every quotation `BHIM1…`, from one shared counter | `src/lib/projects/code.ts`, `src/lib/quotations/number.ts` |
| Two companies cannot record the same supplier GSTIN, as it is unique across the database. Eight other unique rules have the same issue | `src/lib/db/schema` |
| The file route checks role but not company | `src/app/api/files/[kind]/[id]/route.ts` |

## Recommended design

**One app, one database, a `tenant_id` on every company-owned row, enforced by
Postgres row-level security (RLS).**

| Option | Isolation | Cost to run | Verdict |
|---|---|---|---|
| Shared tables + `tenant_id` + RLS | Strong if done as below | Low | **Recommended** |
| One schema per company | Strong | Every migration runs once per company | No |
| One database and deployment per company | Strongest | High, manual | Only for a large client who insists |

### How protection works

Two independent layers, so one mistake does not leak data:

1. **App layer.** `getActor()` returns `tenantId`, read from the user's row, never
   from the URL or a form. All queries go through a `withTenant()` helper.
2. **Database layer.** Each tenant table has an RLS policy comparing `tenant_id`
   with the transaction's `app.tenant_id`. If that is missing, the query returns
   no rows.

Details that decide whether this really works:

- **New database user.** The current one has `BYPASSRLS`, so policies would be
  silently ignored. The app needs a restricted user; the owner account is kept for
  migrations only.
- **Transaction-local setting.** Set it with `set_config(..., true)`, so a pooled
  connection cannot carry one company's id into another's request.
- **Same-company links.** Foreign keys include `tenant_id`, so a payment cannot
  point at another company's project.
- **Login.** The sign-in tables are read before the company is known, so they need
  a separate, narrow access path.
- **Speed.** Setting the tenant adds round trips, and the database is about 67 ms
  away. Host the app and database in the same region, and use one transaction per
  page load instead of one per query.

### What is shared and what is private

- **Private to each company:** customers, projects, documents, photos, money, GST,
  DCR, quotations, agreements, partners, suppliers, cost rates, users, audit log.
- **Shared, maintained by you:** DISCOM hierarchy, banks, panel and inverter
  catalogue. Companies can add private entries of their own.

## Phases

Claude's working time is a rough estimate of build and test effort. It excludes
your reviews, decisions and testing with real users, which will set the calendar.

### Phase 0: Make it safe to start (about 1 hour, plus your provider logins)
- Replace the leaked secrets and re-encrypt Aadhaar numbers
- Create staging, with its own database and storage
- Resolve the `inventory_*` tables; commit the pending archive/delete work

**Done when:** old secrets no longer work, and migrations can be rehearsed.

### Phase 1: Tenant separation (about 3 to 4 hours; the critical phase)
- Add a `tenants` table, with BHIM as company no. 1
- Add `tenant_id` in three steps: add as optional, fill existing rows, make required
- Make the nine business unique rules per company; emails stay globally unique
- Convert the roughly 100 files that use the database to `withTenant()`
- Create the restricted database user and turn on RLS
- Put new files under `tenants/<id>/`; old files keep their paths
- Add automated tests: two companies, where every table, page action and file link
  is tried across companies and must fail

**Done when:** the cross-company tests pass, even with the app-layer filter
deliberately removed.

### Phase 2: Each company's own identity (about 2 hours)
- Company settings screen: name, address, GSTIN, bank, signatory, logo, signature
  and seal, number prefix
- Replace fixed BHIM text in quotations, agreements, forms, login, header and app icon
- Make state, jurisdiction and metering wording a setting
- Refuse to generate a document while required company details are missing

**Done when:** a test company produces every document with no trace of BHIM.

### Phase 3: Onboarding and your control panel (about 2 hours)
- Email sending, password reset, invitation links, two-factor login for admins
- Platform admin area for you: create, suspend and view companies
- Support access to a company's data only with a reason, time limit and audit entry
- Setup checklist and customer import from Excel

**Done when:** a new company can start without a developer.

**Pilot here:** one or two friendly companies, invoiced by hand.

### Phase 4: Subscription (about 2 hours)
- Plans with limits on users, projects, storage and AI document reads
- Payment through Razorpay (UPI AutoPay, cards), with GST invoices
- States: trial, active, grace period, read-only. Never delete data for non-payment

**Done when:** a test payment activates a plan and a failed one leads to read-only.

### Phase 5: Public launch
- Error alerts, uptime checks, a tested restore, per-company data export and deletion
- Independent security test of company separation
- Terms, privacy policy, data processing agreement, marketing site

## Legal points to check with a professional

- You would be storing Aadhaar, PAN and bank details on behalf of other companies.
  Get advice on the DPDP Act and Aadhaar rules, and consider masking Aadhaar or not
  storing it at all.
- The database is in Singapore. Indian hosting would be an easier sale and faster.
- Do not sell it under the name BHIM: that is also the name of NPCI's UPI app.
  Choose a new product name and check the trademark.

## Decisions needed

| Decision | Recommendation |
|---|---|
| Product name and domain | New neutral name, not BHIM |
| Can one login belong to two companies? | No in version 1; simpler and safer |
| Company address style | One shared login page; `company.product.com` later |
| Pricing | Monthly or yearly per company, with user and project limits |
| First market | Madhya Pradesh first, then one state at a time |
| Who signs up? | You create accounts until Phase 4, then open self-signup |
