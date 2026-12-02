"use client";

import { useState } from "react";
import {
  BUDGET, DEFAULT_LEAD_ROWS, FUNNEL_ROWS, MAGNET, fmtMoney, fmtNum, fmtPct, leadKey, monthSummary,
  type Daily, type IncomeRow, type Line, type MonthData, type Rating,
} from "@/lib/ceoTracker";
import { setDaily } from "./actions";
import { Num, SaveNote, Text, newId, useSheet } from "./TrackerBits";
import { TeamPay } from "../TeamPay";
import { TouchPoints } from "../TouchPoints";
import type { TeamLine } from "@/lib/teamPay";

export function MonthView({ month, initial, initialDaily, days, income, today, members, managed, moneyIn, goals }: {
  month: string; initial: MonthData; initialDaily: Daily; days: number; income: IncomeRow[]; today: string;
  /** Teammates and how many accounts each manages, for team pay. */
  members: { user_id: string; display_name: string }[]; managed: Record<string, number>;
  /** Money in (clients, fees, invoices), rendered on the server. */
  moneyIn: React.ReactNode;
  /** Your own goals for the month, rendered on the server. */
  goals: React.ReactNode;
}) {
  const { data: d, save, state, setState, setData } = useSheet<MonthData>(month, initial);
  const [daily, setDailyState] = useState<Daily>(initialDaily);
  // The day being logged in Touch points: today in the current month, otherwise the month's last day.
  const [logDay, setLogDay] = useState(month === today.slice(0, 7) ? Number(today.slice(8)) : days);
  const [tpMode, setTpMode] = useState<"month" | "day">("month");
  // Month totals add to the logging day; taking some away comes off the most recent days first.
  const homeDay = month === today.slice(0, 7) ? Number(today.slice(8)) : days;
  const setMonthTotal = (key: string, target: number) => {
    const row = daily[key] ?? {};
    const total = Object.values(row).reduce((n, v) => n + (Number(v) || 0), 0);
    let delta = target - total;
    if (delta > 0) return void cell(homeDay, key, (row[homeDay] ?? 0) + delta);
    const order = [homeDay, ...Array.from({ length: days }, (_, i) => days - i).filter((x) => x !== homeDay)];
    for (const dd of order) {
      if (delta >= 0) break;
      const have = row[dd] ?? 0;
      if (!have) continue;
      const take = Math.min(have, -delta);
      void cell(dd, key, have - take);
      delta += take;
    }
  };
  const s = monthSummary(d, daily, income);
  const leadRows = d.leadRows ?? DEFAULT_LEAD_ROWS;
  const extra = d.extraIncome ?? [];
  const expenses = d.expenses ?? [];
  const fromPortal = income.reduce((n, r) => n + r.amount, 0);
  const future = month > today.slice(0, 7);

  const cell = async (day: number, key: string, value: number) => {
    setDailyState((prev) => ({ ...prev, [key]: { ...(prev[key] ?? {}), [day]: value } }));
    setState("saving");
    const r = await setDaily(`${month}-${String(day).padStart(2, "0")}`, key, value).catch(() => ({ error: "x" }));
    setState("error" in r && r.error ? "error" : "saved");
  };
  const n = (k: keyof MonthData) => (v: number | undefined) => save({ [k]: v ?? null } as Partial<MonthData>);

  return (
    <div className="trk">
      <div className="trk-savebar"><SaveNote state={state} /></div>

      <section className="trk-revenue" aria-label="Revenue">
        <div className="stat"><span>Goal monthly revenue</span><Num kind="money" label="Goal monthly revenue" value={d.goal} onSave={n("goal")} /></div>
        <div className="stat"><span>Starting monthly revenue</span><Num kind="money" label="Starting monthly revenue" value={d.starting} onSave={n("starting")} />
          {fromPortal > 0 && d.starting !== fromPortal && <button type="button" className="linkish" onClick={() => save({ starting: fromPortal })}>Use {fmtMoney(fromPortal)} from the CEO dashboard</button>}</div>
        <div className="stat calc"><span>New revenue needed</span><b>{fmtMoney(s.newNeeded)}</b></div>
        <div className="stat calc"><span>Projected revenue</span><b>{fmtMoney(s.projected)}</b>
          <small className="note">{s.paid < s.projected ? `${fmtMoney(s.paid)} paid so far` : "All paid"}</small></div>
        {s.paid > 0 || future
          ? <div className="stat calc"><span>Actual ending monthly revenue</span><b>{fmtMoney(s.ending)}</b><small className="note">From what&apos;s marked paid in Money in</small></div>
          : <div className="stat"><span>Actual ending monthly revenue</span><Num kind="money" label="Actual ending monthly revenue" value={d.ending} onSave={n("ending")} />
              <small className="note">Nothing marked paid this month, so you can type it in.</small></div>}
        <div className="stat calc"><span>Profit margin</span><b>{fmtPct(s.margin)}</b></div>
      </section>

      {goals}

      <TouchPoints day={`${month}-${String(logDay).padStart(2, "0")}`}
        mode={tpMode} onMode={setTpMode}
        values={Object.fromEntries([...leadRows.map(leadKey), ...FUNNEL_ROWS.map((r) => r.key)].map((k) => [k,
          tpMode === "month" ? Object.values(daily[k] ?? {}).reduce((n, v) => n + (Number(v) || 0), 0) : daily[k]?.[logDay] ?? 0]))}
        onSet={(key, value) => (tpMode === "month" ? setMonthTotal(key, value) : cell(logDay, key, value))}
        onDay={{
          prev: logDay > 1 ? () => setLogDay(logDay - 1) : null,
          next: logDay < days ? () => setLogDay(logDay + 1) : null,
          today: month === today.slice(0, 7) && logDay !== Number(today.slice(8)) ? () => setLogDay(Number(today.slice(8))) : null,
        }}
        outreach={leadRows.map((r) => ({ key: leadKey(r), label: r }))} funnel={FUNNEL_ROWS}
        onAddChannel={(v) => !leadRows.includes(v) && save({ leadRows: [...leadRows, v] })}
        onRemoveChannel={(v) => save({ leadRows: leadRows.filter((x) => x !== v) })} />

      {moneyIn}
      {/* Everything comes in through clients now; Other income only shows for months that already have some. */}
      <section className={extra.length ? "trk-two" : "trk-one"} aria-label="What you can pay yourself">
        {extra.length > 0 && <div className="panel" aria-labelledby="h-other-income">
          <div className="trk-head">
            <h2 id="h-other-income">Other income</h2>
            <p className="note">Anything that came in this month outside a client&apos;s fee above, like a one-time project or add-on.</p>
          </div>
          <ul className="trk-lines">
            {extra.map((x) => <EditLine key={x.id} line={x} what="Payment" onSave={(patch) => save({ extraIncome: extra.map((e) => (e.id === x.id ? { ...e, ...patch } : e)) })} onRemove={() => save({ extraIncome: extra.filter((e) => e.id !== x.id) })} />)}
          </ul>
          <AddRow placeholder="Add a payment" onAdd={(v) => save({ extraIncome: [...extra, { id: newId(), label: v, amount: 0 }] })} />
          <p className="trk-total"><span>Total income this month</span><b>{fmtMoney(s.incomeTotal)}</b></p>
        </div>}
        <div className="panel trk-payme">
          <p className="eyebrow">What you can pay yourself</p>
          <p className="trk-big">{fmtMoney(s.takeHome)}</p>
          <p className="note">After paying your team, your expenses, setting aside taxes and reinvesting in the business.</p>
          <dl className="trk-dl">
            <div><dt>Income</dt><dd>{fmtMoney(s.incomeTotal)}</dd></div>
            <div><dt>Team pay</dt><dd>− {fmtMoney(s.salary)}</dd></div>
            <div><dt>Expenses (OPEX)</dt><dd>− {fmtMoney(s.opex)}</dd></div>
            <div className="strong"><dt>Profit</dt><dd>{fmtMoney(s.profit)}</dd></div>
            <div><dt>Taxes to set aside (<Num kind="pct" className="mini" label="Tax rate" value={s.taxRate} onSave={(v) => save({ taxRate: v ?? 0.15 })} />)</dt><dd>− {fmtMoney(s.taxes)}</dd></div>
            <div><dt>Reinvest in the business (<Num kind="pct" className="mini" label="Reinvest rate" value={s.reinvestRate} onSave={(v) => save({ reinvestRate: v ?? 0.3 })} />)</dt><dd>− {fmtMoney(s.reinvest)}</dd></div>
            <div className="strong"><dt>You can pay yourself</dt><dd>{fmtMoney(s.takeHome)}</dd></div>
          </dl>
        </div>
      </section>

      <TeamPay key={month} month={month} initial={(d.team ?? []) as TeamLine[]} revenue={s.incomeTotal} today={today}
        members={members} managed={managed} onChange={(team) => setData((prev) => ({ ...prev, team }))} />

      <section className="trk-cards" aria-label="Scorecard">
        <Card title="Mindset">
          <Row label="Happiness (1 to 10)"><Num label="Happiness" value={d.happiness} onSave={n("happiness")} /></Row>
          <Row label="Routine consistency"><Num kind="pct" label="Routine consistency" value={d.routine} onSave={n("routine")} /></Row>
          <Row label="CEO identity rating (1 to 10)"><Num label="CEO identity rating" value={d.identity} onSave={n("identity")} /></Row>
        </Card>
        <Card title="Lead gen">
          <Row label="Total touch points" calc>{fmtNum(s.touchPoints, 0)}</Row>
          <Row label="Inbound leads"><Num label="Inbound leads" value={d.inboundLeads} onSave={n("inboundLeads")} /></Row>
          <Row label="Disco calls had from outbound" calc>{fmtNum(s.callsHad, 0)}</Row>
          <Row label="Touch points per booked call" calc>{fmtNum(s.touchPerCall)}</Row>
          <Row label="Disco calls had from inbound"><Num label="Disco calls had from inbound" value={d.inboundCalls} onSave={n("inboundCalls")} /></Row>
        </Card>
        <Card title="Sales">
          <Row label="Disco calls offered" calc>{fmtNum(s.callsOffered, 0)}</Row>
          <Row label="Disco calls had" calc>{fmtNum(s.callsHad, 0)}</Row>
          <Row label="Show rate" calc>{fmtPct(s.showRate)}</Row>
          <Row label="Proposal calls offered" calc>{fmtNum(s.proposalsOffered, 0)}</Row>
          <Row label="Proposal calls had" calc>{fmtNum(s.proposalsHad, 0)}</Row>
          <Row label="New clients" calc>{fmtNum(s.signed, 0)}</Row>
          <Row label="Close rate" calc>{fmtPct(s.closeRate)}</Row>
        </Card>
        <Card title="Delivery">
          <Row label="Number of clients"><Num label="Number of clients" value={d.clients} onSave={n("clients")} placeholder={income.filter((r) => r.clientId).length ? String(income.filter((r) => r.clientId).length) : undefined} /></Row>
          <Row label="Clients upgraded"><Num label="Clients upgraded" value={d.upgraded} onSave={n("upgraded")} /></Row>
          <Row label="Client cancellations"><Num label="Client cancellations" value={d.cancellations} onSave={n("cancellations")} /></Row>
          <Row label="Client churn" calc>{fmtPct(s.churn)}</Row>
        </Card>
        <Card title="Team">
          <Row label="Team members"><Num label="Team members" value={d.teamMembers} onSave={n("teamMembers")} placeholder={d.team?.length ? String(d.team.length) : undefined} /></Row>
          <Row label="Revenue per team member" calc>{fmtMoney(s.revenuePerMember)}</Row>
          <Row label="Total team pay" calc>{fmtMoney(s.salary)}</Row>
        </Card>
      </section>

      <section className="panel">
        <div className="trk-head"><h2>MAGNET framework</h2><p className="note">Rate each one for the month.</p></div>
        <div className="trk-magnet">
          {MAGNET.map((g) => (
            <div key={g.group}>
              <h3>{g.group}</h3>
              {g.items.map((item) => (
                <div key={item} className="trk-rate" role="radiogroup" aria-label={item}>
                  <span>{item}</span>
                  <span className="trk-rate-btns">
                    {(["green", "yellow", "red"] as Rating[]).map((r) => (
                      <button key={r} type="button" role="radio" aria-checked={d.magnet?.[item] === r} className={`dot ${r}`} title={r[0].toUpperCase() + r.slice(1)}
                        onClick={() => save({ magnet: { ...(d.magnet ?? {}), [item]: r } })}><span className="sr-only">{r}</span></button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="trk-two">
        <div className="panel">
          <h2>Goal budget</h2>
          <p className="note">How you want this month&apos;s income split.</p>
          <div className="tablewrap">
            <table>
              <thead><tr><th scope="col">Category</th><th scope="col">Goal</th><th scope="col">Of this month&apos;s income</th></tr></thead>
              <tbody>
                {s.budget.map((b) => (
                  <tr key={b.key}>
                    <th scope="row">{b.label}</th>
                    <td><Num kind="pct" className="mini" label={`${b.label} goal`} value={b.pct} onSave={(v) => save({ budget: { ...(d.budget ?? {}), [b.key]: v ?? BUDGET.find((x) => x.key === b.key)!.pct } })} /></td>
                    <td className="kn">{fmtMoney(b.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="panel trk-reflect">
          <h2>Personal reflections</h2>
          <Text area label="Personal reflections" value={d.reflection} onSave={(v) => save({ reflection: v })} placeholder="How did this month feel? What got in the way, and what went well?" />
        </div>
      </section>

      <section aria-label="Expenses">
        <div className="panel">
          <div className="trk-head"><h2>Expenses</h2><p className="note">Software, subscriptions and anything else. They add up to your OPEX, and start with last month&apos;s list.</p></div>
          <ul className="trk-lines">
            {expenses.map((e) => <EditLine key={e.id} line={e} what="Expense" onSave={(patch) => save({ expenses: expenses.map((x) => (x.id === e.id ? { ...x, ...patch } : x)) })} onRemove={() => save({ expenses: expenses.filter((x) => x.id !== e.id) })} />)}
          </ul>
          <AddRow placeholder="Add an expense (like Dubsado)" onAdd={(v) => save({ expenses: [...expenses, { id: newId(), label: v, amount: 0 }] })} />
          <p className="trk-total"><span>Total OPEX</span><b>{fmtMoney(s.opex)}</b></p>
        </div>
      </section>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="panel trk-card"><h2>{title}</h2><dl>{children}</dl></div>;
}

function Row({ label, calc, children }: { label: string; calc?: boolean; children: React.ReactNode }) {
  return <div className={calc ? "calc" : ""}><dt>{label}</dt><dd>{children}</dd></div>;
}

function EditLine({ line, what, onSave, onRemove }: { line: Line; what: string; onSave: (patch: Partial<Line>) => void; onRemove: () => void }) {
  return (
    <li className="edit">
      <Text label={what} value={line.label} onSave={(label) => onSave({ label })} />
      <Num kind="money" label={`${line.label || what} amount`} value={line.amount} onSave={(v) => onSave({ amount: v ?? 0 })} />
      <button type="button" className="trk-x" aria-label={`Remove ${line.label || what}`} onClick={onRemove}>×</button>
    </li>
  );
}

function AddRow({ placeholder, onAdd, button = "Add" }: { placeholder: string; onAdd: (v: string) => void; button?: string }) {
  const [text, setText] = useState("");
  const add = () => { const v = text.trim(); if (v) { onAdd(v.slice(0, 80)); setText(""); } };
  return (
    <span className="trk-add">
      <input className="input" aria-label={placeholder} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
      <button type="button" className="btn sm line" onClick={add} disabled={!text.trim()}>{button}</button>
    </span>
  );
}
