import Link from "next/link";
import type { Task } from "@/lib/types";
import { markCalendarApproved } from "./actions";
import { TaskCheck } from "./TaskMoves";
import { repeatLabel } from "@/lib/recurring";
import { isClientFacing } from "@/lib/tasks";

/** "Today", "Tomorrow", a weekday this week, otherwise "Dec 9". */
export function shortDue(iso: string, timeZone: string) {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
  const today = day(new Date());
  const d = day(new Date(iso));
  const days = Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  if (days > 1 && days < 7) return new Date(iso).toLocaleDateString("en-US", { timeZone, weekday: "long" });
  return new Date(iso).toLocaleDateString("en-US", { timeZone, month: "short", day: "numeric" });
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** A person's initials in a small circle; a dashed empty circle when no one is on it. */
function Avatar({ name, cls }: { name: string | null; cls: string }) {
  if (!name) return <span className="t-avatar empty" title="Unassigned" aria-label="Unassigned" />;
  return <span className={`t-avatar ${cls}`} title={name} aria-label={`Assigned to ${name}`}>{initials(name)}</span>;
}

/**
 * One task as a slim row: done circle, title, client, who it's on and when it's due.
 * Clicking it opens the task in a pop-up with the notes and everything else.
 */
export function TaskCard({ task: t, clientName, showClientChip = true, personName, colorOf, timeZone, canEdit, planTitle }: {
  task: Task;
  /** The plan on the planning board this task was made from. */
  planTitle?: string;
  clientName?: string;
  /** The board shows which client a task is for; a client's own page doesn't need to. */
  showClientChip?: boolean;
  personName: (id: string) => string | undefined;
  /** Each teammate's badge color (0–7). */
  colorOf: (id: string) => number | undefined;
  timeZone: string;
  canEdit: boolean;
}) {
  const overdue = !!t.due_at && new Date(t.due_at).getTime() < Date.now();
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
  const dueToday = !!t.due_at && !overdue && day(new Date(t.due_at)) === day(new Date());
  const clientPerson = t.client_assignee_id ? personName(t.client_assignee_id) ?? "Client" : null;
  // Client-facing: assigned to a client contact, or the team is waiting on the client.
  const clientFacing = isClientFacing(t);
  // Who it's on: the client contact, else the teammate it's assigned to (or who sent it to the client).
  const ownerId = clientPerson ? null : t.assignee_id ?? (clientFacing ? t.created_by : null);
  const owner = clientPerson ?? (ownerId ? personName(ownerId) ?? "Former teammate" : null);
  const avatarCls = clientPerson ? "client" : ownerId ? `who-${colorOf(ownerId) ?? 0}` : "";
  const repeat = repeatLabel(t.repeat);

  return (
    <article data-task-row={t.id} className={`task t-row ${clientFacing ? "client-task" : "team-task"} ${overdue ? "overdue" : dueToday ? "due-today" : ""}`}>
      {canEdit ? <TaskCheck id={t.id} title={t.title} forClient={!!clientPerson} /> : <span className="t-check off" aria-hidden="true" />}
      <div className="t-main">
        <Link className="task-link" href={`/team/tasks/${t.id}`} scroll={false}>{t.title}</Link>
        <div className="t-meta">
          {showClientChip && clientName && <span className={`t-client ${clientFacing ? "waiting" : ""}`}>{clientName}</span>}
          {planTitle && <span className="t-plan" title="Made from a plan on the planning board">Plan: {planTitle}</span>}
          {t.status === "doing" && <span className="t-doing">In progress</span>}
          {clientFacing && <span className="t-flag">{clientPerson ? "Client task" : "Waiting on client"}</span>}
          {(t.auto || !t.created_by) && <span className="t-auto" title="Added automatically">Auto</span>}
          {repeat && <span className="t-repeat" title={`Repeats: ${repeat}`}>↻ {repeat}</span>}
          {t.note && <span className="t-has-note" title="Has notes" aria-label="Has notes">≡</span>}
        </div>
      </div>
      <div className="t-side">
        <Avatar name={owner} cls={avatarCls} />
        {t.due_at
          ? <span className={`t-due ${overdue ? "crit" : dueToday ? "warn" : ""}`}>{shortDue(t.due_at, timeZone)}</span>
          : <span className="t-due none" title="No due date">—</span>}
      </div>
    </article>
  );
}

/** A content calendar the client hasn't approved yet, shown with their other waiting items. */
export function ApprovalCard({ cal, clientName, timeZone, showClient = true, canEdit }: {
  cal: { id: string; client_id: string; month: string; rella_url: string; due_at: string };
  clientName: string;
  timeZone: string;
  showClient?: boolean;
  canEdit: boolean;
}) {
  const month = new Date(`${cal.month.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long" });
  const late = new Date(cal.due_at).getTime() < Date.now();
  const due = new Date(cal.due_at).toLocaleString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <article className="task t-row client-task">
      {canEdit ? (
        <form action={markCalendarApproved} className="t-check-form">
          <input type="hidden" name="id" value={cal.id} />
          <button className="t-check" title="Mark approved for them" aria-label={`Mark the ${month} calendar approved for them`}><span aria-hidden="true">✓</span></button>
        </form>
      ) : <span className="t-check off" aria-hidden="true" />}
      <div className="t-main">
        <a className="task-link" href={cal.rella_url} target="_blank" rel="noreferrer" title="If they don't reply by then, it's approved automatically and flagged.">Approve the {month} content calendar</a>
        <div className="t-meta">
          {showClient && <Link className="t-client waiting" href={`/team/clients/${cal.client_id}`}>{clientName}</Link>}
          <span className="t-flag">Approval</span>
        </div>
      </div>
      <div className="t-side">
        <span className="t-avatar client" title={`${clientName} approves`}>{initials(clientName)}</span>
        <span className={`t-due ${late ? "crit" : ""}`} title={`Due ${due}`}>{shortDue(cal.due_at, timeZone)}</span>
      </div>
    </article>
  );
}
