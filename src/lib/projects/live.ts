import { and, inArray, isNull, type AnyColumn } from "drizzle-orm";
import { db } from "@/lib/db";
import { projects } from "@/lib/db/schema";

/**
 * Archived and deleted customers, and who still sees them.
 *
 * Archived — put away, not gone. Off the working lists (projects, dashboard,
 * installer jobs, service board) but the page still opens, and finance still
 * counts the money, because it was really taken.
 *
 * Deleted — a soft delete. The row and everything under it stay in the
 * database, but no page, list or total shows it until an admin restores it.
 *
 * Any new query that lists customers, or adds up something belonging to
 * them, needs one of these.
 */

/** For queries that already join `projects`. Passes a left join's missing project. */
export const notDeleted = () => isNull(projects.deletedAt);

/** Neither archived nor deleted. */
export const isWorking = () => and(isNull(projects.deletedAt), isNull(projects.archivedAt));

/** For child tables that do not join `projects`. */
export const inLiveProject = (projectId: AnyColumn) =>
  inArray(projectId, db.select({ id: projects.id }).from(projects).where(notDeleted()));

export const inWorkingProject = (projectId: AnyColumn) =>
  inArray(projectId, db.select({ id: projects.id }).from(projects).where(isWorking()));
