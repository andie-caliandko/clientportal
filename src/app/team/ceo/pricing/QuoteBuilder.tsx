"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/app/Modal";
import { GROUPS, groupOf, quoteTotals, type GroupId, type Offer, type Quote, type QuotePick } from "@/lib/pricing";
import { saveOffers, saveQuote } from "./actions";

const newId = () => Math.random().toString(36).slice(2, 10);
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });
/** Menu names without the bookkeeping: "Ads management (add on)" → "Ads management". */
export const displayName = (name: string) => {
  const n = name.replace(/\s*\((add on|add-on|one time)\)\s*$/i, "").replace(/^Email:\s*/i, "").trim();
  return n.charAt(0).toUpperCase() + n.slice(1);
};
const priceLabel = (o: { price: number | null; kind: string }) =>
  o.price === null ? "Set a price" : `${money(o.price)}${o.kind === "one_time" ? " one time" : " / mo"}`;

type Client = { id: string; name: string };

/** Build a package by clicking: a package, then posting, shoots, email and add-ons. Totals update as you go. */
export function QuoteBuilder({ catalog, clients, initial }: { catalog: Offer[]; clients: Client[]; initial?: Quote }) {
  const router = useRouter();
  const [menu, setMenu] = useState(catalog);
  const [q, setQ] = useState<Quote>(initial ?? { id: newId(), name: "", created: new Date().toISOString().slice(0, 10), options: [], picks: [] });
  const [saved, setSaved] = useState(!!initial);
  const [status, setStatus] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const picks = q.picks ?? [];
  const t = quoteTotals(picks);
  const forPortal = q.clientId ? clients.find((c) => c.id === q.clientId) : null;

  const update = (patch: Partial<Quote>) => { setQ((x) => ({ ...x, ...patch })); setStatus(null); };
  const setPicks = (next: QuotePick[]) => update({ picks: next });
  const isPicked = (o: Offer) => picks.some((p) => p.offerId === o.id);
  const toggle = (o: Offer) => {
    const group = groupOf(o);
    const one = GROUPS.find((g) => g.id === group)?.pick === "one";
    if (isPicked(o)) return setPicks(picks.filter((p) => p.offerId !== o.id));
    const pick: QuotePick = { id: newId(), offerId: o.id, label: displayName(o.name), group, kind: o.kind, price: o.price, includes: o.items.map((i) => i.label).filter(Boolean) };
    setPicks([...(one ? picks.filter((p) => p.group !== group) : picks), pick]);
  };
  const byGroup = useMemo(() => GROUPS.map((g) => ({ ...g, items: menu.filter((o) => groupOf(o) === g.id) })), [menu]);

  const save = (then?: (id: string) => void) => start(async () => {
    const name = q.name.trim() || q.business?.trim() || forPortal?.name || q.contact?.trim() || "New quote";
    const body = { ...q, name, business: q.business || forPortal?.name || undefined };
    const r = await saveQuote(body);
    if (r.error) return setStatus(r.error);
    setQ(body);
    setStatus("Saved");
    if (!saved) { setSaved(true); router.replace(`/team/ceo/pricing?quote=${q.id}`, { scroll: false }); }
    then?.(q.id);
  });

  return (
    <div className="qb">
      <div className="qb-menu">
        <div className="qb-menu-head">
          <p className="note">Click to add. Packages, posting, shoots and email are pick-one; add-ons stack.</p>
          <button type="button" className="btn sm line" onClick={() => setEditing(true)}>Edit Menu &amp; Prices</button>
        </div>
        {byGroup.map((g) => (
          <section key={g.id} className="qb-group" aria-labelledby={`qb-${g.id}`}>
            <h2 id={`qb-${g.id}`}>{g.label}<span className="note">{g.pick === "one" ? "Pick one" : "Add any"}</span></h2>
            {g.items.length ? (
              <div className="qb-cards">
                {g.items.map((o) => {
                  const on = isPicked(o);
                  return (
                    <div key={o.id} className={`qb-card ${on ? "on" : ""}`}>
                      <button type="button" className="qb-card-main" aria-pressed={on} onClick={() => toggle(o)}>
                        <span className="qb-tick" aria-hidden="true">{on ? "✓" : ""}</span>
                        <span className="qb-card-text">
                          <b>{displayName(o.name)}</b>
                          <span className={o.price === null ? "qb-price unset" : "qb-price"}>{priceLabel(o)}</span>
                        </span>
                      </button>
                      {o.items.length > 0 && (
                        <button type="button" className="qb-more" aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? null : o.id)}>
                          {open === o.id ? "Hide" : "What's included"}
                        </button>
                      )}
                      {open === o.id && <ul className="qb-includes">{o.items.map((i) => <li key={i.id}>{i.label}</li>)}</ul>}
                    </div>
                  );
                })}
              </div>
            ) : <p className="note qb-empty">Nothing here yet. Add options under Edit Menu &amp; Prices.</p>}
          </section>
        ))}
      </div>

      <aside className="qb-summary" aria-label="Quote">
        <div className="panel qb-sheet">
          <div className="field"><label htmlFor="qb-for">For</label>
            <select className="sel" id="qb-for" value={q.clientId ?? ""} onChange={(e) => update({ clientId: e.target.value || undefined })}>
              <option value="">Someone not in the portal yet</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
          {!q.clientId && (
            <div className="qb-two">
              <div className="field"><label htmlFor="qb-biz">Business</label><input className="input" id="qb-biz" value={q.business ?? ""} onChange={(e) => update({ business: e.target.value })} placeholder="Pasta Market" /></div>
              <div className="field"><label htmlFor="qb-contact">Contact</label><input className="input" id="qb-contact" value={q.contact ?? ""} onChange={(e) => update({ contact: e.target.value })} placeholder="Their name" /></div>
            </div>
          )}
          <div className="qb-two">
            <div className="field"><label htmlFor="qb-name">Quote name</label><input className="input" id="qb-name" value={q.name} onChange={(e) => update({ name: e.target.value })} placeholder={q.business || forPortal?.name || "Name it to find it later"} /></div>
            <div className="field"><label htmlFor="qb-term">Agreement</label>
              <select className="sel" id="qb-term" value={q.months ?? 0} onChange={(e) => update({ months: Number(e.target.value) || undefined })}>
                <option value={0}>Month to month</option>
                {[3, 6, 12].map((m) => <option key={m} value={m}>{m} months</option>)}
              </select></div>
          </div>

          <div className="qb-lines">
            {picks.length ? (["monthly", "one_time"] as const).map((k) => {
              const rows = picks.filter((p) => p.kind === k);
              if (!rows.length) return null;
              return (
                <div key={k}>
                  <h3>{k === "monthly" ? "Monthly" : "One Time"}</h3>
                  <ul>
                    {rows.map((p) => (
                      <li key={p.id}>
                        <span className="qb-line-name">{p.label}</span>
                        <span className="qb-line-price">
                          <i aria-hidden="true">$</i>
                          <input inputMode="decimal" aria-label={`${p.label} price`} value={p.price ?? ""} placeholder="Price"
                            onChange={(e) => { const v = e.target.value.replace(/[^0-9.]/g, ""); setPicks(picks.map((x) => (x.id === p.id ? { ...x, price: v === "" ? null : Number(v) } : x))); }} />
                        </span>
                        <button type="button" className="qb-x" aria-label={`Remove ${p.label}`} onClick={() => setPicks(picks.filter((x) => x.id !== p.id))}>×</button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            }) : <p className="note">Nothing added yet. Click a package or add-on on the left.</p>}
            <AddCustom onAdd={(pick) => setPicks([...picks, pick])} />
          </div>

          <div className="qb-totals">
            <div><span>Monthly</span><b>{money(t.monthly)}<small> / mo</small></b></div>
            {t.oneTime > 0 && <div><span>One time</span><b>{money(t.oneTime)}</b></div>}
            {q.months ? <p className="note">{money(t.monthly * q.months + t.oneTime)} over {q.months} months</p> : null}
            {t.unpriced > 0 && <p className="note qb-warn">{t.unpriced === 1 ? "1 item still needs a price." : `${t.unpriced} items still need a price.`}</p>}
          </div>

          <div className="field"><label htmlFor="qb-notes">Note for the client (optional)</label>
            <textarea className="input" id="qb-notes" rows={2} value={q.notes ?? ""} onChange={(e) => update({ notes: e.target.value })} placeholder="Anything they should know, like ad spend being separate" /></div>

          <div className="qb-actions">
            <button type="button" className="btn" disabled={pending} onClick={() => save()}>{pending ? "Saving…" : "Save Quote"}</button>
            <button type="button" className="btn line" disabled={pending || !picks.length} onClick={() => save((id) => { window.location.href = `/team/ceo/pricing/quote.pdf?id=${id}`; })}>Export PDF</button>
            {status && <span className={status === "Saved" ? "note qb-saved" : "error"}>{status}</span>}
          </div>
          {saved && <button type="button" className="linkbtn note" onClick={() => router.push("/team/ceo/pricing")}>Start a new quote</button>}
        </div>
      </aside>

      {editing && <MenuEditor initial={menu} onClose={() => setEditing(false)} onSaved={(next) => { setMenu(next); setEditing(false); router.refresh(); }} />}
    </div>
  );
}

/** A one-off line, like a custom project, for this quote only. */
function AddCustom({ onAdd }: { onAdd: (p: QuotePick) => void }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [price, setPrice] = useState("");
  const [kind, setKind] = useState<"monthly" | "one_time">("monthly");
  if (!open) return <button type="button" className="linkbtn note qb-add" onClick={() => setOpen(true)}>+ Custom item</button>;
  return (
    <form className="qb-custom" onSubmit={(e) => {
      e.preventDefault();
      if (!label.trim()) return;
      onAdd({ id: newId(), label: label.trim(), group: "custom", kind, price: price === "" ? null : Number(price.replace(/[^0-9.]/g, "")) });
      setLabel(""); setPrice(""); setOpen(false);
    }}>
      <label className="sr-only" htmlFor="qb-c-label">Custom item</label>
      <input className="input" id="qb-c-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Custom item" autoFocus />
      <label className="sr-only" htmlFor="qb-c-price">Price</label>
      <input className="input" id="qb-c-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$" />
      <label className="sr-only" htmlFor="qb-c-kind">How often</label>
      <select className="sel" id="qb-c-kind" value={kind} onChange={(e) => setKind(e.target.value as "monthly" | "one_time")}>
        <option value="monthly">Monthly</option><option value="one_time">One time</option>
      </select>
      <button className="btn sm">Add</button>
    </form>
  );
}

/** The menu: every option's name, price, how often and section. What's included and hours stay as they are. */
function MenuEditor({ initial, onClose, onSaved }: { initial: Offer[]; onClose: () => void; onSaved: (o: Offer[]) => void }) {
  const [list, setList] = useState<Offer[]>(initial.map((o) => ({ ...o, group: groupOf(o) })));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const edit = (id: string, patch: Partial<Offer>) => setList(list.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  return (
    <Modal title="Menu & Prices" onClose={onClose} wide>
      <div className="qb-editor">
        {GROUPS.map((g) => (
          <section key={g.id}>
            <h3>{g.label}</h3>
            {list.filter((o) => o.group === g.id).map((o) => (
              <div key={o.id} className="qb-edit-row">
                <label className="sr-only" htmlFor={`me-n-${o.id}`}>Name</label>
                <input className="input" id={`me-n-${o.id}`} value={o.name} onChange={(e) => edit(o.id, { name: e.target.value })} />
                <span className="qb-line-price"><i aria-hidden="true">$</i>
                  <input inputMode="decimal" aria-label={`${o.name} price`} value={o.price ?? ""} placeholder="Price"
                    onChange={(e) => { const v = e.target.value.replace(/[^0-9.]/g, ""); edit(o.id, { price: v === "" ? null : Number(v) }); }} /></span>
                <select className="sel" aria-label={`${o.name} billed`} value={o.kind} onChange={(e) => edit(o.id, { kind: e.target.value as Offer["kind"] })}>
                  <option value="monthly">Monthly</option><option value="one_time">One time</option>
                </select>
                <select className="sel" aria-label={`${o.name} section`} value={o.group} onChange={(e) => edit(o.id, { group: e.target.value as GroupId })}>
                  {GROUPS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
                <button type="button" className="qb-x" aria-label={`Remove ${o.name}`} onClick={() => confirm(`Remove ${o.name} from the menu?`) && setList(list.filter((x) => x.id !== o.id))}>×</button>
              </div>
            ))}
            <button type="button" className="linkbtn note" onClick={() => setList([...list, { id: newId(), name: "New option", kind: g.id === "projects" ? "one_time" : "monthly", price: null, items: [], group: g.id }])}>+ Add to {g.label}</button>
          </section>
        ))}
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="button" className="btn sm" disabled={pending} onClick={() => start(async () => {
            const r = await saveOffers(list);
            if (r.error) return setError(r.error);
            onSaved(list);
          })}>{pending ? "Saving…" : "Save Menu"}</button>
          <button type="button" className="btn sm line" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
