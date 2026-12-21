/** Look-ahead planning: plans by month, quarter big ideas, and the "on our radar" note. */

import { rhythmWeeksOf } from "./rhythm";

export type PlanKind = "campaign" | "content" | "launch" | "shoot" | "other";
export type PlanStatus = "idea" | "planning" | "confirmed";

export type Plan = {
  id: string;
  client_id: string;
  /** yyyy-mm-01 */
  month: string;
  title: string;
  kind: PlanKind;
  status: PlanStatus;
  owner_id: string | null;
  shared: boolean;
  big_idea: boolean;
  dates: string | null;
  note: string | null;
  result: string | null;
};

export type BigIdea = { title: string; when: string };
export type Quarter = { quarter: string; theme: string | null; summary: string | null; big_ideas: BigIdea[] };

export const KIND_LABEL: Record<PlanKind, string> = {
  campaign: "Campaign", content: "Content", launch: "Launch or event", shoot: "Content shoot", other: "Other",
};
export const STATUS_LABEL: Record<PlanStatus, string> = { idea: "Idea", planning: "Planning", confirmed: "Confirmed" };
/** What the client sees for each status. */
export const CLIENT_STATUS: Record<PlanStatus, string> = { idea: "Early idea", planning: "Being planned", confirmed: "Confirmed" };

export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2027-02-01" plus n months. */
export function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
}

/** Months between two yyyy-mm-01 dates (b − a). */
export function monthsBetween(a: string, b: string) {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}

/** The month a plain day (yyyy-mm-dd) is in. */
export const monthOf = (day: string) => `${day.slice(0, 7)}-01`;

/** "2027-Q1" */
export function quarterOf(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}

/** First month of a quarter: "2027-Q2" → "2027-04-01". */
export function quarterStart(q: string) {
  const [y, n] = q.split("-Q").map(Number);
  return `${y}-${String((n - 1) * 3 + 1).padStart(2, "0")}-01`;
}

export const quarterName = (q: string) => q.replace(/^(\d{4})-(Q\d)$/, "$2 $1");

export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { name: MONTH_NAMES[m - 1], year: y };
}

/** "Jan – Apr 2027", "Nov 2026 – Feb 2027" */
export function rangeLabel(first: string, count = 4) {
  const a = monthLabel(first), b = monthLabel(addMonths(first, count - 1));
  return `${a.name.slice(0, 3)}${a.year !== b.year ? ` ${a.year}` : ""} – ${b.name.slice(0, 3)} ${b.year}`;
}

/** "Dec 7" from a plain day. */
const md = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** The four rhythm weeks of a month (yyyy-mm-01), as plain days. */
export function weeksOf(month: string) {
  const [y, m] = month.split("-").map(Number);
  return rhythmWeeksOf(y, m);
}

/** "Dec 7–13" */
export const weekLabel = (w: { start: string; end: string }) =>
  w.start.slice(0, 7) === w.end.slice(0, 7) ? `${md(w.start)}–${Number(w.end.slice(8))}` : `${md(w.start)}–${md(w.end)}`;

/** Quarter planning happens at the strategy call in the first month of the quarter before (January plans Q2). */
export function quarterPlanningMonth(q: string) {
  return addMonths(quarterStart(q), -3);
}

/**
 * What a month column should look like right now, and when it got (or gets) there.
 * Every month: at the Week 1 strategy call we lock 2 months out, shape 3 months out and bring ideas for 4 months out;
 * next month's content calendar goes to the client in Week 3.
 */
export function stageFor(offset: number, thisMonth?: string) {
  const now = thisMonth ?? "";
  const call = now ? weekLabel(weeksOf(now)[0]) : "";
  const nextCall = now ? weekLabel(weeksOf(addMonths(now, 1))[0]) : "";
  const send = now ? md(weeksOf(now)[2].start) : "";
  const callName = now ? monthLabel(now).name : "this month's";
  const nextName = now ? monthLabel(addMonths(now, 1)).name : "next month's";
  if (offset < 0) return { team: "Done", job: "Add how it went. The client sees it here.", due: "", client: "Done" };
  if (offset === 0) return { team: "Live", job: "Running now. Review the results at next month's strategy call.", due: "", client: "Happening now" };
  if (offset === 1) return { team: "Final", job: "Every plan confirmed and its tasks made. The content calendar goes to the client.", due: now ? `Calendar to client by ${send}` : "", client: "All set" };
  if (offset === 2) return { team: "Locked", job: "Each plan has an owner, dates and its tasks started.", due: now ? `Locked at the ${callName} call (${call})` : "", client: "Finalizing now" };
  if (offset === 3) return { team: "Shaped", job: "The angle and owner are picked. Ties to the quarter's big ideas.", due: now ? `Shaped at the ${callName} call (${call})` : "", client: "In the works" };
  if (offset === 4) return { team: "Ideas", job: "1–3 ideas they didn't ask for, ready to pitch.", due: now ? `Bring to the ${nextName} call (${nextCall})` : "", client: "Early ideas" };
  return { team: "Later", job: "Big ideas and their events, for now.", due: "", client: "Early ideas" };
}

/** This month's planning rhythm: what to do each week, with dates. */
export function planningRhythm(thisMonth: string) {
  const w = weeksOf(thisMonth);
  const n = (k: number) => monthLabel(addMonths(thisMonth, k)).name;
  const nextQ = quarterOf(addMonths(quarterStart(quarterOf(thisMonth)), 3));
  // The next quarter-planning call: the first month of a quarter, this month or later.
  const firstOfQuarter = monthsBetween(quarterStart(quarterOf(thisMonth)), thisMonth) === 0 ? thisMonth : quarterStart(nextQ);
  const plansFor = quarterOf(addMonths(firstOfQuarter, 3));
  const qPlan = firstOfQuarter === thisMonth;
  return {
    weeks: [
      { week: 1, when: weekLabel(w[0]), title: "Strategy call", text: `Review ${n(-1)}. Lock ${n(2)}, shape ${n(3)}, bring ideas for ${n(4)}.${qPlan ? ` Quarter planning for ${quarterName(plansFor)}.` : ""}` },
      { week: 2, when: weekLabel(w[1]), title: "Build", text: `Build ${n(1)}'s content. Make the tasks for ${n(2)}'s plans.` },
      { week: 3, when: weekLabel(w[2]), title: "Send", text: `${n(1)}'s content calendar to the client, with 48 hours for changes.` },
      { week: 4, when: weekLabel(w[3]), title: "Report", text: `Analytics report, and send the "on our radar" note.` },
    ],
    quarter: { quarter: plansFor, month: firstOfQuarter, when: weekLabel(weeksOf(firstOfQuarter)[0]), isThisMonth: firstOfQuarter === thisMonth },
    /** Which week (1–4) today is in, or 0 before this month's first Monday. */
    weekOf: (today: string) => w.findIndex((x) => today >= x.start && today <= x.end) + 1,
  };
}

/** What needs attention in a month, for the pill on its column. */
export function monthFlag(offset: number, plans: Plan[]): { tone: "" | "ok" | "warn" | "crit"; text: string } | null {
  if (offset < 1 || offset > 4) return null;
  if (!plans.length) return offset >= 3 ? { tone: "crit", text: "No ideas yet" } : { tone: "warn", text: "Nothing planned" };
  const notConfirmed = plans.filter((p) => p.status !== "confirmed").length;
  if (offset <= 2) return notConfirmed ? { tone: "warn", text: `${notConfirmed} not locked` } : { tone: "ok", text: "All final" };
  const ideas = plans.filter((p) => p.status === "idea").length;
  return ideas ? { tone: "", text: `${ideas} still ${ideas === 1 ? "an idea" : "ideas"}` } : { tone: "ok", text: "Shaped" };
}

export function cleanBigIdeas(v: unknown): BigIdea[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((b) => ({ title: String(b?.title ?? "").trim().slice(0, 120), when: String(b?.when ?? "").trim().slice(0, 60) }))
    .filter((b) => b.title)
    .slice(0, 6);
}

/** The "on our radar" message, written from shared plans, the client's events and what we need from them. */
export function radarNote(input: {
  firstName: string;
  clientName: string;
  thisMonth: string;
  plans: Plan[];
  events: { title: string; event_date: string }[];
  todos: { title: string; due: string | null }[];
  signOff: string;
}) {
  const { thisMonth } = input;
  const labels = ["all set", "finalizing now", "in the works", "early ideas"];
  const next = monthLabel(addMonths(thisMonth, 1)).name;
  const last = monthLabel(addMonths(thisMonth, 4)).name;
  let t = `Hi ${input.firstName},\n\nHere's what's on our radar for ${input.clientName}. ${next} is set, and we're already planning through ${last}. The further out, the earlier the thinking: we'll shape each one with you on our monthly calls.\n`;
  for (let i = 1; i <= 4; i++) {
    const m = addMonths(thisMonth, i);
    const list = input.plans.filter((p) => p.shared && p.month === m);
    if (!list.length) continue;
    t += `\n${monthLabel(m).name} (${labels[i - 1]})\n${list.map((p) => `• ${p.title}${p.status === "confirmed" ? " (confirmed)" : ""}`).join("\n")}\n`;
  }
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  const end = addMonths(thisMonth, 5);
  const events = input.events.filter((e) => e.event_date >= addMonths(thisMonth, 1) && e.event_date < end);
  if (events.length) t += `\nPlanning around your dates\n${events.map((e) => `• ${e.title}, ${day(e.event_date)}`).join("\n")}\n`;
  if (input.todos.length) t += `\nWhat we need from you\n${input.todos.map((x) => `• ${x.title}${x.due ? ` (by ${x.due})` : ""}`).join("\n")}\n`;
  t += `\nYou can see all of this any time on the Planning page in your portal. Anything coming up we should plan around? Add it to your Events and we'll fold it in.\n\n${input.signOff}`;
  return t;
}
