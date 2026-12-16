import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { STAGE_KEYS, evaluateGate, stageByNo } from "@/lib/workflow/stages";
import { buildSnapshot } from "@/lib/workflow/snapshot";
import { loadProjectHeader } from "@/lib/projects/header";
import { can, canSeeMoney, hasRole } from "@/lib/rbac/permissions";
import { getActor } from "@/lib/session";
import { ProjectHeader } from "./project-header";
import { StageCompleteToggle } from "./stage-complete-toggle";
import { StageArrows, StagePager } from "./stage-pager";
import { StageStepper } from "./stage-stepper";

/**
 * One frame for every page of a project.
 *
 * Before this, each of the nine stages carried its own breadcrumb, its own
 * heading and its own idea of how wide a page should be, and the only way
 * between them was back out to the overview and in again. Now the frame is
 * declared once: the customer's name as the heading, the stepper under it,
 * and back/forth at the top and the foot of the work.
 *
 * A page that is not a stage — flags, the payment plan, the document
 * cabinet — passes `stageNo` as null and gets the same header with the
 * stepper showing where the job stands but no step marked as the one being
 * read.
 */
export async function StageShell({
  projectId,
  stageNo,
  title,
  note,
  badge,
  actions,
  width = "wide",
  children,
}: {
  projectId: string;
  stageNo: number | null;
  /** Overrides the stage's own title — for the pages that are not stages. */
  title?: string;
  note?: React.ReactNode;
  /** A status chip for the right of the title row. */
  badge?: React.ReactNode;
  /** Controls belonging to this page, e.g. "Generate the agreement". */
  actions?: React.ReactNode;
  width?: "wide" | "narrow";
  children: React.ReactNode;
}) {
  const [actor, data, tl, t, tn] = await Promise.all([
    getActor(),
    loadProjectHeader(projectId),
    getTranslations("labels"),
    getTranslations("projects.c"),
    getTranslations("nav"),
  ]);
  if (!actor || !data) notFound();

  // The tick on a stage page. Stage 9 is money, so only an admin sees it there.
  const stageDef = stageNo ? stageByNo(stageNo) : undefined;
  const showTick =
    stageDef !== undefined &&
    data.lifecycleStage !== "LEAD" &&
    can(actor, "stage.advance") &&
    (!stageDef.adminOnly || hasRole(actor, "ADMIN"));
  const gate =
    showTick && stageDef ? evaluateGate(stageDef.no, await buildSnapshot(projectId)) : null;

  const key = stageNo ? STAGE_KEYS[stageNo - 1] : undefined;
  const heading = title ?? (key ? tl(`stageTitles.${key}`) : tl("project"));
  const blurb = note ?? (key ? tl(`stageBlurbs.${key}`) : null);

  return (
    /* The frame is always full width — the header and the stepper want the
       room. `narrow` holds in the work itself, for the stages that are a
       single column of fields and would otherwise run to 1300px of line. */
    <main className="mx-auto w-full max-w-[1320px] px-4 pt-4 pb-16 sm:px-6">
      <nav aria-label={t("breadcrumb")} className="mb-3 text-[12.5px] text-[var(--muted)]">
        <Link href="/projects" className="no-underline">
          {tn("projects")}
        </Link>
        <span className="mx-1.5 text-[var(--muted-soft)]">/</span>
        <Link href={`/projects/${projectId}`} className="ref no-underline">
          {data.code}
        </Link>
        <span className="mx-1.5 text-[var(--muted-soft)]">/</span>
        <span>{stageNo ? tl("stageN", { no: stageNo }) : heading}</span>
      </nav>

      <ProjectHeader
        data={data}
        canSeeMoney={canSeeMoney(actor.roles)}
        canSeeDocuments={can(actor, "document.read")}
        canChangeLifecycle={can(actor, "project.write")}
        canArchive={can(actor, "project.archive")}
        canDelete={can(actor, "project.delete")}
      />

      <section className="mt-3.5 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-3 pt-3 pb-2 sm:px-5">
        <div className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1">
          <h2 className="text-[12px] font-bold tracking-[0.06em] text-[var(--muted)] uppercase">
            {t("pipeline")}
          </h2>
          <span className="ref text-[12px] text-[var(--muted)]">
            {t("nOfComplete", { done: data.completed.size, total: STAGE_KEYS.length })}
          </span>
        </div>
        <StageStepper
          projectId={projectId}
          pipelineStage={data.pipelineStage}
          completed={[...data.completed]}
          activeStage={stageNo}
        />
      </section>

      <div className="mt-5 mb-4 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-60 flex-1">
          {stageNo ? (
            <div className="mb-0.5 text-[11.5px] font-bold tracking-[0.07em] text-[var(--orange-text)] uppercase">
              {t("stageOf", { no: stageNo, total: STAGE_KEYS.length })}
            </div>
          ) : null}
          <h2 className="text-[21px] leading-tight font-bold tracking-[-0.02em] sm:text-[23px]">
            {heading}
          </h2>
          {blurb ? (
            <p className="mt-1 max-w-[70ch] text-[13.5px] leading-relaxed text-[var(--muted)]">
              {blurb}
            </p>
          ) : null}
        </div>
        {badge ?? null}
        {actions ?? null}
        {stageDef && gate ? (
          <StageCompleteToggle
            projectId={projectId}
            stageNo={stageDef.no}
            complete={data.completed.has(stageDef.no)}
            gatePassed={gate.passed}
            outstanding={gate.outstanding.map((i) =>
              tl.has(`gates.${i.id}`) ? tl(`gates.${i.id}`) : i.id,
            )}
          />
        ) : null}
        {stageNo ? <StageArrows projectId={projectId} stageNo={stageNo} /> : null}
      </div>

      <div className={width === "narrow" ? "max-w-[980px]" : undefined}>
        {children}

        {stageNo ? (
          <div className="mt-7 border-t border-[var(--line)] pt-5">
            <StagePager projectId={projectId} stageNo={stageNo} />
          </div>
        ) : null}
      </div>
    </main>
  );
}
