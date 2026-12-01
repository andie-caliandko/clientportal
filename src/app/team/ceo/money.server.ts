import "server-only";
import { dueDate, invoiceState, monthKeyDate, startedBy } from "@/lib/ceo";
import { contractStatus } from "@/lib/contracts";
import { createClient } from "@/lib/supabase/server";
import type { Agency } from "@/lib/types";
import type { PastMonth } from "./CeoForms";

export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
export const STATE = { paid: { label: "Paid", cls: "ok" }, due: { label: "Due", cls: "warn" }, late: { label: "Late", cls: "crit" }, upcoming: { label: "Not yet due", cls: "info" } } as const;

/**
 * Money in for a month: each client's fee, contract and invoice, who has paid, what's still owed,
 * and the year so far. One loader, so the CEO dashboard and the monthly close-out always agree.
 */
export async function loadMoney(agency: Agency, month: string, today: string) {
  const tz = agency.timezone;
  const supabase = await createClient();
  const [{ data: clients }, { data: billing }, { data: invoices }, { data: members }, { data: signupRows }, { data: contractRows }, { data: imported }] = await Promise.all([
    supabase.from("clients").select("id, name, account_manager_id, start_date, archived_at").is("archived_at", null).order("name"),
    supabase.from("client_billing").select("client_id, monthly_fee, billing_day"),
    supabase.from("client_invoices").select("client_id, month, amount, status, paid_at, source, note"),
    supabase.from("agency_members").select("user_id, display_name, role").eq("agency_id", agency.id).order("display_name"),
    supabase.from("client_signups").select("*").is("client_id", null).order("created_at", { ascending: false }),
    supabase.from("client_contracts").select("id, client_id, kind, start_date, months, end_date, status, term_number, note").order("start_date", { ascending: false }),
    supabase.from("revenue_entries").select("paid_on, amount, batch_id, batch_name, created_at"),
  ]);
  // Dismissed ones (say, an existing client paying from another email) stay hidden.
  const signups = (signupRows ?? []).filter((n) => !n.dismissed_at);
  // Each client's current contract (the newest term), and how many terms they've had.
  const contractFor = (cid: string) => (contractRows ?? []).find((c) => c.client_id === cid) ?? null;
  const termsFor = (cid: string) => (contractRows ?? []).filter((c) => c.client_id === cid).length;
  const fees = new Map((billing ?? []).map((b) => [b.client_id, { fee: Number(b.monthly_fee), day: b.billing_day as number | null }]));
  const inv = (cid: string, m: string) => (invoices ?? []).find((i) => i.client_id === cid && i.month === monthKeyDate(m));
  // When billing starts: their first contract term's start (renewals add later terms), or the client's start date.
  const billingStart = (c: { id: string; start_date: string | null }) =>
    (contractRows ?? []).filter((k) => k.client_id === c.id).map((k) => k.start_date as string).sort()[0] ?? c.start_date ?? null;
  // Clients whose retainer starts after this month aren't billed yet; they're listed under Starting later.
  const startingLater = (clients ?? []).filter((c) => !startedBy(billingStart(c), month))
    .map((c) => ({ ...c, start: billingStart(c)!, fee: fees.get(c.id)?.fee ?? 0, day: fees.get(c.id)?.day ?? null }))
    .sort((a, b) => a.start.localeCompare(b.start));
  const rows = (clients ?? []).filter((c) => startedBy(billingStart(c), month)).map((c) => {
    const f0 = fees.get(c.id) ?? { fee: 0, day: null };
    // One-time projects aren't monthly revenue.
    const isProject = contractFor(c.id)?.kind === "project";
    const f = { ...f0, fee: isProject ? 0 : f0.fee, projectFee: isProject ? f0.fee : 0 };
    if (isProject) {
      // A one-time project is paid once: show that payment (whenever it was), not a bill every month.
      const payment = (invoices ?? []).filter((x) => x.client_id === c.id && x.status === "paid").sort((a, b) => String(b.paid_at).localeCompare(String(a.paid_at)))[0];
      return { ...c, ...f, isProject, invoice: payment, paid: !!payment, paidMonth: payment ? payment.month.slice(0, 7) : month, due: null as string | null, state: (payment ? "paid" : "due") as ReturnType<typeof invoiceState> };
    }
    const i = inv(c.id, month);
    const paid = i?.status === "paid";
    const start = billingStart(c);
    return { ...c, ...f, isProject, invoice: i, paid, paidMonth: month, due: dueDate(f.day, month, start), state: invoiceState(paid, f.day, month, today, start) };
  });
  const projectClients = new Set(rows.filter((r) => r.isProject).map((r) => r.id));
  const mrr = rows.reduce((n, r) => n + r.fee, 0);
  // Collected in a month: every invoice marked paid for it, at the amount paid (or the client's fee
  // if no amount was entered). One calculation for the number up top and the chart, so they always match.
  // A project payment with no amount entered never borrows the fee, so it can't be counted twice.
  const collectedIn = (m: string) =>
    (invoices ?? []).filter((i) => i.month === monthKeyDate(m) && i.status === "paid")
      .reduce((n, i) => n + Number(i.amount ?? (projectClients.has(i.client_id) ? 0 : fees.get(i.client_id)?.fee ?? 0)), 0)
    + (imported ?? []).filter((r) => r.paid_on.startsWith(m)).reduce((n, r) => n + Number(r.amount), 0);
  const collected = collectedIn(month);
  // Year to date: everything logged in the portal this year, plus revenue imported from a spreadsheet.
  const portalPaid = (invoices ?? []).filter((i) => i.status === "paid");
  const portalTotal = (filter: (month: string) => boolean) =>
    portalPaid.filter((i) => filter(String(i.month).slice(0, 7))).reduce((n, i) => n + Number(i.amount ?? (projectClients.has(i.client_id) ? 0 : fees.get(i.client_id)?.fee ?? 0)), 0);
  const importedTotal = (filter: (day: string) => boolean) => (imported ?? []).filter((r) => filter(r.paid_on)).reduce((n, r) => n + Number(r.amount), 0);
  const year = today.slice(0, 4);
  const yearTotal = portalTotal((m) => m.startsWith(year)) + importedTotal((d) => d.startsWith(year));
  const batches = [...new Map((imported ?? []).map((r) => [r.batch_id, r])).values()].map((b) => ({
    id: b.batch_id, name: b.batch_name ?? "Imported revenue", created: b.created_at,
    lines: (imported ?? []).filter((r) => r.batch_id === b.batch_id).length,
    total: (imported ?? []).filter((r) => r.batch_id === b.batch_id).reduce((n, r) => n + Number(r.amount), 0),
  }));
  const owed = rows.filter((r) => !r.paid && r.fee > 0).reduce((n, r) => n + r.fee, 0);
  const paidCount = rows.filter((r) => r.paid && (!r.isProject || r.paidMonth === month)).length;
  const late = rows.filter((r) => r.state === "late" && r.fee > 0);
  const name = (id: string | null) => members?.find((m) => m.user_id === id)?.display_name ?? "—";
  const monthLabel = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  // Collected in each of the last six months, for the trend.
  const trend = Array.from({ length: 6 }, (_, k) => shiftMonth(month, k - 5)).map((m) => ({
    m, total: collectedIn(m),
  }));
  const peak = Math.max(1, ...trend.map((t) => t.total), mrr);

  // Payment history: every month from their start (or a year back) through this month, newest first.
  const historyFor = (cid: string, start: string | null): PastMonth[] => {
    const yearBack = shiftMonth(month, -11);
    const first = start && start.slice(0, 7) < month ? (start.slice(0, 7) < shiftMonth(month, -35) ? shiftMonth(month, -35) : start.slice(0, 7)) : yearBack;
    const list: PastMonth[] = [];
    for (let m = month; m >= first; m = shiftMonth(m, -1)) {
      const i = inv(cid, m);
      list.push({ month: m, label: monthLabel(m), paid: i?.status === "paid", amount: i?.amount != null ? Number(i.amount) : null, source: i?.source ?? null,
        paidOn: i?.status === "paid" && i.paid_at ? new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(i.paid_at)) : null });
    }
    return list;
  };

  // Contracts: what each client is on and where they are in it.
  const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
  const contractInfo = (cid: string) => {
    const c = contractFor(cid);
    if (!c) return null;
    const st = contractStatus(c, today);
    const project = c.kind === "project";
    const terms = termsFor(cid);
    const label =
      st.state === "renewal" ? { t: project ? "Follow up" : "Renewal talk due", cls: "warn" }
      : st.state === "ending" ? { t: `${project ? "Wraps up" : "Ends"} in ${st.daysLeft} day${st.daysLeft === 1 ? "" : "s"}`, cls: "crit" }
      : st.state === "ended" ? { t: c.status === "ended" ? "Not renewing" : "Ended", cls: "info" }
      : st.state === "upcoming" ? { t: `Starts ${nice(c.start_date)}`, cls: "info" }
      : { t: "On track", cls: "ok" };
    const ongoing = c.kind === "ongoing";
    const nextStart = st.end ? new Date(Date.parse(`${st.end}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : null;
    return { c, st, project, ongoing, terms, label: ongoing && st.state === "active" ? { t: "Ongoing", cls: "ok" } : label, nextStart };
  };

  return {
    tz, clients, members, signups, contractRows, imported, rows, startingLater, mrr, collected, collectedIn, yearTotal, year, batches,
    owed, paidCount, late, monthLabel, trend, peak, historyFor, contractInfo, nice, name, portalPaid, projectClients, fees,
  };
}

export type Money = Awaited<ReturnType<typeof loadMoney>>;
