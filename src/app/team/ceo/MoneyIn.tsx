import { AddClientButton } from "../TeamForms";
import { CeoTabs } from "./CeoTabs";
import { DismissSignup, EditBilling, PaidToggle } from "./CeoForms";
import { RenewContract, SetContract } from "./ContractForms";
import { dueDate } from "@/lib/ceo";
import Link from "next/link";
import { ImportRevenue, RemoveBatch } from "./RevenueImport";
import { money, ordinal, STATE, type Money } from "./money.server";
import type { Agency } from "@/lib/types";

/** Money in for the month: new clients to set up, and every client's fee, contract and invoice. */
export function MoneyIn({ agency, userId, month, today, m, children }: {
  agency: Agency; userId: string; month: string; today: string; m: Money;
  /** Anything else that came in this month, shown at the bottom of the panel. */
  children?: React.ReactNode;
}) {
  const { tz, members, signups, rows, startingLater, monthLabel, name, contractInfo, nice, historyFor } = m;
  return (
    <>
      {(signups ?? []).length > 0 && (
        <div className="panel new-signups">
          <div>
            <p className="eyebrow">From Dubsado</p>
            <h2 style={{ marginTop: 4 }}>New clients to set up</h2>
            <p className="note">They signed or paid in Dubsado but don&apos;t have a portal yet. Setting one up links their contract and payment.</p>
          </div>
          <div className="tablewrap">
            <table className="ceo-table">
              <thead><tr><th scope="col">New client</th><th scope="col">Contract</th><th scope="col">Invoice</th><th scope="col"><span className="sr-only">Set up</span></th></tr></thead>
              <tbody>
                {(signups ?? []).map((n) => (
                  <tr key={n.id}>
                    <td><b>{n.name || n.project || n.email}</b><br /><span className="note">{n.email}{n.project && n.name ? ` · ${n.project}` : ""}</span></td>
                    <td>{n.contract_signed_at ? <span className="pill ok">Signed {new Date(n.contract_signed_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })}</span> : <span className="pill warn">Not yet</span>}</td>
                    <td>{n.paid_at ? <span className="pill ok">Paid{n.amount ? ` ${money(Number(n.amount))}` : ""} · {new Date(n.paid_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })}</span> : <span className="pill warn">Not paid yet</span>}</td>
                    <td className="team-edit">
                      <span className="row" style={{ gap: 14, alignItems: "center", justifyContent: "flex-end", flexWrap: "nowrap" }}>
                        <DismissSignup id={n.id} name={(n.name || n.project || n.email).split(" ")[0]} />
                        <AddClientButton autoDrive={!!agency.drive_clients_folder_id} label="Set up portal" members={members ?? []} agencyId={agency.id} meId={userId}
                          defaults={{ name: n.project ?? n.name ?? "", contactName: n.name ?? "", contactEmail: n.email }} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <CeoTabs title="Money in" tabs={[
        { id: "month", label: `Clients this ${month === today.slice(0, 7) ? "month" : monthLabel(month).split(" ")[0]}`, count: rows.length, content: (
          <>
        <div className="tablewrap">
          <table className="ceo-table">
            <thead><tr><th scope="col">Client</th><th scope="col">Account manager</th><th scope="col">Contract</th><th scope="col" className="kn">Monthly fee</th><th scope="col">Invoice due</th><th scope="col">{monthLabel(month).split(" ")[0]} invoice</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/team/clients/${r.id}`}><b>{r.name}</b></Link></td>
                  <td>{name(r.account_manager_id)}</td>
                  <td className="ceo-contract">
                    {(() => {
                      const k = contractInfo(r.id);
                      if (!k) return <SetContract clientId={r.id} clientName={r.name} contract={null} clientStart={r.start_date} />;
                      return (
                        <>
                          <span>{k.ongoing ? "Ongoing, no set end" : k.project ? "One-time project" : `${k.c.months}-month retainer`}{k.terms > 1 ? ` · ${ordinal(k.c.term_number ?? k.terms)} term` : ""}</span>
                          <span className="note">{k.st.state === "upcoming" ? `Starts ${nice(k.c.start_date)}`
                            : k.ongoing ? `Month ${k.st.month} · since ${nice(k.c.start_date)}`
                            : k.project ? `${Math.max(0, k.st.daysLeft)} days left · ends ${nice(k.st.end!)}`
                            : `Month ${k.st.month} of ${k.c.months} · ends ${nice(k.st.end!)}`}</span>
                          <span className="ceo-contract-row">
                            <span className={`pill ${k.label.cls}`}>{k.label.t}</span>
                            {k.c.status === "active" && k.nextStart && <RenewContract clientName={r.name} contract={k.c} nextStartLabel={nice(k.nextStart)} />}
                            <SetContract clientId={r.id} clientName={r.name} contract={k.c.status === "active" ? k.c : null} clientStart={r.start_date} />
                          </span>
                        </>
                      );
                    })()}
                  </td>
                  <td className="kn">
                    <EditBilling clientId={r.id} clientName={r.name} fee={r.fee || r.projectFee} day={r.day} history={historyFor(r.id, r.start_date)}
                      label={r.fee ? <><b>{money(r.fee)}</b><span className="note">Edit</span></> : r.projectFee ? <><b>{money(r.projectFee)}</b><span className="note">project fee · Edit</span></> : <span className="fee-set">Set fee</span>} />
                  </td>
                  <td>{r.due && !r.isProject
                    ? <>{nice(r.due).replace(/, \d{4}$/, "")}{r.day && Number(r.due.slice(8)) !== r.day && <><br /><span className="note">first bill, on their start date</span></>}</>
                    : r.day ? `Day ${r.day}` : <span className="note">—</span>}</td>
                  <td>
                    {r.isProject && !r.paid ? <span className="pill warn">Not paid yet</span>
                      : r.paid && r.invoice?.note?.startsWith("Covered") ? <span className="pill ok">Covered</span>
                      : <span className={`pill ${STATE[r.state].cls}`}>{STATE[r.state].label}</span>}
                    {r.paid && r.invoice?.paid_at && (
                      <span className="note"> {new Date(r.invoice.paid_at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric", ...(r.isProject || r.invoice.note?.startsWith("Covered") ? { year: "numeric" } : {}) })} · {r.isProject ? "project payment" : r.invoice.note?.startsWith("Covered") ? "paid in full, covered" : r.invoice.note?.startsWith("Paid in full") ? r.invoice.note.toLowerCase() : r.invoice.source === "dubsado" ? "Dubsado" : "marked by hand"}</span>
                    )}
                  </td>
                  <td className="team-edit">
                    <span className="row" style={{ flexWrap: "nowrap", justifyContent: "flex-end", alignItems: "center" }}>
                      <PaidToggle clientId={r.id} clientName={r.name} month={r.paidMonth} paid={r.paid} amount={(r.paid ? Number(r.invoice?.amount ?? 0) || null : null) ?? (r.fee || r.projectFee || null)} project={r.isProject}
                        monthsLeft={(() => { const k = contractInfo(r.id); return k && !k.ongoing && !k.project && k.c.months ? k.c.months - k.st.month + 1 : null; })()} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="note">No active clients.</p>}
          </>
        ) },
        { id: "later", label: "Starting later", count: startingLater.length, content: startingLater.length ? (
          <>
          <p className="note">Their retainer starts after {monthLabel(month).split(" ")[0]}, so they aren&apos;t billed or counted in this month&apos;s numbers yet.</p>
          <div className="tablewrap">
            <table className="ceo-table">
              <thead><tr><th scope="col">Client</th><th scope="col">Account manager</th><th scope="col">Starts</th><th scope="col" className="kn">Monthly fee</th><th scope="col">First invoice due</th><th scope="col"><span className="sr-only">Contract</span></th></tr></thead>
              <tbody>
                {startingLater.map((c) => {
                  const k = contractInfo(c.id);
                  const first = dueDate(c.day, c.start.slice(0, 7), c.start);
                  return (
                    <tr key={c.id}>
                      <td><Link href={`/team/clients/${c.id}`}><b>{c.name}</b></Link></td>
                      <td>{name(c.account_manager_id)}</td>
                      <td>{nice(c.start)}{k && <><br /><span className="note">{k.ongoing ? "Ongoing" : k.project ? "One-time project" : `${k.c.months}-month retainer`}</span></>}</td>
                      <td className="kn">
                        <EditBilling clientId={c.id} clientName={c.name} fee={c.fee} day={c.day} history={[]}
                          label={c.fee ? <><b>{money(c.fee)}</b><span className="note">Edit</span></> : <span className="fee-set">Set fee</span>} />
                      </td>
                      <td>{first ? nice(first) : <span className="note">Set a billing day</span>}</td>
                      <td className="team-edit"><SetContract clientId={c.id} clientName={c.name} contract={k?.c.status === "active" ? k.c : null} clientStart={c.start_date} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        ) : <p className="note">No clients starting after {monthLabel(month).split(" ")[0]}.</p> },
      ]} />
      {children}
    </>
  );
}

/** How Dubsado payments arrive, and revenue imported from before the portal. Rarely needed, so it sits at the very bottom. */
export function PastRevenue({ m }: { m: Money }) {
  const { tz, clients, portalPaid, projectClients, fees, batches } = m;
  return (
    <details className="panel history-fold">
        <summary><h2>Payments and past revenue</h2><span className="note">How payments come in from Dubsado, and revenue from before the portal</span></summary>
          <details className="history-fold">
            <summary><span className="note">How payments come in from Dubsado</span></summary>
            <p className="note">
              Payments come in through Zapier: Dubsado &ldquo;Payment Received&rdquo; → Webhooks by Zapier (POST) to <code>/api/webhooks/dubsado-payment</code>,
              with the same secret as the contract zap, sending the client&apos;s email, the amount and the payment date. Matching is by the client&apos;s Dubsado email.
              You can also mark a client paid by hand.
            </p>
          </details>
          <h3 style={{ marginTop: 8 }}>Past revenue</h3>
          <p className="note">Money from earlier this year, before the portal, imported from a spreadsheet. It counts toward the year-to-date total and the 6-month chart.</p>
          <ImportRevenue clients={(clients ?? []).map((c) => ({ id: c.id, name: c.name }))} loggedKeys={portalPaid.map((i) => `${i.client_id}|${String(i.month).slice(0, 7)}`)}
            loggedAmounts={portalPaid.map((i) => `${String(i.month).slice(0, 7)}|${Number(i.amount ?? (projectClients.has(i.client_id) ? 0 : fees.get(i.client_id)?.fee ?? 0)).toFixed(2)}`)} />
          {batches.length > 0 && (
            <ul className="list">
              {batches.map((b) => (
                <li key={b.id}>
                  <span><b>{b.name}</b><br /><span className="note">{b.lines} lines · imported {new Date(b.created).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })}</span></span>
                  <span className="r kn"><b>{money(b.total)}</b> <RemoveBatch batchId={b.id} name={b.name} /></span>
                </li>
              ))}
            </ul>
          )}
    </details>
  );
}
