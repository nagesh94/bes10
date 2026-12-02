import type { ReactNode } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";

/**
 * The operations board's pieces.
 *
 * Server components only — nothing here needs state. Built on the same
 * tokens as the hardware panels in `fleet.tsx`, so the two halves of the
 * dashboard read as one page.
 */

type Tone = "ink" | "gold" | "green" | "red" | "amber" | "navy";

const TONE: Record<Tone, { icon: string; value: string }> = {
  ink: { icon: "bg-[var(--surface-2)] text-[var(--ink)]", value: "text-[var(--ink)]" },
  gold: { icon: "bg-[var(--gold-soft)] text-[var(--gold-text)]", value: "text-[var(--gold-text)]" },
  green: { icon: "bg-[var(--green-soft)] text-[var(--green-text)]", value: "text-[var(--ink)]" },
  red: { icon: "bg-[var(--red-soft)] text-[var(--red-text)]", value: "text-[var(--red-text)]" },
  amber: { icon: "bg-[var(--amber-soft)] text-[var(--amber-text)]", value: "text-[var(--ink)]" },
  navy: { icon: "bg-[var(--navy-soft)] text-[var(--navy-text)]", value: "text-[var(--ink)]" },
};

/** One headline figure. The whole tile is the link to the list behind it. */
export function Kpi({
  href,
  icon: Icon,
  label,
  value,
  unit,
  hint,
  tone = "ink",
}: {
  href?: string;
  icon: LucideIcon;
  label: string;
  value: string;
  unit?: string;
  hint?: ReactNode;
  tone?: Tone;
}) {
  const style = TONE[tone];
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12.5px] font-semibold text-[var(--muted)]">{label}</span>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-[9px] ${style.icon}`}>
          <Icon size={16} strokeWidth={2.2} aria-hidden />
        </span>
      </div>
      <div className={`num mt-2 text-[28px] leading-none font-extrabold ${style.value}`}>
        {value}
        {unit ? <span className="ml-1 text-[14px] font-bold text-[var(--muted)]">{unit}</span> : null}
      </div>
      {hint ? <div className="mt-2 text-[12px] text-[var(--muted-soft)]">{hint}</div> : null}
    </>
  );
  const cls =
    "block rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5 shadow-[var(--shadow-card)] text-inherit no-underline transition-colors";
  return href ? (
    <Link href={href} className={`${cls} hover:border-[var(--orange-border)]`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** A panel heading with an optional link on the right. */
export function PanelHead({
  title,
  note,
  href,
  linkLabel,
}: {
  title: string;
  note?: ReactNode;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[var(--line-soft)] px-5 py-3.5">
      <h2 className="text-[15px] font-bold">{title}</h2>
      {note ? <p className="text-[12.5px] text-[var(--muted)]">{note}</p> : null}
      {href && linkLabel ? (
        <Link href={href} className="ml-auto text-[12.5px] font-semibold">
          {linkLabel} →
        </Link>
      ) : null}
    </div>
  );
}

/**
 * The nine stages as one horizontal run of columns. Height is the count,
 * so where work piles up is visible at a glance; each column opens the
 * projects list filtered to that stage.
 */
export function StagePipeline({
  stages,
}: {
  stages: Array<{ no: number; title: string; count: number; stuck: number }>;
}) {
  const max = Math.max(...stages.map((s) => s.count), 1);
  return (
    <div className="overflow-x-auto px-5 pt-5 pb-4">
      <ol className="grid min-w-[620px] grid-cols-9 gap-2">
        {stages.map((s) => (
          <li key={s.no}>
            <Link
              href={`/projects?stage=${s.no}`}
              className="group block text-inherit no-underline"
              title={`${s.no}. ${s.title}`}
            >
              <div className="flex h-[120px] items-end rounded-[8px] bg-[var(--surface-sunken)] p-1">
                <div
                  className="w-full rounded-[6px] bg-[var(--orange)] transition-opacity group-hover:opacity-85"
                  style={{ height: `${s.count > 0 ? Math.max((s.count / max) * 100, 6) : 0}%` }}
                />
              </div>
              <div className="num mt-2 text-center text-[18px] font-extrabold">{s.count}</div>
              <div className="mt-0.5 line-clamp-2 min-h-[30px] text-center text-[11.5px] leading-tight font-medium text-[var(--muted)]">
                <span className="num font-bold text-[var(--ink)]">{s.no}</span> · {s.title}
              </div>
              {s.stuck > 0 ? (
                <div className="mx-auto mt-1 w-fit rounded-full bg-[var(--amber-soft)] px-1.5 text-[10.5px] font-bold text-[var(--amber-text)]">
                  {s.stuck} ⏱
                </div>
              ) : null}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Grouped columns, one group per month. Pure CSS: every value is printed
 * in the title so a hover gives the exact figure.
 */
export function TrendBars({
  months,
  series,
}: {
  months: Array<{ key: string; label: string; values: number[] }>;
  series: Array<{ label: string; color: string }>;
}) {
  const max = Math.max(...months.flatMap((m) => m.values), 1);
  return (
    <div className="px-5 pt-4 pb-5">
      <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1.5">
        {series.map((s) => (
          <li key={s.label} className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--muted)]">
            <span className="block h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <div className="grid h-[180px] gap-3" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
        {months.map((m) => (
          <div key={m.key} className="flex min-w-0 flex-col">
            <div className="flex flex-1 items-end justify-center gap-[3px] border-b border-[var(--line)]">
              {m.values.map((v, i) => (
                <div key={i} className="flex h-full w-full max-w-[18px] flex-col justify-end" title={`${series[i]?.label}: ${v}`}>
                  {v > 0 ? (
                    <span className="num mb-0.5 text-center text-[10px] font-bold text-[var(--muted)]">{v}</span>
                  ) : null}
                  <div
                    className="w-full rounded-t-[3px]"
                    style={{
                      height: `${v > 0 ? Math.max((v / max) * 85, 3) : 0}%`,
                      backgroundColor: series[i]?.color,
                    }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-1.5 truncate text-center text-[11.5px] font-medium text-[var(--muted)]">{m.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A thin stacked bar for a part-to-whole, with its legend below. */
export function StackBar({
  parts,
}: {
  parts: Array<{ key: string; label: string; value: number; color: string; href?: string }>;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-[var(--data-track)]" role="presentation">
        {total > 0
          ? parts.map((p) =>
              p.value > 0 ? (
                <div key={p.key} style={{ width: `${(p.value / total) * 100}%`, backgroundColor: p.color }} title={`${p.label}: ${p.value}`} />
              ) : null,
            )
          : null}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2">
        {parts.map((p) => {
          const row = (
            <>
              <span className="block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: p.color }} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{p.label}</span>
              <span className="num text-[13px] font-bold">{p.value}</span>
            </>
          );
          return (
            <li key={p.key}>
              {p.href ? (
                <Link href={p.href} className="flex items-center gap-2 text-inherit no-underline hover:text-[var(--link)]">
                  {row}
                </Link>
              ) : (
                <span className="flex items-center gap-2">{row}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A small rounded label. */
export function Chip({ children, tone = "ink" }: { children: ReactNode; tone?: Tone }) {
  const cls: Record<Tone, string> = {
    ink: "bg-[var(--surface-2)] text-[var(--muted)]",
    gold: "bg-[var(--gold-soft)] text-[var(--gold-text)]",
    green: "bg-[var(--green-soft)] text-[var(--green-text)]",
    red: "bg-[var(--red-soft)] text-[var(--red-text)]",
    amber: "bg-[var(--amber-soft)] text-[var(--amber-text)]",
    navy: "bg-[var(--navy-soft)] text-[var(--navy-text)]",
  };
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11.5px] font-bold ${cls[tone]}`}>
      {children}
    </span>
  );
}

/** An empty-state line inside a panel. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-5 py-8 text-center text-[13.5px] text-[var(--muted)]">{children}</p>;
}

/**
 * A ring for counts (the finance Donut prints rupees). Server-rendered SVG;
 * the legend beside it is the table, so no figure depends on hover.
 */
export function Ring({
  slices,
  centerValue,
  centerLabel,
}: {
  slices: Array<{ key: string; label: string; value: number; color: string; href?: string }>;
  centerValue: string;
  centerLabel: string;
}) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const R = 52;
  const C = 2 * Math.PI * R;
  const gap = slices.filter((s) => s.value > 0).length > 1 ? 2.5 : 0;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-5 px-5 py-4">
      <div className="relative mx-auto h-[140px] w-[140px] shrink-0">
        <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="64" cy="64" r={R} fill="none" stroke="var(--data-track)" strokeWidth="14" />
          {total > 0
            ? slices.map((s) => {
                if (s.value <= 0) return null;
                const len = (s.value / total) * C;
                const dash = Math.max(len - gap, 0.5);
                const el = (
                  <circle
                    key={s.key}
                    cx="64"
                    cy="64"
                    r={R}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="14"
                    strokeDasharray={`${dash} ${C - dash}`}
                    strokeDashoffset={-offset}
                  >
                    <title>{`${s.label}: ${s.value}`}</title>
                  </circle>
                );
                offset += len;
                return el;
              })
            : null}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="num text-[22px] leading-tight font-extrabold">{centerValue}</div>
            <div className="mt-0.5 max-w-[90px] text-[11px] leading-tight font-medium text-[var(--muted)]">
              {centerLabel}
            </div>
          </div>
        </div>
      </div>
      <ul className="min-w-48 flex-1 space-y-0.5">
        {slices.map((s) => {
          const row = (
            <>
              <span className="block h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: s.color }} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{s.label}</span>
              <span className="num w-10 text-right text-[13px] font-bold">{s.value}</span>
              <span className="num w-10 text-right text-[12px] text-[var(--muted)]">
                {total > 0 ? `${Math.round((s.value / total) * 100)}%` : "—"}
              </span>
            </>
          );
          return (
            <li key={s.key}>
              {s.href ? (
                <Link
                  href={s.href}
                  className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-inherit no-underline hover:bg-[var(--surface-2)]"
                >
                  {row}
                </Link>
              ) : (
                <span className="flex items-center gap-2.5 px-2 py-1.5">{row}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * A running total as an area, with each period's own amount as columns
 * underneath — how installed capacity has grown and how fast.
 */
export function GrowthChart({
  points,
  unit,
  totalLabel,
  stepLabel,
}: {
  points: Array<{ key: string; label: string; step: number; total: number }>;
  unit: string;
  totalLabel: string;
  stepLabel: string;
}) {
  const W = 600;
  const H = 200;
  const PAD_L = 0;
  const PAD_R = 0;
  const PAD_T = 22;
  const PAD_B = 4;
  const maxTotal = Math.max(...points.map((p) => p.total), 1);
  const maxStep = Math.max(...points.map((p) => p.step), 1);
  const n = points.length;
  // Centred in equal columns so each point sits over its label below.
  const x = (i: number) => PAD_L + ((i + 0.5) / Math.max(n, 1)) * (W - PAD_L - PAD_R);
  const y = (v: number) => PAD_T + (1 - v / maxTotal) * (H - PAD_T - PAD_B);
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(" ");
  const area = `${line} L${x(n - 1).toFixed(1)},${H - PAD_B} L${x(0).toFixed(1)},${H - PAD_B} Z`;
  const colW = Math.min(((W - PAD_L - PAD_R) / Math.max(n, 1)) * 0.45, 22);
  const fmt = (v: number) => (v >= 100 ? Math.round(v).toLocaleString("en-IN") : v.toFixed(1));

  return (
    <div className="px-5 pt-4 pb-5">
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5">
        <li className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--muted)]">
          <span className="block h-2.5 w-2.5 rounded-[3px] bg-[var(--gold)]" />
          {totalLabel}
        </li>
        <li className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--muted)]">
          <span className="block h-2.5 w-2.5 rounded-[3px] bg-[var(--data-2)]" />
          {stepLabel}
        </li>
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[200px] w-full overflow-visible" preserveAspectRatio="none" aria-hidden>
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={0} x2={W} y1={y(maxTotal * f)} y2={y(maxTotal * f)} stroke="var(--line-soft)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {points.map((p, i) => {
          const h = p.step > 0 ? Math.max((p.step / maxStep) * (H - PAD_T - PAD_B) * 0.45, 2) : 0;
          return (
            <rect key={p.key} x={x(i) - colW / 2} y={H - PAD_B - h} width={colW} height={h} rx="2" fill="var(--data-2)" opacity="0.8">
              <title>{`${p.label}: +${fmt(p.step)} ${unit}`}</title>
            </rect>
          );
        })}
        <path d={area} fill="var(--gold)" opacity="0.16" />
        <path d={line} fill="none" stroke="var(--gold)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="mt-1.5 grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {points.map((p) => (
          <div key={p.key} className="min-w-0 text-center" title={`${p.label}: ${fmt(p.total)} ${unit} (+${fmt(p.step)})`}>
            <div className="num truncate text-[11px] font-bold">{fmt(p.total)}</div>
            <div className="truncate text-[10.5px] text-[var(--muted)]">{p.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
