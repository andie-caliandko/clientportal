"use client";

import { useState } from "react";
import { fmtMoney } from "@/lib/ceoTracker";
import { changeNote, monthlyCost, PAID_BY, type PaidBy, type TeamLine } from "@/lib/teamPay";
import { newId, Num, SaveNote, Text, type SaveState } from "./tracker/TrackerBits";
import { saveTeamPay } from "./actions";

/** Money out: what each team member costs a month, how they're paid, and a log of every change. */
export function TeamPay({ month, initial, revenue, members, managed, today, onChange }: {
  month: string;
  /** Tells the page the new team pay, so totals like profit update right away. */
  onChange?: (team: TeamLine[]) => void;
  initial: TeamLine[];
  /** This month's recurring revenue, for "% of revenue". */
  revenue: number;
  members: { user_id: string; display_name: string }[];
  /** Accounts each teammate manages in the portal. */
  managed: Record<string, number>;
  today: string;
}) {
  const [team, setTeam] = useState(initial);
  const [state, setState] = useState<SaveState>("idle");
  const [open, setOpen] = useState<string | null>(null);

  const persist = async (next: TeamLine[]) => {
    const withCost = next.map((t) => ({ ...t, amount: monthlyCost(t) }));
    setTeam(withCost);
    onChange?.(withCost);
    setState("saving");
    const r = await saveTeamPay(month, withCost).catch(() => ({ error: "x" }));
    setState(r.error ? "error" : "saved");
  };
  /** Change one person; a pay change adds a dated note to their log by itself. */
  const edit = (id: string, patch: Partial<TeamLine>) => {
    persist(team.map((t) => {
      if (t.id !== id) return t;
      const after = { ...t, ...patch };
      const note = changeNote(t, after);
      return note ? { ...after, notes: [{ id: newId(), date: today, text: note }, ...(t.notes ?? [])] } : after;
    }));
  };
  const addNote = (id: string, text: string) => {
    if (!text.trim()) return;
    persist(team.map((t) => (t.id === id ? { ...t, notes: [{ id: newId(), date: today, text: text.trim() }, ...(t.notes ?? [])] } : t)));
  };
  const total = team.reduce((n, t) => n + monthlyCost(t), 0);
  const pct = (n: number) => (revenue ? `${Math.round((n / revenue) * 100)}%` : "—");
  // Who they are in the portal: the linked login, or a teammate with the same first name.
  const first = (n: string) => n.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const memberOf = (t: TeamLine) => t.memberId ?? members.find((m) => first(m.display_name) === first(t.label))?.user_id ?? null;
  // Positions to pick from: the ones already in use, plus the usual roles.
  const positions = [...new Set(["Account manager", "Content creator", "Operations", "Contractor", ...team.map((t) => t.position?.trim()).filter((p): p is string => !!p)])];
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

  return (
    <section className="panel" aria-labelledby="h-teampay">
      <div className="sec-head">
        <h2 id="h-teampay">Money out · your team</h2>
        <span className="row" style={{ alignItems: "center" }}><SaveNote state={state} /><span className="note">{team.length} team member{team.length === 1 ? "" : "s"}</span>
          <button type="button" className="btn sm line" onClick={() => persist([...team, { id: newId(), label: "New team member", amount: 0, paidBy: "salary", rate: 0, notes: [] }])}>+ Add team member</button></span>
      </div>
      <div className="tablewrap">
        <table className="ceo-table tp-table">
          <thead><tr><th scope="col">Name</th><th scope="col">Position</th><th scope="col">Paid by</th><th scope="col" className="kn">Pay</th><th scope="col" className="kn">Accounts / hours</th><th scope="col" className="kn">Monthly cost</th><th scope="col" className="kn">% of revenue</th><th scope="col"><span className="sr-only">Notes and remove</span></th></tr></thead>
          <tbody>
            {team.map((t) => {
              const paidBy = t.paidBy ?? "salary";
              const who = memberOf(t);
              const count = who ? managed[who] : undefined;
              return [
                <tr key={t.id}>
                  <td><div className="tp-name">
                    <Text label="Name" value={t.label} onSave={(label) => edit(t.id, { label })} />
                    {t.memberId && <span className="tp-linked" title="Linked to their portal login">Linked</span>}
                  </div></td>
                  <td>
                    <select className="sel" aria-label={`${t.label} position`} value={t.position ?? ""}
                      onChange={(e) => {
                        if (e.target.value !== "__new") return edit(t.id, { position: e.target.value });
                        const v = prompt("New position")?.trim();
                        if (v) edit(t.id, { position: v });
                      }}>
                      <option value="">Pick a position</option>
                      {positions.map((p) => <option key={p} value={p}>{p}</option>)}
                      <option value="__new">+ New position…</option>
                    </select>
                  </td>
                  <td>
                    <select className="sel" aria-label={`How ${t.label} is paid`} value={paidBy}
                      onChange={(e) => edit(t.id, { paidBy: e.target.value as PaidBy, rate: t.rate ?? t.amount, units: e.target.value === "account" && t.units === undefined && count !== undefined ? count : t.units })}>
                      {PAID_BY.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                  </td>
                  <td className="kn"><Num kind="money" label={`${t.label} pay`} value={t.rate ?? t.amount} onSave={(n) => edit(t.id, { paidBy, rate: n ?? 0 })} /></td>
                  <td className="kn">
                    {paidBy === "salary" ? (count !== undefined ? <span className="tp-accounts">{count} account{count === 1 ? "" : "s"}</span> : <span className="note" title="Link them to their portal login under Details to count their accounts">—</span>) : paidBy === "hour" ? (
                      <>
                        <Num label={`${t.label} hours`} value={t.units} placeholder="0" onSave={(n) => edit(t.id, { units: n ?? 0 })} />
                        {count !== undefined && <span className="tp-accounts sub">{count} account{count === 1 ? "" : "s"}</span>}
                      </>
                    ) : (
                      <>
                        <Num label={`${t.label} ${paidBy === "account" ? "accounts" : "hours"}`} value={t.units} placeholder={count !== undefined ? String(count) : "0"} onSave={(n) => edit(t.id, { units: n ?? 0 })} />
                        {paidBy === "account" && count !== undefined && count !== (t.units ?? 0) && (
                          <button type="button" className="linkbtn note" onClick={() => edit(t.id, { units: count })}>Manages {count} in the portal · use {count}</button>
                        )}
                      </>
                    )}
                  </td>
                  <td className="kn"><b>{fmtMoney(monthlyCost(t))}</b></td>
                  <td className="kn">{pct(monthlyCost(t))}</td>
                  <td className="team-edit">
                    <span className="row" style={{ flexWrap: "nowrap", alignItems: "center", gap: 6 }}>
                      <button type="button" className="tp-more" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
                        {open === t.id ? "Close" : `Details${t.notes?.length ? ` · ${t.notes.length}` : ""}`}
                      </button>
                      <button type="button" className="trk-x" aria-label={`Remove ${t.label}`} onClick={() => confirm(`Remove ${t.label || "this team member"} from team pay?`) && persist(team.filter((x) => x.id !== t.id))}>×</button>
                    </span>
                  </td>
                </tr>,
                open === t.id && (
                  <tr key={`${t.id}-notes`} className="tp-notes-row">
                    <td colSpan={8}>
                      <div className="tp-detail-row">
                        <label htmlFor={`tp-link-${t.id}`} className="note">Their portal login</label>
                        <select className="sel tp-link" id={`tp-link-${t.id}`} value={t.memberId ?? ""}
                          onChange={(e) => edit(t.id, { memberId: e.target.value || null })}>
                          <option value="">Not linked to a teammate</option>
                          {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
                        </select>
                        <span className="note">Linking counts the accounts they manage, for per-account pay.</span>
                      </div>
                      <form className="row tp-add-note" action={(f) => addNote(t.id, String(f.get("note") ?? ""))}>
                        <label className="sr-only" htmlFor={`tp-note-${t.id}`}>Add a note for {t.label}</label>
                        <input className="input" id={`tp-note-${t.id}`} name="note" placeholder="Took over Syli from Doni, so +1 account" />
                        <button className="btn sm">Add note</button>
                      </form>
                      {t.notes?.length ? (
                        <ol className="tp-log">
                          {t.notes.map((n) => <li key={n.id}><time>{day(n.date)}</time><span>{n.text}</span></li>)}
                        </ol>
                      ) : <p className="note">No changes yet. Raises, accounts moved and pay taken away show up here, newest first.</p>}
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
          <tfoot>
            <tr><th scope="row" colSpan={5}>Total team cost</th><td className="kn"><b>{fmtMoney(total)}</b></td><td className="kn"><b>{pct(total)}</b></td><td /></tr>
          </tfoot>
        </table>
      </div>
      <div className="row" style={{ alignItems: "center", marginTop: 12 }}>
        <span className="note">Salary is the monthly amount. Per account and hourly are pay × accounts or hours. This is the same team pay your monthly close-out uses, so profit and what you can pay yourself stay in step.</span>
      </div>
    </section>
  );
}
