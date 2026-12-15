"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/app/Modal";
import { DEFAULT_HOURLY, DEFAULT_HOURS_PER_POST, GROUPS, groupOf, menuPrice, pickTotal, postingPrice, quoteTotals, type GroupId, type Offer, type PricingSettings, type Quote, type QuotePick } from "@/lib/pricing";
import { saveOffers, savePricingSettings, saveQuote } from "./actions";

const newId = () => Math.random().toString(36).slice(2, 10);
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n % 1 ? 2 : 0 });
/** Menu names without the bookkeeping: "Ads management (add on)" → "Ads management". */
export const displayName = (name: string) => {
  const n = name.replace(/\s*\((add on|add-on|one time)\)\s*$/i, "").replace(/^Email:\s*/i, "").trim();
  return n.charAt(0).toUpperCase() + n.slice(1);
};
const priceLabel = (price: number | null, kind: string, unit?: string) =>
  price === null ? "Set a price" : `${money(price)}${unit === "hour" ? " / hour" : kind === "one_time" ? " one time" : " / mo"}`;

type Client = { id: string; name: string };

/** Build a package by clicking: a package, then posting, shoots, email and add-ons. Totals update as you go. */
export function QuoteBuilder({ catalog, clients, initial, settings, fromSaved = false }: {
  catalog: Offer[]; clients: Client[]; initial?: Quote; settings: PricingSettings;
  /** Opened from Saved Quotes: stay on that tab while editing. */
  fromSaved?: boolean;
}) {
  const router = useRouter();
  const [menu, setMenu] = useState(catalog);
  const [rates, setRates] = useState(settings);
  const [q, setQ] = useState<Quote>(initial ?? { id: newId(), name: "", created: new Date().toISOString().slice(0, 10), options: [], picks: [] });
  const [saved, setSaved] = useState(!!initial);
  const [status, setStatus] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const picks = q.picks ?? [];
  const t = quoteTotals(picks);
  const forPortal = q.clientId ? clients.find((c) => c.id === q.clientId) : null;

  /** A fresh, empty quote. An unsaved one is cleared; a saved one stays saved. */
  const startNew = () => {
    if (!saved && picks.length && !confirm("Clear this quote and start a new one? It hasn't been saved.")) return;
    if (saved) return router.push("/team/ceo/pricing");
    setQ({ id: newId(), name: "", created: new Date().toISOString().slice(0, 10), options: [], picks: [] });
    setStatus(null);
  };
  const update = (patch: Partial<Quote>) => { setQ((x) => ({ ...x, ...patch })); setStatus(null); };
  const setPicks = (next: QuotePick[]) => update({ picks: next });
  const isPicked = (o: Offer) => picks.some((p) => p.offerId === o.id);
  const offer = (id?: string) => menu.find((o) => o.id === id);
  const pkgPick = picks.find((p) => p.group === "package");
  const pkg = offer(pkgPick?.offerId);
  /** What an option costs in this quote: posting is priced next to the package; the rest from the menu. */
  const priceOf = (o: Offer, withPkg: Offer | undefined = pkg) => (groupOf(o) === "posting" ? postingPrice(o, withPkg, rates) : menuPrice(o, rates));
  const postingLabel = (o: Offer, withPkg: Offer | undefined) => {
    const diff = (o.postsPerWeek ?? 0) - (withPkg?.postsPerWeek ?? 0);
    if (!withPkg?.postsPerWeek) return { label: displayName(o.name), includes: [] as string[] };
    if (!diff) return { label: `${displayName(o.name)} (included)`, includes: [`Included in ${displayName(withPkg.name)}`] };
    return { label: displayName(o.name), includes: [`${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} post${Math.abs(diff) === 1 ? "" : "s"} a week than ${displayName(withPkg.name)} includes`] };
  };
  const makePick = (o: Offer, withPkg: Offer | undefined, autoFor?: string): QuotePick => {
    const group = groupOf(o);
    const posting = group === "posting" ? postingLabel(o, withPkg) : null;
    return {
      id: newId(), offerId: o.id, group, kind: o.kind, price: priceOf(o, withPkg),
      label: posting?.label ?? displayName(o.name),
      includes: posting?.includes ?? o.items.map((i) => i.label).filter(Boolean),
      ...(autoFor ? { autoFor } : {}),
      ...(o.unit === "hour" ? { unit: "hour" as const, qty: o.baseHours ?? 1 } : {}),
      ...(o.unit === "hour" && o.baseHours ? { baseHours: o.baseHours, extraHour: o.extraHour ?? 0 } : {}),
    };
  };
  const toggle = (o: Offer) => {
    const group = groupOf(o);
    const one = GROUPS.find((g) => g.id === group)?.pick === "one";
    let next = picks;
    const drop = (ids: string[]) => { next = next.filter((p) => !ids.includes(p.offerId ?? "") && !ids.includes(p.autoFor ?? "")); };
    if (isPicked(o)) {
      drop([o.id]);
    } else {
      // Extra hours (sold by the hour) sit beside the pick-one choices without replacing them.
      if (one && o.unit !== "hour") drop(next.filter((p) => p.group === group && p.unit !== "hour").map((p) => p.offerId ?? ""));
      next = [...next, makePick(o, group === "package" ? o : pkg)];
      // Options that come with this one, like the Collective's first month.
      for (const r of o.requires ?? []) {
        const req = offer(r);
        if (req && !next.some((p) => p.offerId === r)) next = [...next, makePick(req, pkg, o.id)];
      }
    }
    if (group === "package") {
      // A new package: pick its included posting, or re-price the posting already picked.
      const newPkg = isPicked(o) ? undefined : o;
      const posting = next.find((p) => p.group === "posting");
      const postOffer = offer(posting?.offerId);
      if (posting && postOffer) next = next.map((p) => (p === posting ? { ...makePick(postOffer, newPkg, p.autoFor), id: p.id } : p));
      else if (newPkg?.postsPerWeek) {
        const base = menu.find((m) => groupOf(m) === "posting" && m.postsPerWeek === newPkg.postsPerWeek);
        if (base) next = [...next, makePick(base, newPkg, newPkg.id)];
      }
    }
    setPicks(next);
  };
  // Options that come automatically with another (like the Collective's first month) aren't on the menu by themselves.
  const byGroup = useMemo(() => {
    const auto = new Set(menu.flatMap((o) => o.requires ?? []));
    return GROUPS.map((g) => ({ ...g, items: menu.filter((o) => groupOf(o) === g.id && !auto.has(o.id)) }));
  }, [menu]);
  /** Set the hours on an hourly option: 0 takes it off the quote. */
  const setHours = (o: Offer, hours: number) => {
    const have = picks.find((p) => p.offerId === o.id);
    // A package of hours can't go below its base: one less takes it off the quote.
    if (hours <= 0 || (o.baseHours && hours < o.baseHours)) return setPicks(picks.filter((p) => p.offerId !== o.id));
    if (have) return setPicks(picks.map((p) => (p.offerId === o.id ? { ...p, qty: hours } : p)));
    setPicks([...picks, { ...makePick(o, pkg), qty: hours }]);
  };

  const save = (then?: (id: string) => void) => start(async () => {
    const name = q.name.trim() || q.business?.trim() || forPortal?.name || q.contact?.trim() || "New quote";
    const body = { ...q, name, business: q.business || forPortal?.name || undefined };
    const r = await saveQuote(body);
    if (r.error) return setStatus(r.error);
    setQ(body);
    setStatus("Saved");
    if (!saved) { setSaved(true); router.replace(`/team/ceo/pricing?quote=${q.id}`, { scroll: false }); }
    else router.refresh();
    then?.(q.id);
  });

  return (
    <div className="qb">
      <div className="qb-menu">
        <div className="qb-menu-head">
          <p className="note">{fromSaved ? <><button type="button" className="linkbtn" onClick={() => router.push("/team/ceo/pricing?view=quotes")}>← All saved quotes</button> · Editing {q.name || "this quote"}</> : "Click to add. Packages, posting, shoots and email are pick-one; add-ons stack."}</p>
          <span className="row" style={{ gap: 8 }}>
            <button type="button" className="btn sm line" onClick={startNew}>New Quote</button>
            <button type="button" className="btn sm line" onClick={() => setEditing(true)}>Edit Menu &amp; Prices</button>
          </span>
        </div>
        {byGroup.map((g) => (
          <section key={g.id} className={`qb-group${"under" in g ? " qb-sub" : ""}`} aria-labelledby={`qb-${g.id}`}>
            <h2 id={`qb-${g.id}`}>{g.label}<span className="note">{"hint" in g ? g.hint : g.pick === "one" ? (g.items.some((o) => o.unit === "hour") ? "Pick one, then add extra hours" : "Pick one") : g.items.every((o) => o.unit === "hour") ? "Add hours" : "Add any"}</span></h2>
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
                          {(() => {
                            const price = priceOf(o);
                            const included = groupOf(o) === "posting" && !!pkg?.postsPerWeek && price === 0;
                            return <span className={price === null ? "qb-price unset" : "qb-price"}>
                              {included ? `Included in ${displayName(pkg!.name)}` : groupOf(o) === "posting" && pkg?.postsPerWeek ? `${price! > 0 ? "+" : "−"}${money(Math.abs(price!))} / mo` : o.unit === "hour" && o.baseHours && price !== null ? `${money(price)} for ${o.baseHours} hours · ${money(o.extraHour ?? 0)} each extra hour` : priceLabel(price, o.kind, o.unit)}
                              {o.hourly && price !== null ? <small> · {o.items.reduce((n, i) => n + i.hours, 0)} hrs</small> : null}
                            </span>;
                          })()}
                        </span>
                      </button>
                      {o.unit === "hour" && (() => {
                        const pick = picks.find((p) => p.offerId === o.id);
                        const hrs = pick?.qty ?? 0;
                        return (
                          <span className="qb-card-hours">
                            <button type="button" aria-label={`One less hour of ${displayName(o.name)}`} disabled={!hrs} onClick={() => setHours(o, hrs - 1)}>−</button>
                            <b aria-live="polite">{hrs} hr{hrs === 1 ? "" : "s"}</b>
                            <button type="button" aria-label={`One more hour of ${displayName(o.name)}`} onClick={() => setHours(o, hrs ? hrs + 1 : o.baseHours ?? 1)}>+</button>
                            {pick && <small>{money(pickTotal(pick))}</small>}
                          </span>
                        );
                      })()}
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
              // In menu order: package, posting, shoots, email, add-ons, projects, then custom lines.
              const order = (g: string) => { const i = GROUPS.findIndex((x) => x.id === g); return i < 0 ? 99 : i; };
              const rows = picks.filter((p) => p.kind === k).sort((a, b) => order(a.group) - order(b.group));
              if (!rows.length) return null;
              return (
                <div key={k}>
                  <h3>{k === "monthly" ? "Monthly" : "One Time"}</h3>
                  <ul>
                    {rows.map((p) => (
                      <li key={p.id}>
                        <span className="qb-line-name">
                          {p.label}
                          {p.cadence && <small className="note"> · {p.cadence === "quarter" ? "every 3 months" : "twice a year"}</small>}
                          {p.unit === "hour" && (
                            <span className="qb-qty">
                              <button type="button" aria-label={`One less hour of ${p.label}`} disabled={(p.qty ?? 1) <= (p.baseHours ?? 1)} onClick={() => setPicks(picks.map((x) => (x.id === p.id ? { ...x, qty: Math.max(x.baseHours ?? 1, (x.qty ?? 1) - 1) } : x)))}>−</button>
                              <b>{p.qty ?? 1} hr{(p.qty ?? 1) === 1 ? "" : "s"}</b>
                              <button type="button" aria-label={`One more hour of ${p.label}`} onClick={() => setPicks(picks.map((x) => (x.id === p.id ? { ...x, qty: (x.qty ?? 1) + 1 } : x)))}>+</button>
                              <small>= {money(pickTotal(p))}</small>
                            </span>
                          )}
                        </span>
                        <span className="qb-line-price">
                          <i aria-hidden="true">$</i>
                          <input inputMode="decimal" aria-label={`${p.label} price`} value={p.price ?? ""} placeholder="Price"
                            onChange={(e) => { const v = e.target.value.replace(/[^0-9.-]/g, ""); setPicks(picks.map((x) => (x.id === p.id ? { ...x, price: v === "" || v === "-" ? null : Number(v) } : x))); }} />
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
        </div>
      </aside>

      {editing && <MenuEditor initial={menu} settings={rates} onClose={() => setEditing(false)} onSaved={(next, s2) => { setMenu(next); setRates(s2); setEditing(false); router.refresh(); }} />}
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
function MenuEditor({ initial, settings, onClose, onSaved }: { initial: Offer[]; settings: PricingSettings; onClose: () => void; onSaved: (o: Offer[], s: PricingSettings) => void }) {
  const [list, setList] = useState<Offer[]>(initial.map((o) => ({ ...o, group: groupOf(o) })));
  const [rate, setRate] = useState(String(settings.hourlyRate ?? DEFAULT_HOURLY));
  const [perPost, setPerPost] = useState(String(settings.hoursPerPost ?? DEFAULT_HOURS_PER_POST));
  const s2: PricingSettings = { ...settings, hourlyRate: Number(rate) || DEFAULT_HOURLY, hoursPerPost: Number(perPost) || DEFAULT_HOURS_PER_POST };
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const edit = (id: string, patch: Partial<Offer>) => setList(list.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  return (
    <Modal title="Menu & Prices" onClose={onClose} wide>
      <div className="qb-editor">
        <div className="qb-rates">
          <div className="field"><label htmlFor="me-rate">Your hourly rate</label>
            <span className="qb-line-price"><i aria-hidden="true">$</i><input id="me-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ""))} /></span>
            <span className="note">Options marked &ldquo;By the hour&rdquo; are priced from their hours at this rate.</span></div>
          <div className="field"><label htmlFor="me-post">Hours per post</label>
            <input className="input" id="me-post" inputMode="decimal" value={perPost} onChange={(e) => setPerPost(e.target.value.replace(/[^0-9.]/g, ""))} />
            <span className="note">Prices posting up or down from a package: each post a week is {money(Math.round(4 * (Number(perPost) || 0) * (Number(rate) || 0)))} a month.</span></div>
        </div>
        {GROUPS.map((g) => (
          <section key={g.id}>
            <h3>{g.label}</h3>
            {list.filter((o) => o.group === g.id).map((o) => (
              <div key={o.id} className="qb-edit-row">
                <label className="sr-only" htmlFor={`me-n-${o.id}`}>Name</label>
                <input className="input" id={`me-n-${o.id}`} value={o.name} onChange={(e) => edit(o.id, { name: e.target.value })} />
                {g.id === "posting" || o.hourly ? (
                  <span className="qb-line-price qb-auto" title={g.id === "posting" ? "Priced from the package's posts" : "Priced by the hour"}>
                    {g.id === "posting" ? "From package" : money(menuPrice(o, s2) ?? 0)}
                  </span>
                ) : (
                  <span className="qb-line-price"><i aria-hidden="true">$</i>
                    <input inputMode="decimal" aria-label={`${o.name} price`} value={o.price ?? ""} placeholder="Price"
                      onChange={(e) => { const v = e.target.value.replace(/[^0-9.]/g, ""); edit(o.id, { price: v === "" ? null : Number(v) }); }} /></span>
                )}
                <select className="sel" aria-label={`${o.name} billed`} value={o.kind} onChange={(e) => edit(o.id, { kind: e.target.value as Offer["kind"] })}>
                  <option value="monthly">Monthly</option><option value="one_time">One time</option>
                </select>
                <select className="sel" aria-label={`${o.name} section`} value={o.group} onChange={(e) => edit(o.id, { group: e.target.value as GroupId })}>
                  {GROUPS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
                <button type="button" className="qb-x" aria-label={`Remove ${o.name}`} onClick={() => confirm(`Remove ${o.name} from the menu?`) && setList(list.filter((x) => x.id !== o.id))}>×</button>
                <span className="qb-edit-extra">
                  {g.id !== "posting" && (
                    <label className="qb-check"><input type="checkbox" checked={!!o.hourly} onChange={(e) => edit(o.id, { hourly: e.target.checked })} /> By the hour{o.hourly ? ` (${o.items.reduce((n, i) => n + i.hours, 0)} hrs)` : ""}</label>
                  )}
                  {g.id === "photo" && (
                    <label className="qb-check"><input type="checkbox" checked={o.unit === "hour"} onChange={(e) => edit(o.id, { unit: e.target.checked ? "hour" : undefined })} /> Price is per hour (quote picks how many)</label>
                  )}
                  {g.id === "photo" && o.unit === "hour" && (
                    <>
                      <label className="qb-check">Price covers <input className="input qb-ppw" inputMode="numeric" aria-label={`${o.name} base hours`} value={o.baseHours ?? ""} placeholder="1" onChange={(e) => edit(o.id, { baseHours: e.target.value === "" ? undefined : Number(e.target.value.replace(/[^0-9.]/g, "")) || undefined })} /> hours</label>
                      {!!o.baseHours && <label className="qb-check">Each extra hour $<input className="input qb-ppw" inputMode="decimal" aria-label={`${o.name} extra hour price`} value={o.extraHour ?? ""} onChange={(e) => edit(o.id, { extraHour: e.target.value === "" ? undefined : Number(e.target.value.replace(/[^0-9.]/g, "")) })} /></label>}
                    </>
                  )}
                  {(g.id === "package" || g.id === "posting") && (
                    <label className="qb-check">Posts a week <input className="input qb-ppw" inputMode="numeric" value={o.postsPerWeek ?? ""} onChange={(e) => edit(o.id, { postsPerWeek: e.target.value === "" ? undefined : Number(e.target.value.replace(/[^0-9]/g, "")) })} /></label>
                  )}
                </span>
              </div>
            ))}
            <button type="button" className="linkbtn note" onClick={() => setList([...list, { id: newId(), name: "New option", kind: g.id === "projects" ? "one_time" : "monthly", price: null, items: [], group: g.id }])}>+ Add to {g.label}</button>
          </section>
        ))}
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="button" className="btn sm" disabled={pending} onClick={() => start(async () => {
            const [r, r2] = await Promise.all([saveOffers(list), savePricingSettings({ hourlyRate: s2.hourlyRate, hoursPerPost: s2.hoursPerPost })]);
            if (r.error || r2.error) return setError(r.error ?? r2.error ?? "That couldn't be saved.");
            onSaved(list, s2);
          })}>{pending ? "Saving…" : "Save Menu"}</button>
          <button type="button" className="btn sm line" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
