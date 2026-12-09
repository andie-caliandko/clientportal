import Link from "next/link";
import { redirect } from "next/navigation";
import { canSeeCeo, isOwner } from "@/lib/ceo";
import { requireTeam } from "@/lib/session";
import { CeoTabs } from "./CeoTabs";
import { ShareCeo } from "./CeoForms";
import { fmtMoney, fmtNum, fmtPct, yearSummary } from "@/lib/ceoTracker";
import { loadMonths } from "@/lib/ceoTracker.server";
import { loadMoney, money, shiftMonth } from "./money.server";
import { YearView } from "./tracker/YearView";
import { ExportDashboard } from "./ExportDashboard";
import { MonthSwitch } from "@/app/MonthSwitch";

/** The owner's numbers at a glance: money, the year so far, contracts and collections. Editing happens in the monthly close-out. */
export default async function CeoDashboard({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { agency, member, userId } = await requireTeam();
  if (!canSeeCeo(agency, userId, member.role)) redirect("/team");
  const sp = await searchParams;
  const tz = agency.timezone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const owner = isOwner(agency, userId);
  const thisMonth = today.slice(0, 7);
  // The owner's own numbers from the monthly close-out (owner-only), for the year so far.
  const [m, ytd] = await Promise.all([
    loadMoney(agency, month, today),
    owner ? loadMonths(agency.id, `${today.slice(0, 4)}-01`, thisMonth) : Promise.resolve(null),
  ]);
  const { clients, members, imported, rows, mrr, collected, yearTotal, year, owed, paidCount, late, monthLabel, trend, peak, contractInfo, nice, contractRows } = m;
  const billingStart = (c: { id: string; start_date: string | null }) =>
    (contractRows ?? []).filter((k) => k.client_id === c.id).map((k) => k.start_date as string).sort()[0] ?? c.start_date ?? null;

  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="top">
        <div>
          <p className="eyebrow">{isOwner(agency, userId) ? "Only you" : "Shared with you"} · {monthLabel(month)}</p>
          <h1 style={{ marginTop: 6 }}>CEO dashboard</h1>
          {owner && <p className="note" style={{ marginTop: 6 }}>Numbers only. Change fees, payments and team pay in your <Link href={`/team/ceo/tracker?month=${month}`}>monthly close-out</Link>.</p>}
        </div>
        <div className="row no-print" style={{ alignItems: "center" }}>
          {owner && <ExportDashboard title={`CEO dashboard ${monthLabel(month)}`} year={month.slice(0, 4)} />}
          <MonthSwitch month={month} current={today.slice(0, 7)} href={(m) => (m ? `/team/ceo?month=${m}` : "/team/ceo")} />
        </div>
      </div>

      <div className="stats ceo-stats">
        <div className="stat"><b>{money(yearTotal)}</b><span title={(imported ?? []).some((r) => r.paid_on.startsWith(year)) ? "Includes revenue imported from your spreadsheet" : undefined}>Brought in, {year}</span></div>
        <div className="stat"><b>{money(mrr)}</b><span>Recurring · {rows.filter((r) => r.fee > 0).length} clients</span></div>
        <div className="stat"><b>{money(collected)}</b><span>Collected in {monthLabel(month).split(" ")[0]}</span></div>
        <div className={`stat ${owed ? "warn" : ""}`}><b>{money(owed)}</b><span>Still outstanding</span></div>
        <div className={`stat ${late.length ? "crit" : ""}`}><b>{paidCount} of {rows.length}</b><span>Paid this month{late.length ? ` · ${late.length} late` : ""}</span></div>
      </div>

      {owner && ytd && (
        <CeoTabs label="Your year" tabs={[
          { id: "ytd", label: "Your year so far", content: (
            <>
            {owner && ytd && (() => {
              const y = yearSummary(ytd);
              const monthsSoFar = Number(thisMonth.slice(5));
              const paying = rows.filter((r) => r.fee > 0);
              const newThisYear = (clients ?? []).filter((c) => (billingStart(c) ?? "").startsWith(year)).length;
              const line = (label: string, value: string, note?: string) => (
                <div><dt>{label}{note && <span className="note"> · {note}</span>}</dt><dd>{value}</dd></div>
              );
              return (
                <section aria-labelledby="h-ytd">
                  <div className="sec-head"><h2 id="h-ytd" className="sr-only">Your year so far</h2><span className="note">January to {monthLabel(thisMonth).split(" ")[0]} {year} · from this dashboard and your monthly close-out</span></div>
                  <div className="ytd-grid">
                    <div><h3>Overall</h3><dl className="ytd">
                      {line("Brought in", money(yearTotal))}
                      {line("Average a month", money(yearTotal / monthsSoFar))}
                      {line("Average retainer", paying.length ? money(paying.reduce((n, r) => n + r.fee, 0) / paying.length) : "—")}
                      {line("Profit margin", fmtPct(y.margin))}
                      {line("Team pay", fmtMoney(y.salary))}
                    </dl></div>
                    <div><h3>Delivery</h3><dl className="ytd">
                      {line("Current clients", String(rows.length))}
                      {line("New clients this year", String(newThisYear))}
                      {line("Clients upgraded", fmtNum(y.upgraded, 0))}
                      {line("Client cancellations", fmtNum(y.cancellations, 0))}
                      {line("Client churn", fmtPct(y.churn), "cancellations ÷ clients")}
                    </dl></div>
                    <div><h3>Sales</h3><dl className="ytd">
                      {line("Discovery calls offered", fmtNum(y.callsOffered, 0))}
                      {line("Discovery calls had", fmtNum(y.callsHad, 0))}
                      {line("Show rate", fmtPct(y.showRate))}
                      {line("New clients signed", fmtNum(y.signed, 0))}
                      {line("Close rate", fmtPct(y.closeRate))}
                    </dl></div>
                    <div><h3>Lead gen</h3><dl className="ytd">
                      {line("Total touch points", fmtNum(y.touchPoints, 0))}
                      {line("Touch points per call", fmtNum(y.touchPerCall))}
                      {line("Inbound leads", fmtNum(y.inboundLeads, 0))}
                      {line("Calls from inbound", fmtNum(y.inboundCalls, 0))}
                    </dl></div>
                  </div>
                </section>
              );
            })()}

            {(() => {
              // Every client billed this year (from the same revenue as your close-out), with their total.
              const served = new Map<string, { name: string; total: number; months: Set<string> }>();
              for (const mo of ytd) for (const r of mo.s.income) {
                if (r.status === "added" || !r.amount) continue;
                const key = r.clientId ?? r.label;
                const row = served.get(key) ?? { name: r.label, total: 0, months: new Set<string>() };
                row.total += r.amount; row.months.add(mo.month); row.name = r.label || row.name;
                served.set(key, row);
              }
              const list = [...served.values()].sort((a, b) => b.total - a.total);
              const sum = list.reduce((n, c) => n + c.total, 0);
              const monthsSoFar = Number(thisMonth.slice(5));
              return (
                <section className="served" aria-labelledby="h-served">
                  <div className="sec-head">
                    <h3 id="h-served">Clients Served</h3>
                    <span className="note">January to {monthLabel(thisMonth).split(" ")[0]} {year}</span>
                  </div>
                  <div className="served-stats">
                    <div><b>{list.length}</b><span>client{list.length === 1 ? "" : "s"} served this year</span></div>
                    <div><b>{money(sum)}</b><span>billed to them in {year}</span></div>
                    <div><b>{list.length ? money(sum / list.length) : "—"}</b><span>average per client</span></div>
                  </div>
                  {list.length ? (
                    <div className="tablewrap">
                      <table className="served-table">
                        <thead><tr><th scope="col">Client</th><th scope="col">Months billed</th><th scope="col">Total {year}</th></tr></thead>
                        <tbody>
                          {list.map((c) => (
                            <tr key={c.name}><th scope="row">{c.name}</th><td className="kn">{c.months.size} of {monthsSoFar}</td><td className="kn">{money(c.total)}</td></tr>
                          ))}
                        </tbody>
                        <tfoot><tr><th scope="row">Total</th><td className="kn">{list.length} client{list.length === 1 ? "" : "s"}</td><td className="kn">{money(sum)}</td></tr></tfoot>
                      </table>
                    </div>
                  ) : <p className="note">No client revenue recorded yet this year.</p>}
                  <p className="note">What each client paid, from your CEO dashboard and imported revenue. This month also counts retainers still expected.</p>
                </section>
              );
            })()}

            </>
          ) },
          { id: "months", label: "Month by month", content: <YearView year={today.slice(0, 4)} months={ytd} today={today} /> },
        ]} />
      )}

      {/* Not part of the PDF export: contracts, collections and sharing. */}
      <div className="no-print ceo-rest">
      {(contractRows ?? []).length > 0 && (() => {
        // A window from 3 months back to 12 months ahead, one column per month.
        const first = shiftMonth(today.slice(0, 7), -3);
        const months = Array.from({ length: 15 }, (_, k) => shiftMonth(first, k));
        const from = Date.parse(`${first}-01T00:00:00Z`);
        const to = Date.parse(`${shiftMonth(first, 15)}-01T00:00:00Z`);
        const pos = (d: string) => Math.max(0, Math.min(100, ((Date.parse(`${d}T00:00:00Z`) - from) / (to - from)) * 100));
        const withContracts = (clients ?? []).map((cl) => ({ cl, k: contractInfo(cl.id) })).filter((x) => x.k);
        return (
          <div className="panel">
            <h2>Contract timeline</h2>
            <p className="note">Each bar is a client&apos;s current term. The marker is when to start the renewal talk (month 5 of 6) or, for one-time projects, the follow-up.</p>
            <div className="tablewrap">
              <div className="ct-timeline">
                <div className="ct-head">
                  <span />
                  <div className="ct-months">{months.map((m) => <span key={m}>{new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })}{m.endsWith("-01") ? ` ’${m.slice(2, 4)}` : ""}</span>)}</div>
                </div>
                {withContracts.map(({ cl, k }) => (
                  <div className="ct-row" key={cl.id}>
                    <span className="ct-name">{cl.name}</span>
                    <div className="ct-track">
                      <span className="ct-today" style={{ left: `${pos(today)}%` }} aria-hidden="true" />
                      {/* Ongoing contracts run off the right edge: no end. */}
                      <span className={`ct-bar ${k!.label.cls} ${k!.ongoing ? "ongoing" : ""}`} style={{ left: `${pos(k!.c.start_date)}%`, width: `${Math.max(1, (k!.st.end ? pos(k!.st.end) : 100) - pos(k!.c.start_date))}%` }}
                        title={`${cl.name}: ${nice(k!.c.start_date)} – ${k!.st.end ? nice(k!.st.end) : "ongoing"} · ${k!.label.t}`}>
                        <span className="ct-bar-label">{k!.ongoing ? "Ongoing" : k!.project ? "Project" : `${k!.c.months} mo`}</span>
                      </span>
                      {k!.c.status === "active" && k!.st.flag && <span className="ct-flag" style={{ left: `${pos(k!.st.flag)}%` }} title={`${k!.project ? "Follow up" : "Renewal talk"} from ${nice(k!.st.flag)}`} aria-label={`${k!.project ? "Follow up" : "Renewal talk"} from ${nice(k!.st.flag)}`} />}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <ul className="ct-key" aria-label="Key">
              <li><i className="ct-bar ok" /> On track</li><li><i className="ct-bar warn" /> Renewal talk due</li><li><i className="ct-bar crit" /> Ending soon</li><li><i className="ct-flag-key" /> Renewal marker</li><li><i className="ct-today-key" /> Today</li>
            </ul>
          </div>
        );
      })()}

      <div className="cgrid pairs">
        <div className="panel">
          <h2>Collected, last 6 months</h2>
          <div className="ceo-bars" role="img" aria-label={trend.map((t) => `${monthLabel(t.m)}: ${money(t.total)}`).join(", ")}>
            {trend.map((t) => (
              <div key={t.m} className={`ceo-bar ${t.m === month ? "now" : ""}`} title={`${monthLabel(t.m)}: ${money(t.total)}`}>
                <span className="ceo-bar-val">{t.total ? money(t.total) : ""}</span>
                <i style={{ "--h": t.total / peak } as React.CSSProperties} />
                <span className="ceo-bar-label">{new Date(`${t.m}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })}</span>
              </div>
            ))}
          </div>
          <p className="note">This month&apos;s recurring revenue is {money(mrr)}, so a full month collected reaches that.</p>
        </div>
        {owner && (
          <div className="panel">
            <h2>Share this dashboard</h2>
            <ShareCeo admins={(members ?? []).filter((x) => x.role === "admin" && x.user_id !== userId)} shared={agency.ceo_shared_with ?? []} />
          </div>
        )}
      </div>
      </div>
    </section>
  );
}
