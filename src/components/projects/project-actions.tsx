"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, Ellipsis, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  archiveProject,
  deleteProject,
  restoreProject,
  unarchiveProject,
  type RemovalResult,
} from "@/app/actions/project-removal";
import { useConfirm } from "@/components/shell/confirm";

const MENU_WIDTH = 208;

/**
 * Archive and delete, behind the "More" button on a customer's header.
 *
 * In a menu rather than as two chips: they sit next to links pressed all day,
 * and neither should be one slip of the thumb away. Both ask first.
 */
export function ProjectActions({
  projectId,
  name,
  code,
  archived,
  canArchive,
  canDelete,
}: {
  projectId: string;
  name: string;
  code: string;
  archived: boolean;
  canArchive: boolean;
  canDelete: boolean;
}) {
  const t = useTranslations("projects.removal");
  const router = useRouter();
  const ask = useConfirm();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  /** The header wraps, so which side has room for the menu depends on the screen. */
  const [alignRight, setAlignRight] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  async function run(work: () => Promise<RemovalResult>, then: () => void) {
    setError(null);
    setPending(true);
    try {
      const result = await work();
      if (result.ok) then();
      else setError(result.error);
    } catch {
      setError(t("failed"));
    } finally {
      setPending(false);
    }
  }

  async function archive() {
    setOpen(false);
    const answer = await ask({
      title: t("archiveTitle", { name }),
      body: t("archiveBody", { code }),
      confirmLabel: t("archive"),
      tone: "normal",
      reason: {},
    });
    if (!answer.confirmed) return;
    await run(() => archiveProject(projectId, answer.reason), () => router.refresh());
  }

  async function remove() {
    setOpen(false);
    const answer = await ask({
      title: t("deleteTitle", { name }),
      body: t("deleteBody", { code }),
      confirmLabel: t("delete"),
      reason: {},
    });
    if (!answer.confirmed) return;
    await run(() => deleteProject(projectId, answer.reason), () => router.replace("/projects"));
  }

  const item =
    "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] px-3 text-left text-[13px] font-semibold hover:bg-[var(--surface-2)]";

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        disabled={pending}
        onClick={(e) => {
          const { left } = e.currentTarget.getBoundingClientRect();
          setAlignRight(left + MENU_WIDTH + 16 > document.documentElement.clientWidth);
          setOpen((o) => !o);
        }}
        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-2.5 text-[12.5px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-sunken)] disabled:opacity-60"
      >
        <Ellipsis size={15} strokeWidth={2} aria-hidden />
        {pending ? t("working") : t("more")}
      </button>
      {open ? (
        <div
          style={{ width: MENU_WIDTH }}
          className={`absolute top-full z-30 mt-1.5 rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-float)] ${
            alignRight ? "right-0" : "left-0"
          }`}
        >
          {canArchive && !archived ? (
            <button type="button" onClick={() => void archive()} className={`${item} text-[var(--ink)]`}>
              <Archive size={15} strokeWidth={2} aria-hidden />
              {t("archiveCustomer")}
            </button>
          ) : null}
          {canArchive && archived ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void run(() => unarchiveProject(projectId), () => router.refresh());
              }}
              className={`${item} text-[var(--ink)]`}
            >
              <ArchiveRestore size={15} strokeWidth={2} aria-hidden />
              {t("unarchive")}
            </button>
          ) : null}
          {canDelete ? (
            <button type="button" onClick={() => void remove()} className={`${item} text-[var(--red-text)]`}>
              <Trash2 size={15} strokeWidth={2} aria-hidden />
              {t("deleteCustomer")}
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-[12px] text-[var(--red-text)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Brings a customer back from the archive, or from deleted. No dialog: it undoes. */
export function RestoreButton({ projectId, from }: { projectId: string; from: "archived" | "deleted" }) {
  const t = useTranslations("projects.removal");
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    setPending(true);
    try {
      const result = await (from === "archived" ? unarchiveProject(projectId) : restoreProject(projectId));
      if (result.ok) router.refresh();
      else setError(result.error);
    } catch {
      setError(t("failed"));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => void run()}
        className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[12.5px] font-bold whitespace-nowrap text-[var(--ink)] hover:bg-[var(--surface-2)] disabled:opacity-60"
      >
        <ArchiveRestore size={14} strokeWidth={2.2} aria-hidden />
        {pending ? t("working") : t("restore")}
      </button>
      {error ? (
        <span role="alert" className="mt-1 block text-[12px] text-[var(--red-text)]">
          {error}
        </span>
      ) : null}
    </>
  );
}
