"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { Modal } from "@/app/Modal";
import { replyAsTeam } from "@/app/team/actions";
import { EventCalendar } from "@/app/events/EventCalendar";
import { printAs } from "@/app/team/clients/[id]/report/PrintButton";
import type { ClientEvent } from "@/lib/events";
import { saveQuarter, savePlan } from "./actions";
import { KIND_LABEL, STATUS_LABEL, type Plan, type PlanKind, type PlanStatus, type Quarter } from "@/lib/planning";

type Person = { user_id: string; display_name: string };

/** Add a plan to a month, or edit one. */
export function PlanButton({ clientId, month, months, plan, people, label, className = "btn sm" }: {
  clientId: string;
  month: string;
  /** Months to choose from: [value, label]. */
  months: [string, string][];
  plan?: Plan;
  people: Person[];
  label: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(async (prev: { error?: string; ok?: string }, form: FormData) => {
    const r = await savePlan(prev, form);
    if (r.ok) setOpen(false);
    return r.ok ? {} : r;
  }, {});
  const id = plan?.id ?? `new-${month}`;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal title={plan ? "Edit plan" : "New plan"} onClose={() => setOpen(false)}>
          <form action={action} className="panel">
            <h2>{plan ? "Edit plan" : "New plan"}</h2>
            <input type="hidden" name="client" value={clientId} />
            {plan && <input type="hidden" name="id" value={plan.id} />}
            <div className="field"><label htmlFor={`pt-${id}`}>Plan</label>
              <input className="input" id={`pt-${id}`} name="title" defaultValue={plan?.title} placeholder="Valentine's pre-order campaign" required /></div>
            <div className="row">
              <div className="field"><label htmlFor={`pm-${id}`}>Month</label>
                <select className="sel" id={`pm-${id}`} name="month" defaultValue={plan?.month ?? month}>
                  {months.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select></div>
              <div className="field"><label htmlFor={`pk-${id}`}>Kind</label>
                <select className="sel" id={`pk-${id}`} name="kind" defaultValue={plan?.kind ?? "campaign"}>
                  {(Object.keys(KIND_LABEL) as PlanKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                </select></div>
              <div className="field"><label htmlFor={`ps-${id}`}>Status</label>
                <select className="sel" id={`ps-${id}`} name="status" defaultValue={plan?.status ?? "idea"}>
                  {(Object.keys(STATUS_LABEL) as PlanStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
                </select></div>
            </div>
            <div className="row">
              <div className="field"><label htmlFor={`po-${id}`}>Owner</label>
                <select className="sel" id={`po-${id}`} name="owner" defaultValue={plan?.owner_id ?? ""}>
                  <option value="">No owner yet</option>
                  {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
                </select></div>
              <div className="field" style={{ flex: 2 }}><label htmlFor={`pd-${id}`}>Dates</label>
                <input className="input" id={`pd-${id}`} name="dates" defaultValue={plan?.dates ?? ""} placeholder="Feb 1–14" /></div>
            </div>
            <div className="field"><label htmlFor={`pn-${id}`}>Notes <span className="note">(only your team sees these)</span></label>
              <textarea className="input" id={`pn-${id}`} name="note" rows={3} defaultValue={plan?.note ?? ""} /></div>
            {plan && (
              <div className="field"><label htmlFor={`pr-${id}`}>How it went <span className="note">(the client sees this once the month is over)</span></label>
                <input className="input" id={`pr-${id}`} name="result" defaultValue={plan.result ?? ""} placeholder="Reach up 22%, 31 orders from the link" /></div>
            )}
            <div className="row" style={{ gap: 18 }}>
              <label className="pb-check"><input type="checkbox" name="shared" defaultChecked={plan?.shared ?? true} /> Show the client</label>
              <label className="pb-check"><input type="checkbox" name="big_idea" defaultChecked={plan?.big_idea ?? false} /> Big idea for the quarter</label>
            </div>
            {state.error && <p className="error" role="alert">{state.error}</p>}
            <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : plan ? "Save" : "Add plan"}</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** A quarter's theme, summary and big ideas. */
export function QuarterButton({ clientId, quarter, name, data }: { clientId: string; quarter: string; name: string; data: Quarter | null }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(async (prev: { error?: string; ok?: string }, form: FormData) => {
    const r = await saveQuarter(prev, form);
    if (r.ok) setOpen(false);
    return r.ok ? {} : r;
  }, {});
  return (
    <>
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>{data?.theme ? "Edit quarter" : "Set big ideas"}</button>
      {open && (
        <Modal title={`${name} big ideas`} onClose={() => setOpen(false)}>
          <form action={action} className="panel">
            <h2>{name} big ideas</h2>
            <input type="hidden" name="client" value={clientId} />
            <input type="hidden" name="quarter" value={quarter} />
            <div className="field"><label htmlFor={`qt-${quarter}`}>Theme</label>
              <input className="input" id={`qt-${quarter}`} name="theme" defaultValue={data?.theme ?? ""} placeholder="Love local" /></div>
            <div className="field"><label htmlFor={`qs-${quarter}`}>What it&apos;s about</label>
              <input className="input" id={`qs-${quarter}`} name="summary" defaultValue={data?.summary ?? ""} placeholder="Own Valentine's and spring in the neighborhood." /></div>
            <div className="field"><label htmlFor={`qb-${quarter}`}>Big ideas <span className="note">(one per line: idea | when)</span></label>
              <textarea className="input" id={`qb-${quarter}`} name="big_ideas" rows={5}
                defaultValue={(data?.big_ideas ?? []).map((b) => (b.when ? `${b.title} | ${b.when}` : b.title)).join("\n")}
                placeholder={"Valentine's pre-orders | February\nSpring workshop series | March"} /></div>
            <p className="note">The client sees the theme, what it&apos;s about, and the big ideas.</p>
            {state.error && <p className="error" role="alert">{state.error}</p>}
            <div className="row"><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** "Send on our radar note": the message is written for you; change it, then send it to the client's Messages. */
export function RadarNoteButton({ clientId, draft, to }: { clientId: string; draft: string; to: string[] }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(draft);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 5000);
    return () => clearTimeout(t);
  }, [sent]);
  const send = () => start(async () => {
    const form = new FormData();
    form.set("client", clientId);
    form.set("body", body);
    await replyAsTeam(form);
    setOpen(false);
    setSent(true);
  });
  return (
    <>
      <button type="button" className="btn sm" onClick={() => { setBody(draft); setOpen(true); }}>Send &ldquo;on our radar&rdquo; note</button>
      {sent && <span className="flash" role="status" style={{ margin: 0 }}>Sent to their Messages. They got an email too.</span>}
      {open && (
        <Modal title="Send on our radar note" onClose={() => setOpen(false)} wide>
          <div className="panel">
            <h2>Send &ldquo;on our radar&rdquo; note</h2>
            <p className="note"><b>To:</b> {to.length ? to.join(", ") : "Everyone on their portal"}</p>
            <label className="note" htmlFor="radar-body">Written from the plans marked &ldquo;Show the client&rdquo;, their events and what you need from them. Change anything before you send.</label>
            <textarea className="input pb-note" id="radar-body" value={body} onChange={(e) => setBody(e.target.value)} rows={18} />
            <div className="row" style={{ alignItems: "center" }}>
              <span className="note" style={{ marginRight: "auto" }}>Goes to their portal Messages and Slack, with the usual email.</span>
              <button type="button" className="btn sm line" onClick={() => setBody(draft)}>Start over</button>
              <button type="button" className="btn" disabled={pending || !body.trim()} onClick={send}>{pending ? "Sending…" : "Send"}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

/** "+ Event" on a month: the client's event calendar in a pop-up, opened on that month. */
export function EventButton({ clientId, clientName, events, today, month }: { clientId: string; clientName: string; events: ClientEvent[]; today: string; month: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="pb-add" onClick={() => setOpen(true)}>+ Event</button>
      {open && (
        <Modal title={`${clientName} events`} onClose={() => setOpen(false)} wide>
          <div className="panel">
            <h2>{clientName} events</h2>
            <p className="note">Click a day to add an event. It shows on the planning board and in their portal.</p>
            <EventCalendar clientId={clientId} events={events} today={today} canEdit who="their" startMonth={month} />
          </div>
        </Modal>
      )}
    </>
  );
}

/** The board as a PDF: every plan opened up, landscape, without the buttons. */
export function PlanPdfButton({ title }: { title: string }) {
  const pdf = () => {
    const closed = [...document.querySelectorAll<HTMLDetailsElement>(".pb details:not([open])")];
    printAs(title,
      () => { closed.forEach((d) => (d.open = true)); document.documentElement.classList.add("printing-plan"); },
      () => { closed.forEach((d) => (d.open = false)); document.documentElement.classList.remove("printing-plan"); });
  };
  return <button type="button" className="btn sm line" onClick={pdf}>Export PDF</button>;
}
