// What the owner pays each team member, kept on the CEO tracker's monthly "team" lines so profit and
// take-home stay in step. Each line can say how they're paid (salary, per account, hourly) and keeps
// a short log of changes: raises, accounts moved, pay taken away.

import type { Line } from "./ceoTracker";

export type PaidBy = "salary" | "account" | "hour";
export const PAID_BY: { id: PaidBy; label: string; unit: string | null }[] = [
  { id: "salary", label: "Monthly salary", unit: null },
  { id: "account", label: "Per account", unit: "accounts" },
  { id: "hour", label: "Hourly", unit: "hours" },
];

export type PayNote = { id: string; date: string; text: string };
export type TeamLine = Line & {
  position?: string;
  paidBy?: PaidBy;
  /** Salary per month, pay per account, or pay per hour. */
  rate?: number;
  /** Accounts or hours a month (not used for salary). */
  units?: number;
  /** The teammate in the portal, so their accounts can be counted. */
  memberId?: string | null;
  notes?: PayNote[];
};

/** What a line costs a month. Lines from before pay types existed keep their amount. */
export function monthlyCost(t: TeamLine) {
  if (!t.paidBy || t.rate === undefined) return t.amount ?? 0;
  if (t.paidBy === "salary") return t.rate;
  return t.rate * (t.units ?? 0);
}

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });

/** How someone is paid, in words: "$3,200 a month", "$450 × 12 accounts". */
export function payText(t: TeamLine) {
  if (!t.paidBy || t.rate === undefined) return `${money(t.amount ?? 0)} a month`;
  if (t.paidBy === "salary") return `${money(t.rate)} a month`;
  return `${money(t.rate)} × ${t.units ?? 0} ${t.paidBy === "account" ? "accounts" : "hours"}`;
}

/** A note for the log when pay changes, so the history writes itself. Null when nothing that matters changed. */
export function changeNote(before: TeamLine, after: TeamLine): string | null {
  const was = payText(before), now = payText(after);
  if (was === now) return null;
  return `Pay changed from ${was} to ${now} (${money(monthlyCost(before))} → ${money(monthlyCost(after))} a month)`;
}

const num = (v: unknown, max = 1_000_000) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : undefined;
};
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);

/** Only known fields, sensible numbers, and the amount always matching the pay. */
export function cleanTeam(input: unknown): TeamLine[] | null {
  if (!Array.isArray(input) || input.length > 60) return null;
  const out: TeamLine[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const id = str(r.id, 40);
    if (!/^[\w-]{1,40}$/.test(id)) return null;
    const paidBy = PAID_BY.some((p) => p.id === r.paidBy) ? (r.paidBy as PaidBy) : undefined;
    const line: TeamLine = {
      id,
      label: str(r.label, 120),
      amount: num(r.amount) ?? 0,
      ...(r.position !== undefined ? { position: str(r.position, 120) } : {}),
      ...(paidBy ? { paidBy } : {}),
      ...(num(r.rate) !== undefined ? { rate: num(r.rate) } : {}),
      ...(num(r.units, 10_000) !== undefined ? { units: num(r.units, 10_000) } : {}),
      ...(typeof r.memberId === "string" && /^[0-9a-f-]{36}$/.test(r.memberId) ? { memberId: r.memberId } : {}),
      notes: (Array.isArray(r.notes) ? r.notes : []).slice(0, 200).flatMap((n) => {
        const x = n as Record<string, unknown>;
        const date = str(x?.date, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(date) && str(x?.text, 1000).trim()
          ? [{ id: str(x.id, 40) || `${date}-${Math.random().toString(36).slice(2, 8)}`, date, text: str(x.text, 1000).trim() }] : [];
      }),
    };
    line.amount = monthlyCost(line);
    out.push(line);
  }
  return out;
}
