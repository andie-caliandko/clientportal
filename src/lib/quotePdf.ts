import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { pdfSafe, wrap } from "./answersPdf";
import { pdfBrand, titleCase } from "./pdfBrand";
import { CADENCE_LABEL, optionSummary, pickTotal, quoteTotals, type Quote, type Rates } from "./pricing";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });

/** A quote for the prospect: each option, what's included and its price. Never hours, rates or costs. */
export async function quotePdf(opts: { agency: string; primary?: string; date: string; quote: Quote; r: Rates; logo?: string; clientName?: string }) {
  const { quote: q } = opts;
  if (q.picks) return builtQuotePdf(opts);
  const doc = await PDFDocument.create();
  doc.setTitle(`${opts.agency} proposal for ${q.business || q.name}`);
  doc.setAuthor(opts.agency);
  const brand = await pdfBrand(doc, opts.primary);
  const W = 612, H = 792, M = 56, width = W - M * 2;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const room = (need: number) => { if (y - need < M) { page = doc.addPage([W, H]); y = H - M; } };
  const draw = (text: string, font: PDFFont, size: number, gap = 4, x = M, w = width) => {
    for (const line of wrap(pdfSafe(text, font), font, size, w)) {
      room(size);
      page.drawText(line, { x, y: y - size, size, font, color: brand.ink });
      y -= size + gap;
    }
  };

  draw(opts.agency.toUpperCase(), brand.label, 9);
  y -= 4;
  draw(`${titleCase("Your investment")}${q.business || q.name ? `, ${q.business || q.name}` : ""}`, brand.heading, 28, 8);
  draw(opts.date, brand.body, 10);
  y -= 16;

  for (const o of q.options) {
    const s = optionSummary(o, opts.r);
    room(110);
    page.drawRectangle({ x: M, y: y - 52, width, height: 52, color: brand.tint });
    page.drawText(pdfSafe(titleCase(o.label), brand.heading), { x: M + 14, y: y - 34, size: 20, font: brand.heading, color: brand.ink });
    const prices = [
      s.monthly.hours || s.monthly.cost ? `${money(s.monthly.price)} / month` : "",
      s.once.hours || s.once.cost ? `${money(s.once.price)} one time` : "",
    ].filter(Boolean).join("  +  ");
    const pw = brand.label.widthOfTextAtSize(prices, 12);
    page.drawText(pdfSafe(prices, brand.label), { x: M + width - 14 - pw, y: y - 31, size: 12, font: brand.label, color: brand.ink });
    y -= 70;
    const groups = [...new Set(o.lines.map((l) => l.group ?? ""))];
    for (const g of groups) {
      const lines = o.lines.filter((l) => (l.group ?? "") === g && l.label.trim());
      if (!lines.length) continue;
      if (g) { room(30); draw(g.toUpperCase(), brand.label, 9, 6); }
      for (const l of lines) {
        room(14);
        page.drawCircle({ x: M + 4, y: y - 6, size: 1.8, color: brand.ink });
        draw(`${l.label}${l.once && s.monthly.hours ? " (one time)" : ""}`, brand.body, 10.5, 4, M + 14, width - 14);
      }
      y -= 8;
    }
    y -= 14;
  }
  return doc.save();
}

/**
 * A quote made in the quote builder, as a clean branded proposal: logo, who it's for, each item
 * with what's included and its price, the totals and any note. Never hours, rates or costs.
 */
async function builtQuotePdf(opts: { agency: string; primary?: string; date: string; quote: Quote; logo?: string; clientName?: string }) {
  const q = opts.quote, picks = q.picks ?? [];
  const doc = await PDFDocument.create();
  const who = opts.clientName || q.business || q.contact || q.name;
  doc.setTitle(`${opts.agency} proposal for ${who}`);
  doc.setAuthor(opts.agency);
  const b = await pdfBrand(doc, opts.primary);
  const W = 612, H = 792, M = 56, width = W - M * 2;
  const muted = rgb(0.42, 0.47, 0.46);
  let page = doc.addPage([W, H]);
  let y = H - M;
  const footer = () => {
    const t = pdfSafe(`${opts.agency}  ·  Proposal for ${who}`, b.body);
    page.drawText(t, { x: M, y: 32, size: 8, font: b.body, color: muted });
  };
  footer();
  // Content can run down to just above the footer line.
  const room = (need: number) => { if (y - need < 50) { page = doc.addPage([W, H]); y = H - M; footer(); } };
  const textAt = (t: string, x: number, yy: number, font: PDFFont, size: number, color = b.ink) =>
    page.drawText(pdfSafe(t, font), { x, y: yy, size, font, color });
  const rightAt = (t: string, xr: number, yy: number, font: PDFFont, size: number, color = b.ink) => {
    const safe = pdfSafe(t, font);
    page.drawText(safe, { x: xr - font.widthOfTextAtSize(safe, size), y: yy, size, font, color });
  };

  // Header: logo on the left, "Proposal" and the date on the right.
  let logoDrawn = false;
  if (opts.logo?.startsWith("/") && /\.png$/i.test(opts.logo)) {
    try {
      const img = await doc.embedPng(await readFile(path.join(process.cwd(), "public", opts.logo.replace(/^\/+/, ""))));
      const h = 40, w = (img.width / img.height) * h;
      page.drawImage(img, { x: M, y: y - h, width: Math.min(w, 200), height: h });
      logoDrawn = true;
    } catch { /* fall back to the name */ }
  }
  if (!logoDrawn) textAt(opts.agency, M, y - 24, b.heading, 22);
  rightAt("PROPOSAL", W - M, y - 14, b.label, 9);
  rightAt(opts.date, W - M, y - 30, b.body, 10, muted);
  y -= 78;

  // Who it's for.
  textAt("PREPARED FOR", M, y, b.label, 8.5, muted);
  y -= 34;
  for (const line of wrap(pdfSafe(titleCase(who), b.heading), b.heading, 32, width)) { textAt(line, M, y, b.heading, 32); y -= 36; }
  if (q.contact && q.contact !== who) { textAt(q.contact, M, y + 8, b.body, 11, muted); y -= 14; }
  y -= 8;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: b.line });
  y -= 28;

  /** One priced item on a tinted bar, with every deliverable listed under it. */
  const block = (label: string, priceText: string, inc: string[]) => {
    room(44);
    y -= 6;
    page.drawRectangle({ x: M, y: y - 24, width, height: 26, color: b.tint });
    textAt(label, M + 12, y - 16, b.label, 11);
    rightAt(priceText, W - M - 12, y - 16, b.label, 11);
    y -= 40;
    // Every deliverable, in two columns when there are a lot. Long ones wrap; nothing is cut off.
    const cols = inc.length > 6 ? 2 : 1;
    const colW = (width - 24) / cols;
    const perCol = Math.ceil(inc.length / cols);
    const wrapped = inc.map((item) => wrap(pdfSafe(item, b.body), b.body, 9.5, colW - 16));
    const colHeight = (c: number) => wrapped.slice(c * perCol, (c + 1) * perCol).reduce((n, lines) => n + lines.length * 12 + 2, 0);
    const blockH = Math.max(0, ...Array.from({ length: cols }, (_, c) => colHeight(c)));
    room(blockH + 4);
    for (let c = 0; c < cols; c++) {
      let yy = y;
      for (const lines of wrapped.slice(c * perCol, (c + 1) * perCol)) {
        const x = M + 14 + c * colW;
        page.drawCircle({ x: x + 2, y: yy + 3, size: 1.6, color: b.ink });
        lines.forEach((line, li) => page.drawText(line, { x: x + 9, y: yy - li * 12, size: 9.5, font: b.body, color: b.ink }));
        yy -= lines.length * 12 + 2;
      }
    }
    y -= blockH + 10;
  };
  const heading = (title: string) => { room(60); textAt(titleCase(title), M, y, b.heading, 20); y -= 22; };

  // Monthly: everything rolled into one package with one price, so the client never sees what each piece costs.
  // Production fees are billed on their own, so they stay out of the package price.
  const monthly = picks.filter((p) => p.kind === "monthly" && p.group !== "production");
  if (monthly.length) {
    heading("Monthly");
    const pkg = monthly.find((p) => p.group === "package");
    const deliverables: string[] = [];
    const add = (x: string) => { const t = x.trim(); if (t && !deliverables.includes(t)) deliverables.push(t); };
    for (const p of monthly.filter((x) => x.group === "posting")) add(p.label.replace(/\s*\(included\)\s*$/i, ""));
    for (const i of pkg?.includes ?? []) add(i);
    for (const p of monthly.filter((x) => x !== pkg && x.group !== "posting")) {
      if (p.unit === "hour") {
        const n = p.qty ?? 1;
        add(`${n} extra hour${n === 1 ? "" : "s"} of ${p.label.replace(/^extra hour:\s*/i, "").toLowerCase()} on your shoot day`);
      } else {
        // The add-on's name first ("Quarterly content shoots"), then what it covers.
        add(p.label);
        (p.includes ?? []).forEach(add);
      }
    }
    const total = quoteTotals(monthly).monthly;
    block(pkg?.label ?? "Your Monthly Package", monthly.some((p) => p.price === null) && !total ? "To be confirmed" : `${money(total)} / month`, deliverables);
    y -= 18;
  }

  // A production fee billed every month (clients with monthly content shoots).
  for (const p of picks.filter((x) => x.kind === "monthly" && x.group === "production")) {
    if (!monthly.length) heading("Monthly");
    block(p.label.replace(/^production fee/i, "Production Fee"), p.price === null ? "To be confirmed" : `${money(pickTotal(p))} / month`, (p.includes ?? []).filter(Boolean));
    room(18);
    y += 2;
    textAt("Billed separately each month and must be paid before each content shoot date.", M + 14, y, b.label, 9.5);
    y -= 26;
  }

  // One time: each project on its own, with its price.
  // One-time items first, then fees charged with each quarterly or twice-yearly shoot.
  const once = picks.filter((p) => p.kind === "one_time" && !p.cadence);
  const perShoot = picks.filter((p) => p.kind === "one_time" && p.cadence);
  for (const [title, list] of [["One time", once], ["Per shoot", perShoot]] as const) {
    if (!list.length) continue;
    heading(title);
    for (const p of list) {
      const hrs = p.unit === "hour" ? ` · ${p.qty ?? 1} hour${(p.qty ?? 1) === 1 ? "" : "s"}` : "";
      const every = p.cadence ? ` ${CADENCE_LABEL[p.cadence]}` : "";
      block(`${p.label.replace(/^production fee/i, "Production Fee")}${hrs}`, p.price === null ? "To be confirmed" : `${money(pickTotal(p))}${every}`, (p.includes ?? []).filter(Boolean));
      if (p.group === "production") {
        // Production fees are paid up front.
        room(18);
        y += 2;
        textAt(p.cadence ? `Billed separately ${CADENCE_LABEL[p.cadence]} and must be paid before each content shoot date.` : "Billed separately and must be paid before the content shoot date.", M + 14, y, b.label, 9.5);
        y -= 18;
      }
    }
    y -= 18;
  }

  // Totals.
  const t = quoteTotals(picks.filter((p) => p.group !== "production"));
  const lines: [string, string][] = [];
  // Just the monthly price. One-time projects already show their own price; no agreement totals.
  if (t.monthly) lines.push(["Monthly Investment", `${money(t.monthly)} / month`]);
  else if (t.oneTime) lines.push(["One-Time Investment", money(t.oneTime)]);
  if (lines.length) {
    const h = 22 + lines.length * 22;
    room(h + 8);
    y -= 4;
    page.drawRectangle({ x: M, y: y - h, width, height: h, color: b.ink });
    const cream = rgb(0.96, 0.94, 0.91);
    lines.forEach(([l, v], i) => {
      const yy = y - 26 - i * 22;
      textAt(l, M + 16, yy, i === 0 ? b.label : b.body, i === 0 ? 12 : 10.5, cream);
      rightAt(v, W - M - 16, yy, b.label, i === 0 ? 14 : 11, cream);
    });
    y -= h + 24;
  }

  // Any shoot on the quote: who covers studios and travel.
  if (picks.some((p) => p.group === "shoots" || p.group === "photo")) {
    const fees = [
      "Studio Fees: if a shoot takes place at a studio, the studio rental is paid by the client.",
      "In-state travel: shoots away from our home base include a Mileage Fee.",
      "Out-of-state travel: shoots outside Georgia include a Production Fee to cover travel, accommodations and related costs.",
    ];
    room(30 + fees.length * 15);
    textAt("SHOOT FEES", M, y, b.label, 8.5, muted);
    y -= 16;
    for (const f of fees) for (const line of wrap(pdfSafe(f, b.body), b.body, 9.5, width)) { room(14); textAt(line, M, y, b.body, 9.5); y -= 13; }
    y -= 14;
  }

  if (q.notes?.trim()) {
    room(32);
    textAt("NOTES", M, y, b.label, 8.5, muted);
    y -= 16;
    for (const line of wrap(pdfSafe(q.notes.trim(), b.body), b.body, 10.5, width)) { room(14); textAt(line, M, y, b.body, 10.5); y -= 15; }
  }
  return doc.save();
}
