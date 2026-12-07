"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ClipboardPaste } from "lucide-react";
import { useTranslations } from "next-intl";
import { previewPortalDetail, savePortalDetail, type PreviewResult } from "@/app/actions/portal-detail";

type Preview = Extract<PreviewResult, { ok: true }>;

const GROUPS = ["consumer", "application", "rooftop", "bank", "installation", "loan", "subsidy"] as const;

/**
 * Paste a customer's page from the national portal; see what it would change;
 * save.
 *
 * Opened from a project's portal panel (`projectId` set: the page must be
 * that project's) or from the projects list (any project — the application
 * number on the page picks it). Empty CRM fields are filled; a field that
 * already holds something different is shown side by side and only replaced
 * when its box is ticked.
 */
export function PortalPasteDialog({ projectId, compact = false }: { projectId?: string; compact?: boolean }) {
  const t = useTranslations("projects.portalPaste");
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [replace, setReplace] = useState<Set<string>>(new Set());
  const [showSame, setShowSame] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ count: number; projectId: string; code: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  const reset = () => {
    setText("");
    setPreview(null);
    setReplace(new Set());
    setShowSame(false);
    setError(null);
    setSaved(null);
  };
  const close = () => {
    setOpen(false);
    reset();
  };

  const read = () =>
    start(async () => {
      setError(null);
      const r = await previewPortalDetail(text, projectId);
      if (!r.ok) setError(r.error);
      else {
        setPreview(r);
        setReplace(new Set());
      }
    });

  const save = () =>
    start(async () => {
      if (!preview) return;
      const r = await savePortalDetail(text, preview.projectId, [...replace]);
      if (!r.ok) setError(r.error);
      else {
        setSaved({ count: r.written, projectId: preview.projectId, code: preview.code });
        router.refresh();
      }
    });

  const counts = preview
    ? {
        new: preview.changes.filter((c) => c.status === "new").length,
        different: preview.changes.filter((c) => c.status === "different").length,
        same: preview.changes.filter((c) => c.status === "same").length,
      }
    : null;

  const btn = "inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-[13.5px] font-bold disabled:cursor-default disabled:opacity-50";
  const primary = `${btn} bg-[var(--orange)] text-[var(--orange-ink)]`;
  const secondary = `${btn} border border-[var(--line)] bg-[var(--surface)] text-[var(--navy-text)]`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={compact ? `${secondary} h-9 px-3 text-[12.5px]` : `${secondary} h-11`}
      >
        <ClipboardPaste size={15} aria-hidden />
        {t("button")}
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="portal-paste-title"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) close();
        }}
        className="m-auto w-[calc(100vw-2rem)] max-w-[52rem] rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] p-0 text-[var(--ink)] shadow-[var(--shadow-float)] backdrop:bg-[rgba(2,11,24,0.55)]"
      >
        {open ? (
          <div className="max-h-[88vh] overflow-y-auto px-5 py-5 sm:px-6">
            <h2 id="portal-paste-title" className="text-[19px] font-bold tracking-[-0.01em]">
              {t("title")}
            </h2>

            {saved ? (
              <div className="mt-4">
                <p className="rounded-[7px] border border-[var(--green-text)] bg-[var(--green-soft)] px-3.5 py-3 text-[14px] font-semibold text-[var(--green-text)]">
                  {t("saved", { count: saved.count, code: saved.code })}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {!projectId ? (
                    <Link href={`/projects/${saved.projectId}`} className={`${primary} no-underline`} onClick={close}>
                      {t("open", { code: saved.code })}
                    </Link>
                  ) : null}
                  <button type="button" className={secondary} onClick={reset}>
                    {t("another")}
                  </button>
                  <button type="button" className={secondary} onClick={close}>
                    {t("close")}
                  </button>
                </div>
              </div>
            ) : !preview ? (
              <>
                <p className="mt-1 text-[13.5px] text-[var(--muted)]">{t("blurb")}</p>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t("placeholder")}
                  aria-label={t("placeholder")}
                  rows={12}
                  className="mt-3 w-full rounded-[7px] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-2.5 font-mono text-[12px] text-[var(--ink)] outline-none focus:border-[var(--orange)]"
                />
                {error ? <p role="alert" className="mt-2 text-[13px] font-semibold text-[var(--red-text)]">{error}</p> : null}
                <div className="mt-3 flex gap-2">
                  <button type="button" className={primary} disabled={pending || text.trim().length < 20} onClick={read}>
                    {pending ? t("reading") : t("read")}
                  </button>
                  <button type="button" className={secondary} onClick={close}>
                    {t("close")}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-1 text-[14px]">
                  <span className="font-semibold">{preview.name}</span>{" "}
                  <span className="ref text-[var(--muted)]">
                    · {preview.code} · {preview.applicationNumber}
                  </span>
                </p>
                <p className="mt-1 text-[12.5px] text-[var(--muted)]">
                  {t("summary", { new: counts!.new, different: counts!.different, same: counts!.same })}
                </p>
                {!preview.sections.installation ? (
                  <p className="mt-2 rounded-[7px] border border-[var(--amber-border)] bg-[var(--amber-surface)] px-3 py-2 text-[12.5px] text-[var(--amber-text)]">
                    {t("noInstallation")}
                  </p>
                ) : null}

                <div className="mt-3 overflow-x-auto rounded-[7px] border border-[var(--line)]">
                  <table className="w-full border-collapse text-left text-[12.5px]">
                    <thead>
                      <tr className="bg-[var(--surface-2)] text-[11px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">
                        <th className="px-3 py-2">{t("colField")}</th>
                        <th className="px-3 py-2">{t("colCrm")}</th>
                        <th className="px-3 py-2">{t("colPortal")}</th>
                        <th className="px-3 py-2 text-right">{t("colAction")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {GROUPS.map((g) => {
                        const rows = preview.changes.filter((c) => c.group === g && (showSame || c.status !== "same"));
                        if (!rows.length) return null;
                        return [
                          <tr key={g} className="border-t border-[var(--line)] bg-[var(--surface-2)]">
                            <td colSpan={4} className="px-3 py-1.5 text-[11px] font-bold tracking-[0.05em] text-[var(--muted)] uppercase">
                              {t(`groups.${g}`)}
                            </td>
                          </tr>,
                          ...rows.map((c) => (
                            <tr key={c.key} className="border-t border-[var(--line-soft)] align-top">
                              <td className="px-3 py-2 font-semibold whitespace-nowrap">{t(`fields.${c.key}`)}</td>
                              <td className="ref max-w-56 px-3 py-2 break-words text-[var(--muted)]">{c.current ?? "—"}</td>
                              <td className="ref max-w-56 px-3 py-2 break-words">{c.incoming}</td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                {c.status === "new" ? (
                                  <span className="rounded-full bg-[var(--green-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--green-text)]">
                                    {t("statusNew")}
                                  </span>
                                ) : c.status === "same" ? (
                                  <span className="text-[11px] text-[var(--muted-soft)]">{t("statusSame")}</span>
                                ) : (
                                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-bold text-[var(--amber-text)]">
                                    <input
                                      type="checkbox"
                                      checked={replace.has(c.key)}
                                      onChange={(e) => {
                                        const next = new Set(replace);
                                        if (e.target.checked) next.add(c.key);
                                        else next.delete(c.key);
                                        setReplace(next);
                                      }}
                                    />
                                    {t("replace")}
                                  </label>
                                )}
                              </td>
                            </tr>
                          )),
                        ];
                      })}
                    </tbody>
                  </table>
                </div>

                <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-[var(--muted)]">
                  <input type="checkbox" checked={showSame} onChange={(e) => setShowSame(e.target.checked)} />
                  {t("showSame", { count: counts!.same })}
                </label>
                <p className="mt-1 text-[12px] text-[var(--muted)]">{t("alwaysStored")}</p>

                {error ? <p role="alert" className="mt-2 text-[13px] font-semibold text-[var(--red-text)]">{error}</p> : null}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className={primary} disabled={pending} onClick={save}>
                    {pending ? t("saving") : t("save", { count: counts!.new + replace.size })}
                  </button>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => {
                      setPreview(null);
                      setError(null);
                    }}
                  >
                    {t("back")}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}
      </dialog>
    </>
  );
}
