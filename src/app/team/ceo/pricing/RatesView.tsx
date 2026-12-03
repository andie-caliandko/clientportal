"use client";

import Link from "next/link";
import { useState } from "react";
import { fmtMoney, fmtNum, fmtPct, monthName } from "@/lib/ceoTracker";
import { DEFAULT_HOURLY, rates, WEEKS, type Line, type PricingSettings } from "@/lib/pricing";
import { Num, SaveNote, type SaveState } from "../tracker/TrackerBits";
import { savePricingSettings } from "./actions";

/** Who manages how many accounts in the portal (you and each teammate on team pay). */
export type Workload = {
  name: string; accounts: number; isYou?: boolean;
  /** Hours a week tracked in the Time Tracker over the last 4 weeks: all of it, and the part logged to clients. */
  tracked: number; trackedClient: number;
};

export function RatesView({ initial, team, expenses, workload, defaultPerAccount }: {
  initial: PricingSettings;
  team: { lines: Line[]; month: string | null };
  expenses: { lines: Line[]; month: string | null };
  workload: Workload[];
  /** A starting guess for hours a week per account (your base package's hours over 4 weeks). */
  defaultPerAccount: number;
}) {
  const [s, setS] = useState(initial);
  const [state, setState] = useState<SaveState>("idle");
  const save = async (patch: PricingSettings) => {
    setS((d) => ({ ...d, ...patch }));
    setState("saving");
    const r = await savePricingSettings(patch as Record<string, unknown>).catch(() => ({ error: "x" }));
    setState(r.error ? "error" : "saved");
  };
  const r = rates(s, team.lines, expenses.lines);
  const rate = s.hourlyRate ?? DEFAULT_HOURLY;
  const earnMonth = (s.myHours ?? 0) * WEEKS * rate;
  const goalMonth = r.salaryMonth;
  const from = (m: string | null) => (m ? `from your ${monthName(m)} monthly close-out` : "add it in your monthly close-out");

  // Capacity: each person's hours a week against the accounts they manage.
  const perAccount = s.hoursPerAccount ?? defaultPerAccount;
  const people = workload.map((w) => {
    const hours = w.isYou ? s.myHours ?? 0 : s.teamHours?.[w.name] ?? 0;
    const booked = w.accounts * perAccount;
    return { ...w, hours, booked, share: hours > 0 ? booked / hours : null };
  });
  const totalHours = people.reduce((n, p) => n + p.hours, 0);
  const totalBooked = people.reduce((n, p) => n + p.booked, 0);
  const teamShare = totalHours > 0 ? totalBooked / totalHours : 0;
  const open = Math.max(0, totalHours - totalBooked);
  const roomFor = perAccount > 0 ? Math.floor(open / perAccount) : 0;
  // What the Time Tracker says: client hours per account, next to the estimate.
  const trackedClient = people.reduce((n, p) => n + p.trackedClient, 0);
  const trackedAccounts = people.filter((p) => p.trackedClient > 0).reduce((n, p) => n + p.accounts, 0);
  const actualPerAccount = trackedAccounts ? trackedClient / trackedAccounts : null;
  const R = 52, C = 2 * Math.PI * R;
  const used = Math.min(1, teamShare);

  return (
    <div className="trk">
      <div className="trk-savebar"><SaveNote state={state} /></div>
      <section className="stats prc-rates">
        <div className="stat">
          <b>{fmtMoney(rate)}<small>/hr</small></b>
          <span>Your hourly rate · change it in Edit Menu &amp; Prices</span>
        </div>
        <div className="stat calc">
          <b>{fmtMoney(r.fullRate)}<small>/hr</small></b>
          <span>Full-cost rate: covers your salary, team pay, expenses and {fmtPct(r.margin)} profit</span>
        </div>
        <div className="stat">
          <b>{fmtMoney(earnMonth)}</b>
          <span>What your hours earn a month at {fmtMoney(rate)}/hr</span>
        </div>
        <div className="stat">
          <b>{fmtMoney(r.needed)}</b>
          <span>Revenue the business needs each month</span>
        </div>
      </section>

      <div className="trk-two trk-even">
        <section className="panel">
          <h2>You</h2>
          <dl className="trk-dl">
            <div><dt><label htmlFor="p-salary">Yearly salary goal (gross)</label></dt><dd><Num id="p-salary" kind="money" label="Yearly salary goal" value={s.salary} onSave={(n) => save({ salary: n ?? 0 })} /></dd></div>
            <div><dt><label htmlFor="p-hours">Your hours a week</label></dt><dd><Num id="p-hours" label="Your hours a week" value={s.myHours} onSave={(n) => save({ myHours: n ?? 0 })} /></dd></div>
            <div><dt><label htmlFor="p-margin">Profit on top of costs</label></dt><dd><Num id="p-margin" kind="pct" label="Profit on top of costs" value={s.margin ?? 0.2} onSave={(n) => save({ margin: n ?? 0 })} /></dd></div>
            <div><dt>Salary goal each month</dt><dd>{fmtMoney(goalMonth)}</dd></div>
            <div><dt>Your hours at {fmtMoney(rate)}/hr</dt><dd>{fmtMoney(earnMonth)} / mo</dd></div>
            <div className="strong"><dt>{earnMonth >= goalMonth ? "Above your salary goal" : "Short of your salary goal"}</dt><dd>{fmtMoney(Math.abs(earnMonth - goalMonth))} / mo</dd></div>
          </dl>
          <p className="note">
            {goalMonth > 0 && rate > 0 ? `To hit your salary goal at ${fmtMoney(rate)}/hr, you need ${fmtNum(goalMonth / rate / WEEKS, 1)} billable hours a week.` : "Add your salary goal and hours."}
            {" "}Months count as {WEEKS} weeks.
          </p>
        </section>

        <section className="panel">
          <h2>Team &amp; Expenses</h2>
          <p className="note">Pay is {from(team.month)}. Add each person&apos;s billable hours a week so the full-cost rate and capacity count them.</p>
          {r.people.length ? (
            <div className="tablewrap">
              <table className="prc-table">
                <thead><tr><th scope="col">Person</th><th scope="col">Pay / month</th><th scope="col">Hours / week</th></tr></thead>
                <tbody>
                  {r.people.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">{p.label}</th>
                      <td className="kn">{fmtMoney(p.amount)}</td>
                      <td><Num label={`${p.label}'s hours a week`} value={s.teamHours?.[p.label]} placeholder="0"
                        onSave={(n) => save({ teamHours: { ...(s.teamHours ?? {}), [p.label]: n ?? 0 } })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="note">No team pay yet. <Link href="/team/ceo/tracker">Add it in your monthly close-out</Link>.</p>}
          <dl className="trk-dl">
            <div><dt>Team pay</dt><dd>{fmtMoney(r.teamPay)}</dd></div>
            <div><dt>Expenses ({expenses.month ? monthName(expenses.month, "short") : "none yet"})</dt><dd>{fmtMoney(r.opex)}</dd></div>
            <div className="strong"><dt>Costs each month, with your salary</dt><dd>{fmtMoney(r.costs)}</dd></div>
          </dl>
        </section>
      </div>

      <section className="panel cap">
        <div className="sec-head">
          <h2>Team Capacity</h2>
          <span className="cap-setting">
            <label htmlFor="p-per-account" className="note">Hours a week per account</label>
            <Num id="p-per-account" label="Hours a week per account" value={perAccount} onSave={(n) => save({ hoursPerAccount: n ?? defaultPerAccount })} />
          </span>
        </div>
        <div className="cap-body">
          <figure className="cap-donut" aria-label={`${fmtPct(teamShare)} of the team's hours are booked`}>
            <svg viewBox="0 0 140 140" width="150" height="150" role="img" aria-hidden="true">
              <circle cx="70" cy="70" r={R} fill="none" stroke="var(--cap-open)" strokeWidth="16" />
              <circle cx="70" cy="70" r={R} fill="none" stroke={teamShare > 1 ? "var(--crit)" : teamShare > 0.85 ? "var(--warn)" : "var(--primary)"} strokeWidth="16"
                strokeDasharray={`${used * C} ${C}`} transform="rotate(-90 70 70)" strokeLinecap="round" />
            </svg>
            <figcaption><b>{totalHours ? fmtPct(teamShare) : "—"}</b><span>booked</span></figcaption>
          </figure>
          <div className="cap-summary">
            <p><b>{fmtNum(totalBooked, 0)}</b> of <b>{fmtNum(totalHours, 0)}</b> team hours a week are booked across {people.reduce((n, p) => n + p.accounts, 0)} accounts.</p>
            <p className={teamShare > 1 ? "error" : "note"}>
              {!totalHours ? "Add hours a week for you and your team to see capacity."
                : teamShare > 1 ? `Over capacity by ${fmtNum(totalBooked - totalHours, 0)} hours a week. Add hours or help before taking on another account.`
                : `${fmtNum(open, 0)} hours open: room for about ${roomFor} more account${roomFor === 1 ? "" : "s"}.`}
            </p>
            {actualPerAccount !== null ? (
              <p className="cap-actual">
                Time Tracker, last 4 weeks: <b>{fmtNum(actualPerAccount, 1)} hrs a week per account</b> on client work, against your {fmtNum(perAccount, 1)}-hour estimate
                {Math.abs(actualPerAccount - perAccount) >= 0.5 && <> · <button type="button" className="linkbtn" onClick={() => save({ hoursPerAccount: Math.round(actualPerAccount * 10) / 10 })}>Use {fmtNum(actualPerAccount, 1)}</button></>}
              </p>
            ) : <p className="note">No client time tracked in the last 4 weeks yet, so this uses your estimate only.</p>}
            <ul className="cap-legend" aria-hidden="true"><li><i className="booked" />Estimated</li><li><i className="open" />Open</li><li><i className="over" />Over</li><li><i className="tracked" />Tracked</li></ul>
          </div>
        </div>
        <ul className="cap-people">
          {people.map((p) => {
            const pct = p.share === null ? 0 : Math.min(1, p.share);
            return (
              <li key={p.name}>
                <span className="cap-name"><b>{p.isYou ? "You" : p.name}</b><span className="note">{p.accounts} account{p.accounts === 1 ? "" : "s"}</span></span>
                <span className="cap-bar" role="img" aria-label={`${p.hours ? `${fmtNum(p.booked, 0)} of ${fmtNum(p.hours, 0)} hours estimated` : "No hours set"}, ${fmtNum(p.tracked, 1)} tracked`}>
                  <i className={p.share !== null && p.share > 1 ? "over" : p.share !== null && p.share > 0.85 ? "near" : ""} style={{ width: `${pct * 100}%` }} />
                  {p.hours > 0 && p.tracked > 0 && <b className="cap-tracked" style={{ left: `${Math.min(1, p.tracked / p.hours) * 100}%` }} />}
                </span>
                <span className="cap-num">
                  {p.hours ? `${fmtNum(p.booked, 0)} / ${fmtNum(p.hours, 0)} hrs` : <span className="note">Add hours</span>}
                  <small className={p.tracked && p.booked && Math.abs(p.tracked - p.booked) / p.booked > 0.25 ? "off" : ""}>
                    {p.tracked ? `Tracked ${fmtNum(p.tracked, 1)} hrs/wk` : "Nothing tracked"}
                  </small>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="note">Accounts come from who&apos;s the account manager on each active client in the portal. Hours a week are from You and Team &amp; Expenses above. The tick on each bar is what they actually tracked in the Time Tracker, averaged over the last 4 weeks; it&apos;s highlighted when it&apos;s more than 25% off the estimate.</p>
      </section>
    </div>
  );
}
