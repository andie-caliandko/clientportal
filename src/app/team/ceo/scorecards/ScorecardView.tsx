"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { Modal } from "@/app/Modal";
import type { Rating } from "@/lib/health";
import { fmtTarget, fmtValue, PERIODS, SOURCES, unitFor, type Card, type Status, type TeamKpi } from "@/lib/teamScorecard";
import { newId, Num, SaveNote, Text, type SaveState } from "../tracker/TrackerBits";
import { deleteTemplate, saveCard, saveMonth, saveOneShare, saveScorecardSharing, saveTemplate, setPosition } from "./actions";

type Row = { kpi: TeamKpi; value: number | null; /** What was typed in for this month. */ entered: number | null; detail: string | null; status: Status };
const STATUS: Record<Status, { cls: string; text: string }> = {
  hit: { cls: "ok", text: "On target" },
  miss: { cls: "crit", text: "Off target" },
  open: { cls: "warn", text: "To enter" },
  none: { cls: "info", text: "Tracking" },
  progress: { cls: "info", text: "In progress" },
};
const RATING: Record<Rating, { cls: string; text: string }> = { green: { cls: "ok", text: "Green" }, yellow: { cls: "warn", text: "Yellow" }, red: { cls: "crit", text: "Red" } };

type Scores = { scorecard: number | null; accountsHealth: number | null; overall: number | null };
const pctText = (n: number | null) => (n === null ? "—" : `${Math.round(n)}%`);
const monthShort = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" });

export function ScorecardView({ userId, name, month, card, rows, note, accounts, tasks, others = [], position, positions = [], scores, readOnly = false }: {
  /** Shared with this viewer: nothing to change, and no private notes. */
  readOnly?: boolean;
  userId: string;
  /** This month's scores, and the quarter so far (each month, and averaged). */
  scores: { month: Scores; quarter: Scores & { each: (Scores & { month: string })[] }; label: string };
  name: string;
  /** Their position, and whether they have a scorecard of their own instead. */
  position?: { id: string | null; title: string | null; custom: boolean; picked: string | null };
  positions?: { id: string; title: string }[];
  month: string;
  card: Card;
  rows: Row[];
  note?: string;
  accounts: { id: string; name: string; tracked: boolean; rating: Rating | null }[];
  tasks: { title: string; due: string; done: boolean; late: boolean; client: string | null }[];
  others?: { user_id: string; name: string; card: Card }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [state, setState] = useState<SaveState>("idle");
  const save = async (fn: () => Promise<{ error?: string }>) => {
    setState("saving");
    const r = await fn().catch(() => ({ error: "x" }));
    setState(r.error ? "error" : "saved");
    if (!r.error) router.refresh();
  };
  const groups = [...new Set(rows.map((r) => r.kpi.group ?? ""))];
  const late = tasks.filter((t) => t.late).length;
  const other = tasks.filter((t) => !t.client && !t.done);

  if (editing) return <EditCard mode={{ kind: "person", userId, name }} card={card} others={others} onDone={() => { setEditing(false); router.refresh(); }} />;

  return (
    <div className="trk">
      {!readOnly && <div className="trk-savebar"><SaveNote state={state} /></div>}
      <section className="panel tsc-mission">
        {position && <div className="row" style={{ justifyContent: "space-between", alignItems: "end" }}>
          <div className="field" style={{ minWidth: 240 }}>
            <label htmlFor="tsc-position">Position</label>
            <select className="sel" id="tsc-position" value={position.custom ? "__own" : position.picked ?? ""}
              onChange={(e) => {
                if (e.target.value === "__own") return setEditing(true);
                save(() => setPosition(userId, e.target.value || null));
              }}>
              <option value="">{position.title && !position.picked ? `${position.title} (matched automatically)` : "Match automatically"}</option>
              {positions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              <option value="__own">Their own scorecard…</option>
            </select>
          </div>
          <div className="row">
            {position.id && !position.custom && <Link className="btn sm line" href={`/team/ceo/scorecards?position=${position.id}`}>Edit the {position.title} scorecard</Link>}
            <button type="button" className="btn sm line" onClick={() => setEditing(true)}>{position.custom ? `Edit ${name}'s scorecard` : `Give ${name} their own`}</button>
          </div>
        </div>}
        {position?.custom && <p className="note">{name} has their own scorecard, so changes to {position.title ? `the ${position.title} position` : "positions"} don&apos;t reach them. Pick a position above to switch back.</p>}
        {!readOnly && !card.kpis.length && <p className="note">No position matches {name} yet. Pick one above, or give them their own scorecard.</p>}
        <h2>{card.role_title || "Scorecard"}</h2>
        {card.mission && <p className="tsc-mission-text">{card.mission}</p>}
      </section>

      <section className="panel tsc-scorepanel" aria-label="Scores">
        <div className="tsc-overall"><b>{pctText(scores.quarter.overall)}</b><span>Overall, {scores.label} so far</span></div>
        <div className="tablewrap">
          <table className="prc-table">
            <thead><tr><th scope="col"><span className="sr">Score</span></th>{scores.quarter.each.map((e) => <th key={e.month} scope="col">{monthShort(e.month)}</th>)}<th scope="col">{scores.label}</th></tr></thead>
            <tbody>
              <tr><th scope="row">Scorecard (KPIs on target)</th>{scores.quarter.each.map((e) => <td key={e.month} className="kn">{pctText(e.scorecard)}</td>)}<td className="kn"><b>{pctText(scores.quarter.scorecard)}</b></td></tr>
              <tr><th scope="row">Client accounts (health)</th>{scores.quarter.each.map((e) => <td key={e.month} className="kn">{pctText(e.accountsHealth)}</td>)}<td className="kn"><b>{pctText(scores.quarter.accountsHealth)}</b></td></tr>
              <tr><th scope="row">Overall</th>{scores.quarter.each.map((e) => <td key={e.month} className="kn">{pctText(e.overall)}</td>)}<td className="kn"><b>{pctText(scores.quarter.overall)}</b></td></tr>
            </tbody>
          </table>
        </div>
        <p className="note tsc-scorenote">Scorecard: the share of KPIs with a target that are on target. Client accounts: the average health of the accounts {name} manages (green 100, yellow 50, red 0). Overall: the two averaged.</p>
      </section>

      <section className="panel">
        <h2>KPIs this month</h2>
        <div className="tablewrap">
          <table className="prc-table tsc-kpis">
            <thead><tr><th scope="col">KPI</th><th scope="col">Target this quarter</th><th scope="col">This month</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {groups.map((g) => [
                g ? <tr key={`g-${g}`} className="trk-sub"><th colSpan={4} scope="colgroup">{g}</th></tr> : null,
                ...rows.filter((r) => (r.kpi.group ?? "") === g).map((r) => (
                  <tr key={r.kpi.id}>
                    <th scope="row">
                      {r.kpi.label}
                      {r.kpi.note && <small className="note">{r.kpi.note}</small>}
                    </th>
                    <td className="kn">{fmtTarget(r.kpi, month)}</td>
                    <td>
                      {r.kpi.source === "manual" && readOnly ? (
                        <span className="tsc-auto"><b>{fmtValue(r.kpi, r.value)}</b>{r.detail && <small className="note">{r.detail}</small>}</span>
                      ) : r.kpi.source === "manual" ? (
                        r.kpi.unit === "yesno" ? (
                          <select className="input tsc-yesno" aria-label={`${r.kpi.label} this month`} defaultValue={r.entered === null ? "" : r.entered >= 1 ? "1" : "0"}
                            onChange={(e) => save(() => saveMonth(userId, month, { values: { [r.kpi.id]: e.target.value === "" ? null : Number(e.target.value) } }))}>
                            <option value="">—</option><option value="1">Yes</option><option value="0">No</option>
                          </select>
                        ) : (
                          <>
                            <Num label={`${r.kpi.label} this month`} value={r.entered ?? undefined} placeholder="Enter"
                              onSave={(n) => save(() => saveMonth(userId, month, { values: { [r.kpi.id]: n ?? null } }))} />
                            {r.detail && <small className="note" style={{ display: "block" }}>{r.detail}</small>}
                          </>
                        )
                      ) : (
                        <span className="tsc-auto" title={r.detail ?? undefined}>
                          <b>{fmtValue(r.kpi, r.value)}</b>
                          <small className="note">From the portal{r.detail ? ` · ${r.detail}` : ""}</small>
                        </span>
                      )}
                    </td>
                    <td><span className={`pill ${STATUS[r.status].cls}`}>{STATUS[r.status].text}</span></td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      </section>

      <div className="trk-two">
        <section className="panel">
          <h2>Accounts they manage</h2>
          {accounts.length ? (
            <ul className="list">
              {accounts.map((a) => (
                <li key={a.id}>
                  <Link href={`/team/clients/${a.id}?tab=health`}>{a.name}</Link>
                  <span className="r">{!a.tracked ? <span className="note">Not tracked</span> : a.rating ? <span className={`pill ${RATING[a.rating].cls}`}>{RATING[a.rating].text}</span> : <span className="note">No scorecard yet</span>}</span>
                </li>
              ))}
            </ul>
          ) : <p className="note">They aren&apos;t account manager on any active clients.</p>}
        </section>

        <section className="panel">
          <h2>Their tasks this month</h2>
          <dl className="trk-dl">
            <div><dt>Due this month</dt><dd>{tasks.length}</dd></div>
            <div><dt>Done</dt><dd>{tasks.filter((t) => t.done).length}</dd></div>
            <div><dt>Late or overdue</dt><dd>{late ? <span className="pill crit">{late}</span> : 0}</dd></div>
          </dl>
          <h3 className="eyebrow" style={{ margin: "12px 0 4px" }}>Other work (not for a client)</h3>
          {other.length ? (
            <ul className="list">
              {other.slice(0, 8).map((t, i) => <li key={i}>{t.title}<span className="r note">{t.late ? <span className="pill crit">Overdue</span> : new Date(`${t.due}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })}</span></li>)}
            </ul>
          ) : <p className="note">Nothing open.</p>}
        </section>
      </div>

      {!readOnly && <section className="panel">
        <h2><label htmlFor="tsc-note">Notes for this month</label></h2>
        <Text id="tsc-note" area label="Notes for this month" value={note ?? ""} placeholder="Wins, what to work on, anything for their quarterly review."
          onSave={(n) => save(() => saveMonth(userId, month, { note: n }))} />
      </section>}
    </div>
  );
}

type Mode =
  | { kind: "person"; userId: string; name: string }
  | { kind: "template"; id: string | null; auto_role: string | null; auto_title: string | null; people: number };

/** Change a scorecard's name, mission and KPIs: a position's (for everyone in it) or one person's own. */
export function EditCard({ mode, card, others, onDone, back }: { mode: Mode; card: Card; others: { user_id: string; name: string; card: Card }[]; onDone?: () => void; back?: string }) {
  const router = useRouter();
  const [c, setC] = useState(card);
  const [auto, setAuto] = useState(mode.kind === "template" ? { role: mode.auto_role ?? "", title: mode.auto_title ?? "" } : { role: "", title: "" });
  const finish = () => { if (onDone) onDone(); else if (back) { router.push(back); router.refresh(); } };
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (id: string, patch: Partial<TeamKpi>) => setC({ ...c, kpis: c.kpis.map((k) => (k.id === id ? { ...k, ...patch } : k)) });
  return (
    <div className="trk">
      <section className="panel" style={{ display: "grid", gap: 12 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "end" }}>
          <div className="field" style={{ minWidth: 260 }}><label htmlFor="tsc-role">{mode.kind === "template" ? "Position" : "Scorecard name"}</label>
            <input className="input" id="tsc-role" value={c.role_title} onChange={(e) => setC({ ...c, role_title: e.target.value })} placeholder="Account Manager" /></div>
          {mode.kind === "template" && <>
            <div className="field"><label htmlFor="tsc-auto-role">Everyone with this role gets it</label>
              <select className="sel" id="tsc-auto-role" value={auto.role} onChange={(e) => setAuto({ ...auto, role: e.target.value })}>
                <option value="">No one by role</option><option value="account_manager">Account managers</option><option value="admin">Admins</option><option value="creator">Creators</option>
              </select></div>
            <div className="field"><label htmlFor="tsc-auto-title">Or job titles that include</label>
              <input className="input" id="tsc-auto-title" value={auto.title} placeholder="Director of Op" onChange={(e) => setAuto({ ...auto, title: e.target.value })} /></div>
          </>}
          {others.length > 0 && (
            <div className="field"><label htmlFor="tsc-copy">Start from</label>
              <select className="sel" id="tsc-copy" value="" aria-label="Start from a position's scorecard" onChange={(e) => {
                const o = others.find((x) => x.user_id === e.target.value);
                if (o && (!c.kpis.length || confirm(`Replace this scorecard with a copy of ${o.name}'s?`))) setC({ ...o.card, kpis: o.card.kpis.map((k) => ({ ...k, id: newId() })) });
              }}>
                <option value="">Copy a position&apos;s scorecard…</option>
                {others.map((o) => <option key={o.user_id} value={o.user_id}>{o.name}</option>)}
              </select></div>
          )}
        </div>
        <div className="field"><label htmlFor="tsc-mission">Mission</label>
          <textarea className="input" id="tsc-mission" rows={3} value={c.mission} onChange={(e) => setC({ ...c, mission: e.target.value })} /></div>
      </section>

      <section className="panel" style={{ display: "grid", gap: 10 }}>
        <h2>KPIs</h2>
        <p className="note">Targets are for each quarter; leave one empty for a baseline quarter. &quot;From the portal&quot; numbers fill in on their own, for their own accounts or every account.</p>
        {c.kpis.map((k, i) => (
          <div key={k.id} className="tsc-edit">
            <div className="field tsc-wide"><label htmlFor={`k-l-${k.id}`}>KPI</label><input className="input" id={`k-l-${k.id}`} value={k.label} onChange={(e) => set(k.id, { label: e.target.value })} /></div>
            <div className="field"><label htmlFor={`k-g-${k.id}`}>Heading</label><input className="input" id={`k-g-${k.id}`} value={k.group ?? ""} placeholder="Optional" onChange={(e) => set(k.id, { group: e.target.value || undefined })} /></div>
            <div className="field"><label htmlFor={`k-s-${k.id}`}>Number comes from</label>
              <select className="sel" id={`k-s-${k.id}`} value={k.source} onChange={(e) => set(k.id, { source: e.target.value as TeamKpi["source"], period: undefined, unit: e.target.value === "manual" ? k.unit : unitFor(e.target.value as TeamKpi["source"]) })}>
                {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select></div>
            {k.source !== "manual" ? (
              <div className="field"><label htmlFor={`k-sc-${k.id}`}>Accounts</label>
                <select className="sel" id={`k-sc-${k.id}`} value={k.scope ?? "own"} onChange={(e) => set(k.id, { scope: e.target.value as "own" | "all" })}>
                  <option value="own">The ones they manage</option><option value="all">Every account</option>
                </select></div>
            ) : (
              <div className="field"><label htmlFor={`k-u-${k.id}`}>Kind of number</label>
                <select className="sel" id={`k-u-${k.id}`} value={k.unit} onChange={(e) => set(k.id, { unit: e.target.value as TeamKpi["unit"] })}>
                  <option value="pct">Percent</option><option value="count">Count</option><option value="yesno">Yes or no</option><option value="score5">Score out of 5</option>
                </select></div>
            )}
            {k.source === "manual" && (
              <div className="field"><label htmlFor={`k-p-${k.id}`}>Target is for</label>
                <select className="sel" id={`k-p-${k.id}`} value={k.period ?? "month"} onChange={(e) => set(k.id, { period: e.target.value as TeamKpi["period"] })}>
                  {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select></div>
            )}
            <div className="field"><label htmlFor={`k-d-${k.id}`}>Goal</label>
              <select className="sel" id={`k-d-${k.id}`} value={k.dir} onChange={(e) => set(k.id, { dir: e.target.value as "min" | "max" })}>
                <option value="min">At least</option><option value="max">At most</option>
              </select></div>
            <div className="tsc-targets">
              {[0, 1, 2, 3].map((q) => (
                <label key={q}><span>Q{q + 1}</span>
                  <input className="input" inputMode="decimal" aria-label={`Q${q + 1} target`} value={k.targets[q] ?? ""}
                    onChange={(e) => { const t = [...k.targets]; t[q] = e.target.value === "" ? null : Number(e.target.value); set(k.id, { targets: t }); }} />
                </label>
              ))}
            </div>
            <div className="field tsc-wide"><label htmlFor={`k-n-${k.id}`}>Notes (optional)</label><input className="input" id={`k-n-${k.id}`} value={k.note ?? ""} onChange={(e) => set(k.id, { note: e.target.value || undefined })} /></div>
            <div className="row tsc-row-actions">
              <button type="button" className="linkbtn note" disabled={i === 0} onClick={() => { const ks = [...c.kpis]; [ks[i - 1], ks[i]] = [ks[i], ks[i - 1]]; setC({ ...c, kpis: ks }); }}>Move up</button>
              <button type="button" className="linkbtn note" onClick={() => setC({ ...c, kpis: c.kpis.filter((x) => x.id !== k.id) })}>Remove</button>
            </div>
          </div>
        ))}
        <div><button type="button" className="btn sm line" onClick={() => setC({ ...c, kpis: [...c.kpis, { id: newId(), label: "", source: "manual", scope: "own", unit: "pct", dir: "min", targets: [null, null, null, null] }] })}>Add a KPI</button></div>
      </section>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="btn" disabled={pending} onClick={() => start(async () => {
          const clean = { ...c, kpis: c.kpis.filter((k) => k.label.trim()) };
          const r = mode.kind === "template"
            ? await saveTemplate(mode.id, { card: clean, auto_role: auto.role || null, auto_title: auto.title || null })
            : await saveCard(mode.userId, clean);
          if (r.error) return setError(r.error);
          finish();
        })}>{pending ? "Saving…" : mode.kind === "template" ? (mode.people > 1 ? `Save for all ${mode.people}` : "Save position") : `Save ${mode.name}'s scorecard`}</button>
        <button type="button" className="btn line" onClick={finish}>Cancel</button>
        {mode.kind === "template" && mode.id && (
          <button type="button" className="linkbtn note" style={{ marginLeft: "auto" }} onClick={() => start(async () => {
            if (!confirm(`Remove the ${card.role_title} position? People in it keep their entered numbers but lose this scorecard.`)) return;
            const r = await deleteTemplate(mode.id!);
            if (r.error) return setError(r.error);
            finish();
          })}>Remove position</button>
        )}
      </div>
    </div>
  );
}

/** The owner picks which admins can see team scorecards. */
export function ShareScorecards({ admins, shared }: { admins: { user_id: string; display_name: string }[]; shared: string[] }) {
  const [state, action, pending] = useActionState(saveScorecardSharing, {});
  return (
    <form action={action} style={{ display: "grid", gap: 10 }}>
      <fieldset className="checks">
        <legend>Admins who can see team scorecards</legend>
        {admins.map((a) => <label key={a.user_id}><input type="checkbox" name="share" value={a.user_id} defaultChecked={shared.includes(a.user_id)} /> {a.display_name}</label>)}
        {!admins.length && <p className="note">No other admins yet.</p>}
      </fieldset>
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="flash">{state.ok}</p>}
      <div><button className="btn sm line" disabled={pending}>{pending ? "Saving…" : "Save sharing"}</button></div>
    </form>
  );
}

/** The owner shares one person's scorecard, view only, with that person or with admins. */
export function ShareOne({ person, admins, shared }: { person: { user_id: string; name: string }; admins: { user_id: string; name: string }[]; shared: string[] }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const names = [person, ...admins].filter((p) => shared.includes(p.user_id)).map((p) => p.name.split(" ")[0]);
  return (
    <>
      <button type="button" className="btn sm line" onClick={() => { setError(null); setOpen(true); }}>{names.length ? `Shared with ${names.join(", ")}` : "Share"}</button>
      {open && (
        <Modal title={`Share ${person.name}'s scorecard`} onClose={() => setOpen(false)}>
          <form style={{ display: "grid", gap: 12 }} onSubmit={(e) => {
            e.preventDefault();
            const viewers = new FormData(e.currentTarget).getAll("viewer").map(String);
            start(async () => {
              const r = await saveOneShare(person.user_id, viewers);
              if (r.error) return setError(r.error);
              setOpen(false);
            });
          }}>
            <p className="note">They can view it but not change it, under Scorecards in their menu. Your notes for the month are never shown. Untick someone to stop sharing.</p>
            <fieldset className="checks">
              <legend>Who can view it</legend>
              <label><input type="checkbox" name="viewer" value={person.user_id} defaultChecked={shared.includes(person.user_id)} /> {person.name} (their own scorecard)</label>
              {admins.map((a) => <label key={a.user_id}><input type="checkbox" name="viewer" value={a.user_id} defaultChecked={shared.includes(a.user_id)} /> {a.name} (admin)</label>)}
            </fieldset>
            {error && <p className="error">{error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save sharing"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
