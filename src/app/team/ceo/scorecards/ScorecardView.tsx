"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { Modal } from "@/app/Modal";
import type { Rating } from "@/lib/health";
import { fmtTarget, fmtValue, PERIODS, SOURCES, unitFor, type Card, type Status, type TeamKpi } from "@/lib/teamScorecard";
import { newId, Num, SaveNote, type SaveState } from "../tracker/TrackerBits";
import { deleteTemplate, saveMonth, saveOneShare, saveScorecardSharing, saveTemplate, setPosition } from "./actions";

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

export function ScorecardView({ userId, name, month, card, rows, accounts, teamWide, children, position, positions = [], scores, readOnly = false }: {
  /** Shared with this viewer: nothing to change, and nothing to enter. */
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
  /** Between the accounts and the setup: tasks, notes and documents. */
  children?: React.ReactNode;
  /** Scored on every client rather than the ones they manage. */
  teamWide?: boolean;
  accounts: { id: string; name: string; tracked: boolean; rating: Rating | null }[];
}) {
  const router = useRouter();
  const [state, setState] = useState<SaveState>("idle");
  const save = async (fn: () => Promise<{ error?: string }>) => {
    setState("saving");
    const r = await fn().catch(() => ({ error: "x" }));
    setState(r.error ? "error" : "saved");
    if (!r.error) router.refresh();
  };
  const groups = [...new Set(rows.map((r) => r.kpi.group ?? ""))];

  const counted = rows.filter((r) => r.status === "hit" || r.status === "miss");
  const hit = counted.filter((r) => r.status === "hit").length;
  const withGoal = rows.filter((r) => r.status !== "none").length;
  const toEnter = rows.filter((r) => r.status === "open" && r.kpi.source === "manual").length;
  // Each month so far, under the quarter's score.
  const byMonth = (k: keyof Scores) => scores.quarter.each.length > 1 ? scores.quarter.each.map((e) => `${monthShort(e.month)} ${pctText(e[k])}`).join(" · ") : `${scores.label} so far`;
  const set = (id: string, v: number | null) => save(() => saveMonth(userId, month, { values: { [id]: v } }));

  return (
    <div className="scv">
      {!readOnly && <div className="trk-savebar"><SaveNote state={state} /></div>}

      <section className="scv-scores" aria-label={`Scores, ${scores.label}`}>
        <div className="scv-main"><span>Overall, {scores.label}</span><b>{pctText(scores.quarter.overall)}</b><small>{byMonth("overall")}</small></div>
        <div><span>Scorecard</span><b>{pctText(scores.quarter.scorecard)}</b><small>{byMonth("scorecard")}</small></div>
        <div><span>Client accounts{teamWide ? ", whole team" : ""}</span><b>{pctText(scores.quarter.accountsHealth)}</b><small>{byMonth("accountsHealth")}</small></div>
        <div><span>On target in {monthShort(month)}</span><b>{hit}<i> of {withGoal}</i></b><small>{counted.length} scored so far{toEnter ? ` · ${toEnter} to enter` : ""}</small></div>
      </section>

      <section className="panel scv-kpis">
        <div className="sec-head"><h2>KPIs</h2><span className="note">{rows.length} KPIs · {scores.label} goals</span></div>
        {groups.map((g) => (
          <div key={g || "all"} className="scv-group">
            {g && <h3 className="eyebrow">{g}</h3>}
            <ul>
              {rows.filter((r) => (r.kpi.group ?? "") === g).map((r) => {
                const sub = [r.detail, r.kpi.note].filter(Boolean).join(" · ");
                return (
                  <li key={r.kpi.id}>
                    <div className="scv-name"><b>{r.kpi.label}</b>{sub && <small>{sub}</small>}</div>
                    <div className="scv-value">
                      {r.kpi.source !== "manual" || readOnly ? <b>{fmtValue(r.kpi, r.value)}</b>
                        : r.kpi.unit === "yesno" ? (
                          <select className="input tsc-yesno" aria-label={`${r.kpi.label} this month`} defaultValue={r.entered === null ? "" : r.entered >= 1 ? "1" : "0"}
                            onChange={(e) => set(r.kpi.id, e.target.value === "" ? null : Number(e.target.value))}>
                            <option value="">Enter</option><option value="1">Yes</option><option value="0">No</option>
                          </select>
                        ) : <Num label={`${r.kpi.label} this month`} value={r.entered ?? undefined} placeholder="Enter" onSave={(n) => set(r.kpi.id, n ?? null)} />}
                    </div>
                    <div className="scv-goal">{r.status === "none" ? "No goal" : <>Goal <b>{fmtTarget(r.kpi, month)}</b></>}</div>
                    <span className={`pill ${STATUS[r.status].cls}`}>{r.status === "open" && r.kpi.source !== "manual" ? "No data yet" : STATUS[r.status].text}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {!rows.length && <p className="note">{readOnly ? "No KPIs yet." : `No position matches ${name} yet. Pick one under Position and mission below.`}</p>}
      </section>

      <section className="panel">
        <div className="sec-head"><h2>{teamWide ? "All team accounts" : "Accounts"}</h2><span className="note">{accounts.length}</span></div>
        {accounts.length ? (
          <ul className="scv-accounts">
            {accounts.map((a) => (
              <li key={a.id}>
                <Link href={`/team/clients/${a.id}?tab=health`}><b>{a.name}</b></Link>
                {!a.tracked ? <span className="note">Not tracked</span> : a.rating ? <span className={`pill ${RATING[a.rating].cls}`}>{RATING[a.rating].text}</span> : <span className="note">No scorecard yet</span>}
              </li>
            ))}
          </ul>
        ) : <p className="note">{teamWide ? "No active clients." : "Not the account manager on any active clients."}</p>}
      </section>

      {children}

      {/* Setup, out of the way until it's needed. */}
      {(position || card.mission) && (
        <details className="panel history-fold" open={!readOnly && !rows.length}>
          <summary><h2>Position and mission</h2><span className="note">{card.role_title}</span></summary>
          {card.mission && <p className="tsc-mission-text">{card.mission}</p>}
          {position && (
            <div className="row" style={{ alignItems: "end", justifyContent: "space-between" }}>
              <div className="field" style={{ minWidth: 240 }}>
                <label htmlFor="tsc-position">Position</label>
                <select className="sel" id="tsc-position" value={position.picked ?? ""}
                  onChange={(e) => save(() => setPosition(userId, e.target.value || null))}>
                  <option value="">{position.title && !position.picked ? `${position.title} (matched automatically)` : "Match automatically"}</option>
                  {positions.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </div>
              <div className="row">
                {position.id && !position.custom && <Link className="btn sm line" href={`/team/ceo/scorecards?position=${position.id}`}>Edit the {position.title} scorecard</Link>}
              </div>
            </div>
          )}
          <p className="note">Scorecard is the share of KPIs on target. Client accounts is the average health of {teamWide ? "every client on the team" : `the accounts ${name} manages`} (green 100, yellow 50, red 0). Overall averages the two.</p>
        </details>
      )}
    </div>
  );
}

const monthText = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

type Mode = { id: string | null; auto_role: string | null; auto_title: string | null; people: number };

/** Change a scorecard's name, mission and KPIs: for everyone in the position. */
export function EditCard({ mode, card, back }: { mode: Mode; card: Card; back: string }) {
  const router = useRouter();
  const [c, setC] = useState(card);
  const [auto, setAuto] = useState({ role: mode.auto_role ?? "", title: mode.auto_title ?? "" });
  const finish = () => { router.push(back); router.refresh(); };
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (id: string, patch: Partial<TeamKpi>) => setC({ ...c, kpis: c.kpis.map((k) => (k.id === id ? { ...k, ...patch } : k)) });
  // KPIs whose last month has passed are folded away.
  const thisMonth = new Date().toISOString().slice(0, 7);
  const ended = (k: TeamKpi) => !!k.until && k.until < thisMonth;
  const past = c.kpis.filter(ended);
  const editor = (k: TeamKpi, i: number) => (
          <div key={k.id} className="tsc-edit">
            {(k.from || k.until) && <p className="tsc-wide" style={{ margin: 0 }}><span className="pill info">{[k.from && `Starts ${monthText(k.from)}`, k.until && `Through ${monthText(k.until)}`].filter(Boolean).join(" · ")}</span></p>}
            <div className="field tsc-wide"><label htmlFor={`k-l-${k.id}`}>KPI</label><input className="input" id={`k-l-${k.id}`} value={k.label} onChange={(e) => set(k.id, { label: e.target.value })} /></div>
            <div className="field"><label htmlFor={`k-g-${k.id}`}>Heading</label><input className="input" id={`k-g-${k.id}`} value={k.group ?? ""} placeholder="Optional" onChange={(e) => set(k.id, { group: e.target.value || undefined })} /></div>
            <div className="field"><label htmlFor={`k-s-${k.id}`}>Number comes from</label>
              <select className="sel" id={`k-s-${k.id}`} value={k.source} onChange={(e) => set(k.id, { source: e.target.value as TeamKpi["source"], period: undefined, unit: e.target.value === "manual" ? k.unit : unitFor(e.target.value as TeamKpi["source"]) })}>
                {SOURCES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select></div>
            {(k.source !== "manual" || k.period === "quarter_account") && (
              <div className="field"><label htmlFor={`k-sc-${k.id}`}>Accounts</label>
                <select className="sel" id={`k-sc-${k.id}`} value={k.scope ?? "own"} onChange={(e) => set(k.id, { scope: e.target.value as "own" | "all" })}>
                  <option value="own">The ones they manage</option><option value="all">Every account</option>
                </select></div>
            )}
            {k.source === "manual" && (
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
  );
  return (
    <div className="trk">
      <section className="panel" style={{ display: "grid", gap: 12 }}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "end" }}>
          <div className="field" style={{ minWidth: 260 }}><label htmlFor="tsc-role">Position</label>
            <input className="input" id="tsc-role" value={c.role_title} onChange={(e) => setC({ ...c, role_title: e.target.value })} placeholder="Account Manager" /></div>
          <>
            <div className="field"><label htmlFor="tsc-auto-role">Everyone with this role gets it</label>
              <select className="sel" id="tsc-auto-role" value={auto.role} onChange={(e) => setAuto({ ...auto, role: e.target.value })}>
                <option value="">No one by role</option><option value="account_manager">Account managers</option><option value="admin">Admins</option><option value="creator">Creators</option>
              </select></div>
            <div className="field"><label htmlFor="tsc-auto-title">Or job titles that include</label>
              <input className="input" id="tsc-auto-title" value={auto.title} placeholder="Director of Op" onChange={(e) => setAuto({ ...auto, title: e.target.value })} /></div>
          </>
        </div>
        <div className="field"><label htmlFor="tsc-mission">Mission</label>
          <textarea className="input" id="tsc-mission" rows={3} value={c.mission} onChange={(e) => setC({ ...c, mission: e.target.value })} /></div>
      </section>

      <section className="panel" style={{ display: "grid", gap: 10 }}>
        <h2>KPIs ({c.kpis.length - past.length})</h2>
        <p className="note">Targets are for each quarter; leave one empty for a baseline quarter. &quot;From the portal&quot; numbers fill in on their own, for their own accounts or every account.</p>
        {c.kpis.map((k, i) => ended(k) ? null : editor(k, i))}
        <div><button type="button" className="btn sm line" onClick={() => setC({ ...c, kpis: [...c.kpis, { id: newId(), label: "", source: "manual", scope: "own", unit: "pct", dir: "min", targets: [null, null, null, null] }] })}>Add a KPI</button></div>
        {past.length > 0 && (
          <details className="history-fold">
            <summary><b>Earlier KPIs ({past.length})</b> <span className="note">No longer on the scorecard. Kept so past months still show them.</span></summary>
            <div style={{ display: "grid", gap: 10, paddingTop: 10 }}>{c.kpis.map((k, i) => ended(k) ? editor(k, i) : null)}</div>
          </details>
        )}
      </section>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="btn" disabled={pending} onClick={() => start(async () => {
          const clean = { ...c, kpis: c.kpis.filter((k) => k.label.trim()) };
          const r = await saveTemplate(mode.id, { card: clean, auto_role: auto.role || null, auto_title: auto.title || null });
          if (r.error) return setError(r.error);
          finish();
        })}>{pending ? "Saving…" : mode.people > 1 ? `Save for all ${mode.people}` : "Save position"}</button>
        <button type="button" className="btn line" onClick={finish}>Cancel</button>
        {mode.id && (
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
            <p className="note">They can view it but not change it, under Scorecards in their menu. They also see the notes you post, but not private ones, and quarterly reviews once you post them. {person.name} can add their own notes too. Untick someone to stop sharing.</p>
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
