import { monthName, type MonthData, type MonthSummary } from "./ceoTracker";

type Month = { month: string; data: MonthData; s: MonthSummary };
type Line = { label: string; byMonth: number[] };

/** Adds up the same line (a client, a person, an expense) across months, keyed so it stays one row. */
function lines(months: Month[], pick: (m: Month) => { key: string; label: string; amount: number }[]): Line[] {
  const rows = new Map<string, Line>();
  months.forEach((m, i) => {
    for (const l of pick(m)) {
      if (!l.amount) continue;
      const row = rows.get(l.key) ?? { label: l.label, byMonth: months.map(() => 0) };
      row.label = l.label || row.label;
      row.byMonth[i] += l.amount;
      rows.set(l.key, row);
    }
  });
  const sum = (l: Line) => l.byMonth.reduce((n, x) => n + x, 0);
  return [...rows.values()].sort((a, b) => sum(b) - sum(a)); // biggest first, like a statement reads
}

const cell = (v: string | number) => {
  const s = typeof v === "number" ? (Number.isFinite(v) ? (Math.round(v * 100) / 100).toFixed(2) : "") : v;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * The year's profit and loss statement as CSV: one column per month and a total, from the monthly
 * close-out (client revenue from the CEO dashboard, added income, team pay, expenses).
 * Amounts are plain numbers so Excel, Numbers and Google Sheets can add them up.
 */
export function profitLossCsv({ agency, year, months, inProgress }: { agency: string; year: string; months: Month[]; inProgress: string | null }) {
  const n = months.length;
  const out: (string | number)[][] = [];
  const zero = () => months.map(() => 0);
  const add = (a: number[], b: number[]) => a.map((x, i) => x + b[i]);
  const row = (label: string, byMonth: number[] | null, total?: number) =>
    out.push([label, ...(byMonth ?? months.map(() => "")), byMonth ? total ?? byMonth.reduce((t, x) => t + x, 0) : ""]);
  const blank = () => out.push([]);

  out.push([agency]);
  out.push(["Profit & Loss Statement"]);
  out.push([n ? `${monthName(months[0].month)} to ${monthName(months[n - 1].month)}${inProgress ? ` (${monthName(inProgress, "short")} still in progress)` : ""}` : year]);
  blank();
  out.push(["", ...months.map((m) => new Date(`${m.month}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" }) + (m.month === inProgress ? "*" : "")), `Total ${year}`]);

  // Revenue
  out.push(["REVENUE"]);
  const clients = lines(months, (m) => m.s.income.filter((x) => x.status !== "added").map((x) => ({ key: x.clientId ?? `c:${x.label}`, label: x.label, amount: x.amount })));
  const other = lines(months, (m) => (m.data.extraIncome ?? []).map((x) => ({ key: `o:${x.label.trim().toLowerCase()}`, label: x.label || "Other income", amount: x.amount })));
  let revenue = zero();
  if (clients.length) { out.push(["Client retainers & projects"]); for (const l of clients) { row(`  ${l.label}`, l.byMonth); revenue = add(revenue, l.byMonth); } }
  if (other.length) { out.push(["Other income"]); for (const l of other) { row(`  ${l.label}`, l.byMonth); revenue = add(revenue, l.byMonth); } }
  row("Total Revenue", revenue);
  // How many clients were billed each month, and how many different clients across the year.
  out.push(["Clients served", ...months.map((_, i) => String(clients.filter((c) => c.byMonth[i]).length)), String(clients.length)]);
  blank();

  // Expenses
  out.push(["EXPENSES"]);
  const team = lines(months, (m) => (m.data.team ?? []).map((x) => ({ key: `t:${x.label.trim().toLowerCase()}`, label: x.label || "Team member", amount: x.amount })));
  const opex = lines(months, (m) => (m.data.expenses ?? []).map((x) => ({ key: `e:${x.label.trim().toLowerCase()}`, label: x.label || "Expense", amount: x.amount })));
  let teamTotal = zero(), opexTotal = zero();
  if (team.length) { out.push(["Team pay"]); for (const l of team) { row(`  ${l.label}`, l.byMonth); teamTotal = add(teamTotal, l.byMonth); } row("Total Team Pay", teamTotal); }
  if (opex.length) { out.push(["Operating expenses"]); for (const l of opex) { row(`  ${l.label}`, l.byMonth); opexTotal = add(opexTotal, l.byMonth); } row("Total Operating Expenses", opexTotal); }
  const expenses = add(teamTotal, opexTotal);
  row("Total Expenses", expenses);
  blank();

  // Bottom line, and what happens to the profit at each month's rates from the close-out.
  const profit = revenue.map((r, i) => r - expenses[i]);
  const totalRev = revenue.reduce((a, b) => a + b, 0), totalProfit = profit.reduce((a, b) => a + b, 0);
  row("Net Profit", profit);
  out.push(["Profit Margin", ...profit.map((p, i) => (revenue[i] ? `${(p / revenue[i] * 100).toFixed(1)}%` : "")), totalRev ? `${(totalProfit / totalRev * 100).toFixed(1)}%` : ""]);
  blank();
  out.push(["FROM PROFIT"]);
  out.push(["Tax rate", ...months.map((m) => `${Math.round(m.s.taxRate * 100)}%`), ""]);
  out.push(["Reinvest rate", ...months.map((m) => `${Math.round(m.s.reinvestRate * 100)}%`), ""]);
  const taxes = profit.map((p, i) => (p > 0 ? p * months[i].s.taxRate : 0));
  const reinvest = profit.map((p, i) => (p > 0 ? (p - taxes[i]) * months[i].s.reinvestRate : 0));
  row("Taxes to set aside", taxes);
  row("Reinvested in the business", reinvest);
  row("You Could Pay Yourself", profit.map((p, i) => p - taxes[i] - reinvest[i]));
  blank();
  out.push([`From the monthly close-out in your portal.${inProgress ? " * The current month is still open, so its numbers can change." : ""} Finished months show what was received; the current month also counts retainers still expected.`]);

  // A byte-order mark so Excel reads accents (like VANITÉ) correctly.
  return "﻿" + out.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
