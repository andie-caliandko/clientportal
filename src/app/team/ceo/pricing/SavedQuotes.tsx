"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { optionSummary, quoteTotals, type Quote, type Rates } from "@/lib/pricing";
import { deleteQuote, setQuoteArchived } from "./actions";

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Saved quotes as slim rows: who it's for, the totals, when, and quick export or delete. */
export function SavedQuotes({ quotes, clients, r }: { quotes: (Quote & { updated: string })[]; clients: { id: string; name: string }[]; r: Rates }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const totals = (q: Quote) => {
    if (q.picks) return quoteTotals(q.picks);
    // Older quotes with options: show the first option.
    const s = q.options[0] ? optionSummary(q.options[0], r) : null;
    return { monthly: s?.monthly.hours ? s.monthly.price : 0, oneTime: s?.once.hours ? s.once.price : 0, unpriced: 0 };
  };
  if (!quotes.length) return <p className="note">No saved quotes yet. Build one on Build A Quote and save it.</p>;
  const active = quotes.filter((q) => !q.archived);
  const archived = quotes.filter((q) => q.archived);
  const rowsFor = (list: typeof quotes, isArchived: boolean) => (
    <ul className="sq-list">
      {list.map((q) => {
        const t = totals(q);
        const who = q.clientId ? clients.find((c) => c.id === q.clientId)?.name : q.business || q.contact;
        return (
          <li key={q.id}>
            <Link href={`/team/ceo/pricing?view=quotes&quote=${q.id}`} className="sq-main">
              <b>{q.name}</b>
              <span className="note">{who ? (q.clientId ? `${who} · in the portal` : who) : "Not assigned"}{q.picks ? "" : " · older quote"}</span>
            </Link>
            <span className="sq-money">{t.monthly ? `${money(t.monthly)} / mo` : ""}{t.monthly && t.oneTime ? " + " : ""}{t.oneTime ? `${money(t.oneTime)} one time` : ""}{!t.monthly && !t.oneTime ? "—" : ""}</span>
            <span className="note sq-date">{new Date(q.updated).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
            <a className="btn sm line" href={`/team/ceo/pricing/quote.pdf?id=${q.id}`}>PDF</a>
            <span className="sq-actions">
              <button type="button" className="linkbtn note" disabled={pending}
                onClick={() => start(async () => { await setQuoteArchived(q.id, !isArchived); router.refresh(); })}>{isArchived ? "Restore" : "Archive"}</button>
              {isArchived && <button type="button" className="qb-x" aria-label={`Delete ${q.name} for good`} disabled={pending}
                onClick={() => confirm(`Delete the quote "${q.name}" for good? This can't be undone.`) && start(async () => { await deleteQuote(q.id); router.refresh(); })}>×</button>}
            </span>
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="sq">
      {active.length ? rowsFor(active, false) : <p className="note">No saved quotes. Archived ones are below.</p>}
      {archived.length > 0 && (
        <details className="history-fold sq-archived">
          <summary><span className="note">Archived ({archived.length})</span></summary>
          {rowsFor(archived, true)}
        </details>
      )}
    </div>
  );
}
