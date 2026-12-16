"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { auditLog, contacts, panelSerials, projects } from "@/lib/db/schema";
import { projectsUsingSerials, syncProjectDcr } from "@/lib/dcr/matching";
import { assertCan, type Action } from "@/lib/rbac/permissions";
import { getActor } from "@/lib/session";

export type RemovalResult = { ok: true } | { ok: false; error: string };

type Change = "archive" | "unarchive" | "delete" | "restore";

const PERMISSION: Record<Change, Action> = {
  archive: "project.archive",
  unarchive: "project.archive",
  delete: "project.delete",
  restore: "project.delete",
};

/**
 * Archiving and deleting a customer, and undoing either.
 *
 * Nothing is removed from the database: both are a date on the project row,
 * so restoring brings back every document, payment and stage as it was. A
 * customer deleted while archived is archived again once restored.
 * See lib/projects/live.ts for what each one hides.
 */
async function change(projectId: string, what: Change, reason?: string): Promise<RemovalResult> {
  const actor = await getActor();
  assertCan(actor, PERMISSION[what]);

  const [row] = await db
    .select({
      code: projects.code,
      archivedAt: projects.archivedAt,
      deletedAt: projects.deletedAt,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
    })
    .from(projects)
    .innerJoin(contacts, eq(contacts.id, projects.contactId))
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!row) return { ok: false, error: "That customer no longer exists." };
  if (row.deletedAt && what !== "restore" && what !== "delete") {
    return { ok: false, error: "That customer has been deleted." };
  }

  // Already so — a second click, or somebody else got there first.
  const column = what === "archive" || what === "unarchive" ? "archivedAt" : "deletedAt";
  const turningOn = what === "archive" || what === "delete";
  if (Boolean(row[column]) === turningOn) return { ok: true };

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(projects)
      .set({ [column]: turningOn ? now : null, updatedAt: now })
      .where(eq(projects.id, projectId));
    await tx.insert(auditLog).values({
      actorId: actor.id,
      action: `project.${what}`,
      entityType: "project",
      entityId: projectId,
      projectId,
      after: { name: [row.firstName, row.lastName].filter(Boolean).join(" ") },
      reason: reason?.trim().slice(0, 500) || null,
    });
  });

  // A deleted project no longer claims its panels, so another project flagged
  // for sharing a serial with it has to be checked again — and the same when
  // it comes back.
  if (column === "deletedAt") {
    const serials = await db
      .select({ serialNo: panelSerials.serialNo })
      .from(panelSerials)
      .where(eq(panelSerials.projectId, projectId));
    const sharing = await projectsUsingSerials(serials.map((s) => s.serialNo));
    for (const other of sharing) if (other !== projectId) await syncProjectDcr(other);
  }

  // It leaves or joins nearly every list in the app.
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function archiveProject(projectId: string, reason?: string) {
  return change(projectId, "archive", reason);
}

export async function unarchiveProject(projectId: string) {
  return change(projectId, "unarchive");
}

export async function deleteProject(projectId: string, reason?: string) {
  return change(projectId, "delete", reason);
}

export async function restoreProject(projectId: string) {
  return change(projectId, "restore");
}
