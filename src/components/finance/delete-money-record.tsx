"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { deleteCustomerAdvance, deletePayment } from "@/app/actions/payments";

/**
 * Deletes one payment received, or one amount given to a customer, after a
 * confirmation dialog that names exactly what is about to go.
 *
 * The amount stops counting in every total at once; the audit log keeps what
 * it was.
 */
export function DeleteMoneyRecord({
  kind,
  id,
  amount,
  date,
  who,
}: {
  kind: "payment" | "advance";
  id: string;
  /** Already formatted, e.g. ₹25,000. */
  amount: string;
  date: string;
  /** Customer or project label, shown in the dialog. */
  who?: string;
}) {
  const t = useTranslations("finance.delete");
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  function close() {
    if (pending) return;
    setOpen(false);
    setError(null);
  }

  async function confirm() {
    setPending(true);
    setError(null);
    const r = kind === "payment" ? await deletePayment(id) : await deleteCustomerAdvance(id);
    setPending(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t(kind === "payment" ? "buttonPayment" : "buttonAdvance")}
        aria-label={t(kind === "payment" ? "buttonPayment" : "buttonAdvance")}
        className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--red-border)] hover:text-[var(--red-text)]"
      >
        <Trash2 size={14} strokeWidth={2.3} aria-hidden />
      </button>
      <dialog
        ref={ref}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => {
          if (e.target === ref.current) close();
        }}
        className="m-auto w-[calc(100vw-2rem)] max-w-[26rem] rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] p-0 text-left text-[var(--ink)] shadow-[var(--shadow-float)] backdrop:bg-[rgba(2,11,24,0.78)] backdrop:backdrop-blur-[3px]"
      >
        {open ? (
          <div className="px-5 py-5">
            <h2 className="text-[18px] font-bold tracking-[-0.01em]">
              {t(kind === "payment" ? "titlePayment" : "titleAdvance")}
            </h2>
            <div className="mt-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-3">
              <div className="num text-[20px] font-extrabold">{amount}</div>
              <div className="mt-0.5 text-[12.5px] text-[var(--muted)]">
                {who ? `${who} · ` : ""}
                {date}
              </div>
            </div>
            <p className="mt-3 text-[13px] text-[var(--muted)]">
              {t(kind === "payment" ? "bodyPayment" : "bodyAdvance")}
            </p>
            {error ? (
              <p role="alert" className="mt-3 text-[12.5px] text-[var(--red-text)]">
                {error}
              </p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={close}
                disabled={pending}
                autoFocus
                className="h-9 cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3.5 text-[12.5px] font-bold text-[var(--ink)] hover:bg-[var(--surface-2)] disabled:opacity-60"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={confirm}
                disabled={pending}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--red-text)] px-3.5 text-[12.5px] font-bold text-white hover:opacity-90 disabled:opacity-60"
              >
                <Trash2 size={13} strokeWidth={2.4} aria-hidden />
                {pending ? t("deleting") : t("confirm")}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
