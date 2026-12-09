import "server-only";
import ExcelJS from "exceljs";
import { monthName, type MonthData, type MonthSummary } from "./ceoTracker";

type Month = { month: string; data: MonthData; s: MonthSummary };

const MONEY = '"$"#,##0.00;[Red]("$"#,##0.00);"–"';
const PCT = "0.0%;[Red]-0.0%;\"–\"";

/** Column letter for a 1-based column number (1 → A, 27 → AA). */
const col = (n: number): string => (n <= 26 ? String.fromCharCode(64 + n) : col(Math.floor((n - 1) / 26)) + col(((n - 1) % 26) + 1));

/** Adds up the same line (a client, a person, an expense) across months, keyed so a renamed line stays one row. */
function lines(months: Month[], pick: (m: Month) => { key: string; label: string; amount: number }[]) {
  const rows = new Map<string, { label: string; byMonth: number[] }>();
  months.forEach((m, i) => {
    for (const l of pick(m)) {
      if (!l.amount) continue;
      const row = rows.get(l.key) ?? { label: l.label, byMonth: months.map(() => 0) };
      row.label = l.label || row.label;
      row.byMonth[i] += l.amount;
      rows.set(l.key, row);
    }
  });
  // Biggest first, like a statement reads.
  return [...rows.values()].sort((a, b) => b.byMonth.reduce((n, x) => n + x, 0) - a.byMonth.reduce((n, x) => n + x, 0));
}

/**
 * A profit and loss statement for the year, one column per month and a total, built from the
 * monthly close-out (client revenue from the CEO dashboard, added income, team pay, expenses).
 * Totals, profit, margin, taxes and take-home are Excel formulas, so editing a number updates them.
 */
export async function profitLossXlsx({ agency, primary, year, months, inProgress }: {
  agency: string; primary?: string; year: string; months: Month[];
  /** The current month, still open, so it's marked as such. */
  inProgress: string | null;
}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = agency;
  wb.created = new Date();
  const ws = wb.addWorksheet(`P&L ${year}`, { views: [{ state: "frozen", xSplit: 1, ySplit: 5 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const brand = (primary ?? "#364E4A").replace("#", "").toUpperCase().padStart(6, "0");
  const n = months.length;
  const first = 2, last = 1 + n, total = 2 + n;
  const L = col(total);

  ws.getColumn(1).width = 34;
  for (let c = first; c <= total; c++) ws.getColumn(c).width = 14;

  // Heading
  ws.mergeCells(1, 1, 1, total);
  ws.getCell(1, 1).value = agency;
  ws.getCell(1, 1).font = { bold: true, size: 16, color: { argb: `FF${brand}` } };
  ws.mergeCells(2, 1, 2, total);
  ws.getCell(2, 1).value = "Profit & Loss Statement";
  ws.getCell(2, 1).font = { bold: true, size: 13 };
  ws.mergeCells(3, 1, 3, total);
  ws.getCell(3, 1).value = n ? `${monthName(months[0].month)} to ${monthName(months[n - 1].month)}${inProgress ? ` (${monthName(inProgress, "short")} still in progress)` : ""}` : year;
  ws.getCell(3, 1).font = { italic: true, color: { argb: "FF5B6A67" } };

  // Column headings
  const head = ws.getRow(5);
  head.getCell(1).value = "";
  months.forEach((m, i) => {
    head.getCell(first + i).value = new Date(`${m.month}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" }) + (m.month === inProgress ? "*" : "");
  });
  head.getCell(total).value = `Total ${year}`;
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };
    c.alignment = { horizontal: "center" };
  });
  head.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${brand}` } };

  let r = 6;
  const section = (label: string) => {
    const row = ws.getRow(r++);
    row.getCell(1).value = label.toUpperCase();
    row.getCell(1).font = { bold: true, color: { argb: `FF${brand}` } };
    row.getCell(1).border = { bottom: { style: "thin", color: { argb: `FF${brand}` } } };
  };
  const sub = (label: string) => {
    const row = ws.getRow(r++);
    row.getCell(1).value = label;
    row.getCell(1).font = { bold: true, italic: true };
  };
  const money = (row: ExcelJS.Row, c: number) => { row.getCell(c).numFmt = MONEY; };
  // Each row's numbers (months, then the total), saved alongside the formulas so previews that don't
  // calculate (Quick Look, email and Drive previews, phones) still show them.
  const vals = new Map<number, number[]>();
  const at = (row: number, i: number) => vals.get(row)?.[i] ?? 0;
  const round = (x: number) => Math.round(x * 100) / 100;
  /** A line of plain numbers, with a SUM across the year. Returns its row number. */
  const valueRow = (label: string, values: number[], indent = 1) => {
    const row = ws.getRow(r);
    row.getCell(1).value = label;
    row.getCell(1).alignment = { indent };
    const rounded = values.map(round);
    vals.set(r, [...rounded, round(rounded.reduce((a, b) => a + b, 0))]);
    rounded.forEach((v, i) => { row.getCell(first + i).value = v; money(row, first + i); });
    row.getCell(total).value = { formula: `SUM(${col(first)}${r}:${col(last)}${r})`, result: vals.get(r)![n] };
    money(row, total);
    row.getCell(total).font = { bold: true };
    return r++;
  };
  /** A line worked out per month by formula (given the month's column letter). Returns its row number. */
  /** `calc` works out the same number in code: i is the month's index, or n for the total column. */
  const formulaRow = (label: string, f: (c: string) => string, calc: (i: number) => number, opts: { bold?: boolean; pct?: boolean; totalFormula?: string; line?: "top" | "double" } = {}) => {
    const row = ws.getRow(r);
    row.getCell(1).value = label;
    const out: number[] = [];
    for (let i = 0; i <= n; i++) out.push(opts.pct ? calc(i) : round(calc(i)));
    vals.set(r, out);
    for (let c = first; c <= total; c++) {
      const cell = row.getCell(c);
      cell.value = { formula: c === total && opts.totalFormula ? opts.totalFormula : f(col(c)), result: out[c - first] };
      cell.numFmt = opts.pct ? PCT : MONEY;
      if (opts.bold || c === total) cell.font = { bold: true };
      if (opts.line) cell.border = opts.line === "double" ? { top: { style: "thin" }, bottom: { style: "double" } } : { top: { style: "thin" } };
    }
    if (opts.bold) row.getCell(1).font = { bold: true };
    if (opts.line) row.getCell(1).border = opts.line === "double" ? { top: { style: "thin" }, bottom: { style: "double" } } : { top: { style: "thin" } };
    return r++;
  };
  const sumOf = (rows: number[]) => (c: string) => (rows.length ? rows.map((x) => `${c}${x}`).join("+") : "0");
  const addUp = (rows: number[]) => (i: number) => rows.reduce((t, x) => t + at(x, i), 0);
  /** Adds up the months (for a total column that's a SUM across the year). */
  const across = (perMonth: (i: number) => number) => (i: number) => (i === n ? Array.from({ length: n }, (_, k) => perMonth(k)).reduce((a, b) => a + b, 0) : perMonth(i));
  const blank = () => { r++; };

  // Revenue
  section("Revenue");
  const clientRows = lines(months, (m) => m.s.income.filter((x) => x.status !== "added").map((x) => ({ key: x.clientId ?? `c:${x.label}`, label: x.label, amount: x.amount })));
  const otherRows = lines(months, (m) => (m.data.extraIncome ?? []).map((x) => ({ key: `o:${x.label.trim().toLowerCase()}`, label: x.label || "Other income", amount: x.amount })));
  const revRows: number[] = [];
  if (clientRows.length) { sub("Client retainers & projects"); for (const l of clientRows) revRows.push(valueRow(l.label, l.byMonth, 2)); }
  if (otherRows.length) { sub("Other income"); for (const l of otherRows) revRows.push(valueRow(l.label, l.byMonth, 2)); }
  if (!revRows.length) revRows.push(valueRow("No revenue recorded", months.map(() => 0)));
  const revenue = formulaRow("Total Revenue", sumOf(revRows), addUp(revRows), { bold: true, line: "top" });
  blank();

  // Expenses
  section("Expenses");
  const teamRows = lines(months, (m) => (m.data.team ?? []).map((x) => ({ key: `t:${x.label.trim().toLowerCase()}`, label: x.label || "Team member", amount: x.amount })));
  const opexRows = lines(months, (m) => (m.data.expenses ?? []).map((x) => ({ key: `e:${x.label.trim().toLowerCase()}`, label: x.label || "Expense", amount: x.amount })));
  const teamIdx: number[] = [], opexIdx: number[] = [];
  if (teamRows.length) { sub("Team pay"); for (const l of teamRows) teamIdx.push(valueRow(l.label, l.byMonth, 2)); }
  const teamTotal = teamIdx.length ? formulaRow("Total Team Pay", sumOf(teamIdx), addUp(teamIdx), { line: "top" }) : null;
  if (opexRows.length) { sub("Operating expenses"); for (const l of opexRows) opexIdx.push(valueRow(l.label, l.byMonth, 2)); }
  const opexTotal = opexIdx.length ? formulaRow("Total Operating Expenses", sumOf(opexIdx), addUp(opexIdx), { line: "top" }) : null;
  const expRows = [teamTotal, opexTotal].filter((x): x is number => x !== null);
  const expenses = formulaRow("Total Expenses", sumOf(expRows), addUp(expRows), { bold: true, line: "top" });
  blank();

  // Bottom line
  const profit = formulaRow("Net Profit", (c) => `${c}${revenue}-${c}${expenses}`, (i) => at(revenue, i) - at(expenses, i), { bold: true, line: "double" });
  formulaRow("Profit Margin", (c) => `IF(${c}${revenue}=0,0,${c}${profit}/${c}${revenue})`, (i) => (at(revenue, i) ? at(profit, i) / at(revenue, i) : 0), { pct: true, totalFormula: `IF(${L}${revenue}=0,0,${L}${profit}/${L}${revenue})` });
  blank();

  // What happens to the profit, each month at that month's rates from the close-out.
  section("From Profit");
  const rateRow = (label: string, pick: (m: Month) => number) => {
    const row = ws.getRow(r);
    row.getCell(1).value = label;
    row.getCell(1).alignment = { indent: 1 };
    row.getCell(1).font = { color: { argb: "FF5B6A67" } };
    vals.set(r, months.map(pick));
    months.forEach((m, i) => { const c = row.getCell(first + i); c.value = pick(m); c.numFmt = "0%"; c.font = { color: { argb: "FF5B6A67" } }; });
    return r++;
  };
  const taxRate = rateRow("Tax rate", (m) => m.s.taxRate);
  const reinvestRate = rateRow("Reinvest rate", (m) => m.s.reinvestRate);
  const taxOf = (i: number) => (at(profit, i) > 0 ? at(profit, i) * at(taxRate, i) : 0);
  const taxes = formulaRow("Taxes to set aside", (c) => `IF(${c}${profit}>0,${c}${profit}*${c}${taxRate},0)`, across(taxOf), { totalFormula: `SUM(${col(first)}${r}:${col(last)}${r})` });
  const reinvestOf = (i: number) => (at(profit, i) > 0 ? (at(profit, i) - at(taxes, i)) * at(reinvestRate, i) : 0);
  const reinvest = formulaRow("Reinvested in the business", (c) => `IF(${c}${profit}>0,(${c}${profit}-${c}${taxes})*${c}${reinvestRate},0)`, across(reinvestOf), { totalFormula: `SUM(${col(first)}${r}:${col(last)}${r})` });
  formulaRow("You Could Pay Yourself", (c) => `${c}${profit}-${c}${taxes}-${c}${reinvest}`, (i) => at(profit, i) - at(taxes, i) - at(reinvest, i), { bold: true, line: "double" });
  blank();

  ws.mergeCells(r + 1, 1, r + 1, total);
  ws.getRow(r + 1).height = 30;
  const note = ws.getRow(r + 1).getCell(1);
  note.value = `From the monthly close-out in your portal${inProgress ? ". * The current month is still open, so its numbers can change." : "."} Client revenue includes payments still expected that month, the same as your CEO dashboard.`;
  note.font = { italic: true, size: 9, color: { argb: "FF5B6A67" } };
  note.alignment = { wrapText: true, vertical: "top" };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
