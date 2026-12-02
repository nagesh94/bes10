import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getPhotoThumbUrls } from "@/app/actions/photos";
import { PhotoGrid } from "@/components/documents/photo-grid";
import { BackLink, FieldSection, PageTitle, StatePill } from "@/components/installer/job-chrome";
import { InstallationForm } from "@/components/installation/installation-form";
import { EarthingForm, MaterialForm } from "@/components/installation/material-form";
import { BatteryBank, PanelSerials } from "@/components/installation/serial-list";
import { StructureMembers } from "@/components/installation/structure-members";
import { db } from "@/lib/db";
import { projectIsDcr } from "@/lib/dcr/matching";
import {
  batteryBanks,
  batterySerials,
  cableMakes,
  earthingRecords,
  installations,
  materialConsumption,
  panelSerials,
  siteSurveys,
  structureMembers,
} from "@/lib/db/schema";
import { loadInstallationComboOptions } from "@/lib/installer/combo-options";
import { customerName, loadJob } from "@/lib/installer/job";
import { PHOTO_LABELS, REQUIRED_PHOTO_TYPES } from "@/lib/workflow/photo-requirements";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/**
 * Post-installation details — the second and last thing an installer fills.
 *
 * Stage 3 and stage 4 are one screen here on purpose: on site they are one
 * visit, and an installer should not have to learn the office's stage numbers
 * to find the rest of the form. Every section saves on its own, so a phone
 * that drops signal half way down does not lose what was already entered.
 */
export default async function InstallerInstallationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await loadJob(id, "installation.write");
  if (!job) notFound();

  // The job check above is the permission gate; after it, every read goes out
  // as one batch. Each is a round trip to the database, and on a phone signal
  // ten of them in a row was most of the wait for this page.
  const [
    isDcr,
    [install],
    [survey],
    comboOptions,
    serials,
    members,
    [battery],
    cells,
    material,
    [earthing],
    cableMakeRows,
    galleries,
  ] = await Promise.all([
    projectIsDcr(id),
    db.select().from(installations).where(eq(installations.projectId, id)).limit(1),
    db
      .select({ pipesRequired: siteSurveys.pipesRequired })
      .from(siteSurveys)
      .where(eq(siteSurveys.projectId, id))
      .limit(1),
    loadInstallationComboOptions(),
    db.select().from(panelSerials).where(eq(panelSerials.projectId, id)).orderBy(asc(panelSerials.sortOrder)),
    db
      .select()
      .from(structureMembers)
      .where(eq(structureMembers.projectId, id))
      .orderBy(asc(structureMembers.sortOrder)),
    db.select().from(batteryBanks).where(eq(batteryBanks.projectId, id)).limit(1),
    db.select().from(batterySerials).where(eq(batterySerials.projectId, id)).orderBy(asc(batterySerials.sortOrder)),
    db
      .select()
      .from(materialConsumption)
      .where(eq(materialConsumption.projectId, id))
      .orderBy(asc(materialConsumption.sortOrder)),
    db.select().from(earthingRecords).where(eq(earthingRecords.projectId, id)).limit(1),
    db
      .select({ name: cableMakes.name })
      .from(cableMakes)
      .where(eq(cableMakes.active, true))
      .orderBy(asc(cableMakes.name)),
    Promise.all(
      REQUIRED_PHOTO_TYPES.map(async (type) => ({ type, photos: await getPhotoThumbUrls(id, type) })),
    ),
  ]);
  const covered = galleries.filter((g) => g.photos.length > 0).length;
  const isHybrid = install?.isHybrid ?? false;

  return (
    <main className="mx-auto max-w-[640px] px-4 pt-2 pb-12">
      <BackLink href={`/installer/${id}`} label={customerName(job.contact)} />
      <PageTitle
        title="Post-installation details"
        sub="Prints into the work completion report."
      />

      <div className="space-y-3">
        <FieldSection>
          <InstallationForm
            projectId={id}
            initial={{
              installationDate: str(install?.installationDate),
              panelCompany: str(install?.panelCompany),
              panelModelNo: str(install?.panelModelNo),
              panelWattPeak: str(install?.panelWattPeak),
              totalPanels: str(install?.totalPanels),
              totalCapacityKw: str(install?.totalCapacityKw),
              inverterManufacturer: str(install?.inverterManufacturer),
              inverterModelNo: str(install?.inverterModelNo),
              inverterSerial: str(install?.inverterSerial),
              inverterCapacityKw: str(install?.inverterCapacityKw),
              inverterCount: str(install?.inverterCount ?? 1),
              inverterPhase: (install?.inverterPhase ?? "") as "SINGLE" | "THREE" | "",
              isHybrid,
              acdbMake: str(install?.acdbMake),
              acdbSizeType: str(install?.acdbSizeType),
              acdbSpd: str(install?.acdbSpd),
              acdbMcb: str(install?.acdbMcb),
              dcdbMake: str(install?.dcdbMake),
              dcdbSizeType: str(install?.dcdbSizeType),
              dcdbSpd: str(install?.dcdbSpd),
              dcdbMcb: str(install?.dcdbMcb),
            }}
            comboOptions={comboOptions}
          />
        </FieldSection>

        <FieldSection>
          <StructureMembers
            projectId={id}
            initial={members.map((m) => ({
              memberType: m.memberType,
              size: str(m.size),
              lengthM: str(m.lengthM),
              quantity: str(m.quantity),
            }))}
            initialCompany={str(install?.structureCompany)}
            initialLegCount={str(install?.legCount)}
          />
        </FieldSection>

        <FieldSection>
          <PanelSerials
            projectId={id}
            initial={serials.map((s) => s.serialNo)}
            expected={install?.totalPanels ?? 0}
            checkDcr={isDcr}
            wattPeak={install?.panelWattPeak ?? null}
          />
        </FieldSection>

        {isHybrid ? (
          <BatteryBank
            projectId={id}
            initial={{
              manufacturer: str(battery?.manufacturer),
              batteryType: str(battery?.batteryType),
              cellCapacity: str(battery?.cellCapacity),
              seriesCount: str(battery?.seriesCount),
              parallelCount: str(battery?.parallelCount),
              totalCapacity: str(battery?.totalCapacity),
              totalVoltage: str(battery?.totalVoltage),
              serials: cells.map((c) => c.serialNo),
            }}
          />
        ) : null}

        <section className="rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-4 py-4">
          <div className="mb-0.5 flex items-start gap-2.5">
            <h2 className="min-w-0 flex-1 text-[16px] font-bold">Required photographs</h2>
            <StatePill state={covered >= REQUIRED_PHOTO_TYPES.length ? "done" : "part"}>
              {covered}/{REQUIRED_PHOTO_TYPES.length}
            </StatePill>
          </div>
          <p className="mb-3.5 text-[13px] text-[var(--muted)]">
            {REQUIRED_PHOTO_TYPES.length} distinct shots, location on.
          </p>

          <div className="space-y-3">
            {galleries.map(({ type, photos }) => (
              <div
                key={type}
                className={`rounded-[9px] border p-3 ${
                  photos.length
                    ? "border-[var(--line)] bg-[var(--surface-2)]"
                    : "border-[var(--amber-border)] bg-[var(--amber-surface)]"
                }`}
              >
                <PhotoGrid
                  projectId={id}
                  photoType={type}
                  label={PHOTO_LABELS[type].label}
                  hint={PHOTO_LABELS[type].hint}
                  photos={photos}
                />
              </div>
            ))}
          </div>
        </section>

        <FieldSection>
          <MaterialForm
            projectId={id}
            initial={material.map((m) => ({
              category: m.category,
              make: str(m.make),
              lengthM: str(m.lengthM),
              sizeSqmm: str(m.sizeSqmm),
              coreType: str(m.coreType),
              conductor: str(m.conductor),
            }))}
            initialPipesUsed={str(install?.pipesUsed)}
            pipesRequired={survey?.pipesRequired ?? null}
            cableMakeOptions={cableMakeRows.map((r) => r.name)}
          />
        </FieldSection>

        <FieldSection>
          <EarthingForm
            projectId={id}
            initial={{
              resistanceOhms: str(earthing?.resistanceOhms),
              wireSize: str(earthing?.wireSize),
              wireType: str(earthing?.wireType),
              twoSeparatePoints: earthing?.twoSeparatePoints ?? false,
              cautionSignage: earthing?.cautionSignage ?? false,
              omManualProvided: earthing?.omManualProvided ?? false,
            }}
          />
        </FieldSection>
      </div>
    </main>
  );
}
