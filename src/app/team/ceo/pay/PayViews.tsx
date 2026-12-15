"use client";

import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/app/Modal";
import { fmtMoney } from "@/lib/ceoTracker";
import { packageMath, PAYOUT_KINDS, referralBonus, ROLE_DATE, ROLE_LABEL, type Assignment, type Calculator, type CommissionRole, type PayReminder, type Payout, type Shoot } from "@/lib/pay";
import { deleteCommission, deletePayout, dismissReminder, saveCommission, savePaySettings, savePaySharing, savePayout, setPayoutPaid } from "./actions";

type Person = { user_id: string; display_name: string };
type ClientOpt = { id: string; name: string };
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

// ---------------------------------------------------------------------------
// A table the owner can edit: rows of text or numbers, add and remove rows.
// ---------------------------------------------------------------------------

export type Col = { key: string; label: string; kind?: "text" | "long" | "number" | "money" | "choice"; options?: string[]; width?: string };

function show(v: unknown, c: Col) {
  if (c.kind === "money") return fmtMoney(Number(v) || 0);
  return String(v ?? "");
}

export function EditTable({ part, rows: initial, cols, canEdit, addLabel, blank, wrapKey, extra }: {
  part: "rates" | "rules" | "shoot-packages" | "tiers";
  rows: Record<string, unknown>[];
  cols: Col[];
  canEdit: boolean;
  addLabel: string;
  blank: Record<string, unknown>;
  /** For parts saved inside a bigger object (shoot packages, referral tiers): builds what's saved. */
  wrapKey?: (rows: Record<string, unknown>[]) => { part: "calculator" | "shoot"; value: unknown };
  /** Extra read-only columns worked out from each row. */
  extra?: { label: string; value: (row: Record<string, unknown>) => React.ReactNode }[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { if (!editing) setRows(initial); }, [initial, editing]);
  const set = (i: number, k: string, v: unknown) => setRows((r) => r.map((row, j) => (j === i ? { ...row, [k]: v } : row)));
  const save = () => start(async () => {
    const clean = rows.map((r) => Object.fromEntries(cols.map((c) => [c.key, ["number", "money"].includes(c.kind ?? "") ? Number(String(r[c.key] ?? "").replace(/[$,\s]/g, "")) || 0 : r[c.key] ?? ""])));
    const w = wrapKey ? wrapKey(clean) : { part: part as "rates" | "rules", value: clean };
    const res = await savePaySettings(w.part, w.value);
    if (res.error) return setError(res.error);
    setError(null);
    setEditing(false);
    router.refresh();
  });

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="pay-scroll">
        <table className="pay-table">
          <thead><tr>{cols.map((c) => <th key={c.key} style={c.width ? { width: c.width } : undefined}>{c.label}</th>)}{extra?.map((x) => <th key={x.label} className="r">{x.label}</th>)}{editing && <th aria-label="Remove" />}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {cols.map((c) => (
                  <td key={c.key} className={["money", "number"].includes(c.kind ?? "") ? "r" : undefined}>
                    {!editing ? show(r[c.key], c)
                      : c.kind === "long" ? <textarea className="input" rows={2} aria-label={c.label} value={String(r[c.key] ?? "")} onChange={(e) => set(i, c.key, e.target.value)} />
                      : c.kind === "choice" ? <select className="sel" aria-label={c.label} value={String(r[c.key] ?? "")} onChange={(e) => set(i, c.key, e.target.value)}>{c.options!.map((o) => <option key={o}>{o}</option>)}</select>
                      : <input className="input" aria-label={c.label} inputMode={c.kind && c.kind !== "text" ? "decimal" : undefined}
                          value={String(r[c.key] ?? "")}
                          onChange={(e) => set(i, c.key, e.target.value)} />}
                  </td>
                ))}
                {extra?.map((x) => <td key={x.label} className="r">{x.value(r)}</td>)}
                {editing && <td><button type="button" className="linkbtn note" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Remove</button></td>}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={cols.length + (extra?.length ?? 0) + 1} className="note">Nothing here yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {error && <p className="error">{error}</p>}
      {canEdit && (
        <div className="row" style={{ gap: 8 }}>
          {editing ? (
            <>
              <button type="button" className="btn sm line" onClick={() => setRows((r) => [...r, { ...blank }])}>{addLabel}</button>
              <button type="button" className="btn sm" disabled={pending} onClick={save}>{pending ? "Saving…" : "Save"}</button>
              <button type="button" className="btn sm line" onClick={() => { setRows(initial); setEditing(false); setError(null); }}>Cancel</button>
            </>
          ) : <button type="button" className="btn sm line" onClick={() => setEditing(true)}>Edit</button>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Numbers behind the calculator, and the calculator itself.
// ---------------------------------------------------------------------------

export function CommissionCalculator({ calc, canEdit }: { calc: Calculator; canEdit: boolean }) {
  const router = useRouter();
  const [retainer, setRetainer] = useState("2500");
  const [nums, setNums] = useState({ setter: String(calc.setterRate * 100), closer: String(calc.closerRate * 100), retention: String(calc.retentionBonus), renewal: String(Math.round(calc.renewalRate * 1000) / 10), upsell: String(Math.round(calc.upsellRate * 1000) / 10) });
  const [added, setAdded] = useState("1000");
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const r = Number(retainer.replace(/[$,\s]/g, "")) || 0;
  const setter = (Number(nums.setter) || 0) / 100, closer = (Number(nums.closer) || 0) / 100;
  const referral = referralBonus(r, calc.tiers);
  const retention = Number(nums.retention) || 0;
  const renewal = (Number(nums.renewal) || 0) / 100, upsell = (Number(nums.upsell) || 0) / 100;
  const add = Number(added.replace(/[$,\s]/g, "")) || 0;
  const line = (label: string, value: number, sub?: string) => (
    <div className="pay-line"><span>{label}{sub && <span className="note"> {sub}</span>}</span><b>{fmtMoney(Math.round(value * 100) / 100)}</b></div>
  );
  return (
    <div className="pay-calc">
      <div style={{ display: "grid", gap: 12, alignContent: "start" }}>
        <div className="field"><label htmlFor="pc-ret">Monthly retainer</label>
          <input className="input pay-input-hi" id="pc-ret" inputMode="decimal" value={retainer} onChange={(e) => setRetainer(e.target.value)} /></div>
        <div className="row top">
          <div className="field"><label htmlFor="pc-set">Setter rate (%)</label><input className="input" id="pc-set" inputMode="decimal" value={nums.setter} disabled={!canEdit} onChange={(e) => setNums({ ...nums, setter: e.target.value })} /></div>
          <div className="field"><label htmlFor="pc-clo">Closer rate (%)</label><input className="input" id="pc-clo" inputMode="decimal" value={nums.closer} disabled={!canEdit} onChange={(e) => setNums({ ...nums, closer: e.target.value })} /></div>
        </div>
        <div className="field" style={{ maxWidth: 260 }}><label htmlFor="pc-rb">Retention bonus at month 7</label><input className="input" id="pc-rb" inputMode="decimal" value={nums.retention} disabled={!canEdit} onChange={(e) => setNums({ ...nums, retention: e.target.value })} /></div>
        <div className="row top">
          <div className="field"><label htmlFor="pc-ren">Renewal rate (%)</label><input className="input" id="pc-ren" inputMode="decimal" value={nums.renewal} disabled={!canEdit} onChange={(e) => setNums({ ...nums, renewal: e.target.value })} /></div>
          <div className="field"><label htmlFor="pc-up">Upsell rate (%)</label><input className="input" id="pc-up" inputMode="decimal" value={nums.upsell} disabled={!canEdit} onChange={(e) => setNums({ ...nums, upsell: e.target.value })} /></div>
        </div>
        <div className="field" style={{ maxWidth: 260 }}><label htmlFor="pc-add">An upsell that adds (per month)</label><input className="input" id="pc-add" inputMode="decimal" value={added} onChange={(e) => setAdded(e.target.value)} /></div>
        {canEdit && (
          <div className="row" style={{ alignItems: "center", gap: 10 }}>
            <button type="button" className="btn sm line" disabled={pending} onClick={() => start(async () => {
              const res = await savePaySettings("calculator", { ...calc, setterRate: setter, closerRate: closer, retentionBonus: retention, renewalRate: renewal, upsellRate: upsell });
              setSaved(res.error ?? "Saved as your rates.");
              router.refresh();
            })}>{pending ? "Saving…" : "Save these rates"}</button>
            {saved && <span className="note">{saved}</span>}
          </div>
        )}
      </div>
      <div className="pay-results">
        <h3>Earned each month the client pays</h3>
        {line("They book it, you close", r * setter, pct(setter))}
        {line("Your lead, they close", r * closer, pct(closer))}
        {line("They book it and close", r * (setter + closer), pct(setter + closer))}
        <h3>If a team member referred them instead</h3>
        {line("Referral bonus for this package", referral)}
        {line("Retention bonus at month 7", retention)}
        <div className="pay-line total"><span>Total referral pay</span><b>{fmtMoney(referral + retention)}</b></div>
        <p className="note">Pay one or the other on a client: a team referral bonus or a sales commission, not both.</p>
        <h3>Keeping and growing clients</h3>
        {line("Client renews", r * renewal, `${pct(renewal)}, each month they pay after renewing`)}
        {line("Client adds an upsell", add * upsell, `${pct(upsell)} of ${fmtMoney(add)} added, each month they pay it`)}
        <p className="note">For whoever manages the client. This is on top of any setter, closer or referral pay.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shoot packages: what we charge vs. what we pay.
// ---------------------------------------------------------------------------

export function ShootPackages({ shoot }: { shoot: Shoot }) {
  const router = useRouter();
  const [rates, setRates] = useState({ lead: String(shoot.leadRate), content: String(shoot.contentRate), video: String(shoot.videoRate) });
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const live: Shoot = { ...shoot, leadRate: Number(rates.lead) || 0, contentRate: Number(rates.content) || 0, videoRate: Number(rates.video) || 0 };
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="row top" style={{ alignItems: "flex-end" }}>
        <div className="field"><label htmlFor="sp-lead">Lead photographer, per hour</label><input className="input pay-input-hi" id="sp-lead" inputMode="decimal" value={rates.lead} onChange={(e) => setRates({ ...rates, lead: e.target.value })} /></div>
        <div className="field"><label htmlFor="sp-content">Content photographer, per hour</label><input className="input pay-input-hi" id="sp-content" inputMode="decimal" value={rates.content} onChange={(e) => setRates({ ...rates, content: e.target.value })} /></div>
        <div className="field"><label htmlFor="sp-video">Video (team member), per hour</label><input className="input pay-input-hi" id="sp-video" inputMode="decimal" value={rates.video} onChange={(e) => setRates({ ...rates, video: e.target.value })} /></div>
        <button type="button" className="btn sm line" disabled={pending} onClick={() => start(async () => {
          const res = await savePaySettings("shoot", live);
          setMsg(res.error ?? "Saved.");
          router.refresh();
        })}>{pending ? "Saving…" : "Save rates"}</button>
        {msg && <span className="note">{msg}</span>}
      </div>
      <EditTable part="shoot-packages" canEdit addLabel="Add a package"
        rows={shoot.packages} blank={{ name: "", photographer: "Content", photoHours: 1, videoHours: 0, price: 0 }}
        cols={[
          { key: "name", label: "Package" },
          { key: "photographer", label: "Photographer", kind: "choice", options: ["Lead", "Content", "None"] },
          { key: "photoHours", label: "Photo hours", kind: "number" },
          { key: "videoHours", label: "Video hours", kind: "number" },
          { key: "price", label: "Client price", kind: "money" },
        ]}
        extra={[
          { label: "Photographer pay", value: (r) => fmtMoney(packageMath(r as never, live).photo) },
          { label: "Video pay", value: (r) => fmtMoney(packageMath(r as never, live).video) },
          { label: "We keep", value: (r) => <b>{fmtMoney(packageMath(r as never, live).keep)}</b> },
          { label: "Margin", value: (r) => pct(packageMath(r as never, live).margin) },
        ]}
        wrapKey={(packages) => ({ part: "shoot", value: { ...live, packages } })} />
      {shoot.note && <p className="note">{shoot.note}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Payout log.
// ---------------------------------------------------------------------------

export function PayoutLog({ payouts, people, clients, me, manager, today, reminders = [] }: {
  payouts: Payout[]; people: Person[]; clients: ClientOpt[]; me: string; manager: boolean; today: string;
  /** Payments due from the commissions set up (owner only). */
  reminders?: PayReminder[];
}) {
  const router = useRouter();
  const [who, setWho] = useState("all");
  const [status, setStatus] = useState<"all" | "owed" | "paid">("all");
  const [editing, setEditing] = useState<Payout | "new" | null>(null);
  const [fromReminder, setFromReminder] = useState<PayReminder | null>(null);
  const [pending, start] = useTransition();
  const shown = payouts.filter((p) => (who === "all" || p.member_id === who) && (status === "all" || (status === "owed" ? !p.paid : p.paid)));
  const owedBy = useMemo(() => {
    const m = new Map<string, { name: string; owed: number }>();
    for (const p of payouts) if (!p.paid) {
      const k = p.member_id ?? p.member_name;
      m.set(k, { name: p.member_name, owed: (m.get(k)?.owed ?? 0) + Number(p.amount) });
    }
    return [...m.values()].sort((a, b) => b.owed - a.owed);
  }, [payouts]);
  const owedTotal = owedBy.reduce((s, x) => s + x.owed, 0);
  const paidThisYear = payouts.filter((p) => p.paid && (p.paid_on ?? p.day).slice(0, 4) === today.slice(0, 4)).reduce((s, p) => s + Number(p.amount), 0);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      {manager && reminders.length > 0 && (
        <div className="pay-reminders">
          <h3>Reminders: time to pay <span className="tab-count">{reminders.length}</span></h3>
          <ul>
            {reminders.map((r) => (
              <li key={r.key}>
                <span>
                  <b>{r.memberName.split(" ")[0]}</b> · {r.label} · {r.clientName}
                  <span className="note">{r.note}. Due since {day(r.due)}.</span>
                </span>
                <b className="pay-rem-amt">{fmtMoney(r.amount)}</b>
                <span className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
                  <button type="button" className="btn sm" onClick={() => setFromReminder(r)}>Log payout</button>
                  <button type="button" className="linkbtn note" disabled={pending} onClick={() => start(async () => { await dismissReminder(r.key); router.refresh(); })}>Dismiss</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="pay-tiles">
        <div className="pay-tile"><span className="note">Owed, not yet paid</span><b>{fmtMoney(owedTotal)}</b>
          {manager && owedBy.length > 0 && <span className="note">{owedBy.map((x) => `${x.name.split(" ")[0]} ${fmtMoney(x.owed)}`).join(" · ")}</span>}</div>
        <div className="pay-tile"><span className="note">Paid in {today.slice(0, 4)}</span><b>{fmtMoney(paidThisYear)}</b></div>
      </div>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div className="row" style={{ gap: 8 }}>
          {manager && (
            <select className="sel" aria-label="Team member" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="all">Everyone</option>
              {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
            </select>
          )}
          <select className="sel" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="all">Owed and paid</option><option value="owed">Owed</option><option value="paid">Paid</option>
          </select>
        </div>
        <button type="button" className="btn sm" onClick={() => setEditing("new")}>Log a payout</button>
      </div>
      <div className="pay-scroll">
        <table className="pay-table">
          <thead><tr><th>Date</th>{manager && <th>Team member</th>}<th>Type</th><th>Client</th><th className="r">Amount</th><th>Status</th><th>Notes</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            {shown.map((p) => {
              const mine = p.member_id === me;
              return (
                <tr key={p.id}>
                  <td className="nowrap">{day(p.day)}</td>
                  {manager && <td>{p.member_name}</td>}
                  <td><span className="pay-kind">{p.kind}</span></td>
                  <td>{p.client_name ?? <span className="note">—</span>}</td>
                  <td className="r"><b>{fmtMoney(Number(p.amount))}</b></td>
                  <td className="nowrap">{p.paid ? <span className="pill ok">Paid{p.paid_on ? ` ${day(p.paid_on).replace(/, \d{4}$/, "")}` : ""}</span> : <span className="pill warn">Owed</span>}</td>
                  <td className="pay-note">{p.note}</td>
                  <td className="nowrap r">
                    {manager && (
                      <button type="button" className="linkbtn note" disabled={pending} onClick={() => start(async () => { await setPayoutPaid(p.id, !p.paid); router.refresh(); })}>
                        {p.paid ? "Mark unpaid" : "Mark paid"}
                      </button>
                    )}
                    {(manager || (mine && !p.paid)) && <> <button type="button" className="linkbtn note" onClick={() => setEditing(p)}>Edit</button></>}
                  </td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={manager ? 8 : 7} className="note">{payouts.length ? "Nothing matches these filters." : "No payouts logged yet."}</td></tr>}
          </tbody>
        </table>
      </div>
      {!manager && <p className="note">Log what you&apos;re owed after the last day of the month. You can change or remove a payout until it&apos;s marked paid.</p>}
      {editing && <PayoutEditor payout={editing === "new" ? undefined : editing} people={people} clients={clients} me={me} manager={manager} today={today} onClose={() => setEditing(null)} />}
      {fromReminder && <PayoutEditor fromReminder={fromReminder} people={people} clients={clients} me={me} manager={manager} today={today} onClose={() => setFromReminder(null)} />}
    </div>
  );
}

function PayoutEditor({ payout, fromReminder, people, clients, me, manager, today, onClose }: {
  payout?: Payout; fromReminder?: PayReminder; people: Person[]; clients: ClientOpt[]; me: string; manager: boolean; today: string; onClose: () => void;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(savePayout, {});
  // Editing a payout, or a new one filled in from a reminder.
  const d: Omit<Payout, "id"> | undefined = payout ?? (fromReminder ? {
    day: today, member_id: fromReminder.memberId, member_name: fromReminder.memberName, kind: fromReminder.kind, client_id: fromReminder.clientId,
    client_name: fromReminder.clientName, amount: fromReminder.amount, paid: false, paid_on: null, note: fromReminder.note,
  } : undefined);
  const [paid, setPaid] = useState(d?.paid ?? false);
  const [client, setClient] = useState(d?.client_id ?? (d?.client_name ? "__other" : ""));
  const [armed, setArmed] = useState(false);
  const [removing, startRemove] = useTransition();
  useEffect(() => { if (state.ok) { onClose(); router.refresh(); } }, [state, onClose, router]);
  return (
    <Modal title={payout ? "Edit payout" : "Log a payout"} onClose={onClose}>
      <form action={action}>
        {payout && <input type="hidden" name="id" value={payout.id} />}
        {fromReminder && <input type="hidden" name="reminder" value={fromReminder.key} />}
        <div className="row top">
          <div className="field"><label htmlFor="po-day">Date</label><input className="input" id="po-day" name="day" type="date" defaultValue={d?.day ?? today} required /></div>
          {manager ? (
            <div className="field"><label htmlFor="po-who">Team member</label>
              <select className="sel" id="po-who" name="member" defaultValue={d?.member_id ?? me}>
                {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
              </select></div>
          ) : null}
        </div>
        <div className="row top">
          <div className="field"><label htmlFor="po-kind">Type</label>
            <select className="sel" id="po-kind" name="kind" defaultValue={d?.kind ?? "Setter commission"}>
              {PAYOUT_KINDS.map((k) => <option key={k}>{k}</option>)}
            </select></div>
          <div className="field"><label htmlFor="po-amt">Amount</label><input className="input" id="po-amt" name="amount" inputMode="decimal" defaultValue={d ? String(d.amount) : ""} placeholder="75" required /></div>
        </div>
        <div className="field"><label htmlFor="po-client">Client (optional)</label>
          <select className="sel" id="po-client" name={client === "__other" ? undefined : "client"} value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">No client</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="__other">Someone not in the portal…</option>
          </select>
          {client === "__other" && <input className="input" name="client_name" aria-label="Client name" defaultValue={d?.client_id ? "" : d?.client_name ?? ""} placeholder="Client name" autoFocus />}
        </div>
        <div className="field"><label htmlFor="po-note">Notes (optional)</label><textarea className="input" id="po-note" name="note" rows={2} defaultValue={d?.note ?? ""} placeholder="3% of $2,500 for December" /></div>
        {manager && (
          <div className="row" style={{ alignItems: "center", gap: 12 }}>
            <label className="row" style={{ alignItems: "center", gap: 8 }}><input type="checkbox" name="paid" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Paid</label>
            {paid && <div className="field" style={{ maxWidth: 200 }}><label htmlFor="po-paidon">Paid on</label><input className="input" id="po-paidon" name="paid_on" type="date" defaultValue={d?.paid_on ?? today} /></div>}
          </div>
        )}
        {state.error && <p className="error">{state.error}</p>}
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span className="row">
            <button className="btn sm" disabled={pending}>{pending ? "Saving…" : payout ? "Save" : "Log payout"}</button>
            <button type="button" className="btn sm line" onClick={onClose}>Cancel</button>
          </span>
          {payout && (armed ? (
            <button type="button" className="btn sm warm" disabled={removing} onClick={() => startRemove(async () => { await deletePayout(payout.id); onClose(); router.refresh(); })}>
              {removing ? "Removing…" : "Remove this payout?"}
            </button>
          ) : <button type="button" className="linkbtn note" onClick={() => setArmed(true)}>Remove</button>)}
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Who can open this page.
// ---------------------------------------------------------------------------

export function PaySharing({ people, shared, managers }: { people: Person[]; shared: string[]; managers: string[] }) {
  const [state, action, pending] = useActionState(savePaySharing, {});
  const [on, setOn] = useState(new Set(shared));
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <p className="note">People you add see pay rates, commission rules and the calculator, and log their own payouts. Tick &ldquo;All payouts&rdquo; for anyone who should see everyone&apos;s payouts and mark them paid. Shoot packages stay yours alone.</p>
      <table className="pay-table pay-share">
        <thead><tr><th>Team member</th><th>Can open this</th><th>All payouts</th></tr></thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.user_id}>
              <td>{p.display_name}</td>
              <td><input type="checkbox" name="share" value={p.user_id} aria-label={`${p.display_name} can open this`} checked={on.has(p.user_id)}
                onChange={(e) => setOn((s) => { const n = new Set(s); if (e.target.checked) n.add(p.user_id); else n.delete(p.user_id); return n; })} /></td>
              <td><input type="checkbox" name="manage" value={p.user_id} aria-label={`${p.display_name} sees all payouts`} defaultChecked={managers.includes(p.user_id)} disabled={!on.has(p.user_id)} /></td>
            </tr>
          ))}
          {!people.length && <tr><td colSpan={3} className="note">No one else is on the team yet.</td></tr>}
        </tbody>
      </table>
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="flash">{state.ok}</p>}
      <div><button className="btn sm line" disabled={pending}>{pending ? "Saving…" : "Save"}</button></div>
    </form>
  );
}

/** Team referral bonus by package size (saved with the calculator's numbers). */
export function ReferralTiers({ calc, canEdit }: { calc: Calculator; canEdit: boolean }) {
  return (
    <EditTable part="tiers" canEdit={canEdit} addLabel="Add a tier" rows={calc.tiers} blank={{ min: 0, bonus: 0 }}
      cols={[{ key: "min", label: "Monthly package from", kind: "money" }, { key: "bonus", label: "Bonus", kind: "money" }]}
      wrapKey={(tiers) => ({ part: "calculator", value: { ...calc, tiers } })} />
  );
}

// ---------------------------------------------------------------------------
// Who earns on which client. Reminders to pay come from these.
// ---------------------------------------------------------------------------

export function CommissionSetup({ assignments, people, clients, today }: {
  assignments: Assignment[];
  people: Person[];
  /** With the date each client signed (their first contract, or their start date), to fill in. */
  clients: (ClientOpt & { signed: string | null })[];
  today: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(saveCommission, {});
  const [open, setOpen] = useState(false);
  const [clientId, setClientId] = useState("");
  const [signed, setSigned] = useState(today);
  const [role, setRole] = useState<CommissionRole>("setter");
  const [removing, start] = useTransition();
  // Setters, closers and referrals count from the date the client signed; a renewal or upsell from its own date.
  const fromSigning = (r: CommissionRole) => r !== "renewal" && r !== "upsell";
  const signedFor = (id: string, r: CommissionRole) => (fromSigning(r) ? clients.find((c) => c.id === id)?.signed ?? today : today);
  const name = new Map(clients.map((c) => [c.id, c.name]));
  useEffect(() => { if (state.ok) { setOpen(false); router.refresh(); } }, [state, router]);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p className="note">
        Add who earns on each client and you&apos;ll get a reminder to pay them: each month a setter&apos;s, closer&apos;s or renewal client pays,
        each month an upsell keeps being paid, when a referred client&apos;s first invoice is paid, and at month 7 from the date they signed. Amounts use the rates on the Calculator tab.
      </p>
      <div className="pay-scroll">
        <table className="pay-table">
          <thead><tr><th>Client</th><th>Team member</th><th>Earns as</th><th>Counts from</th><th aria-label="Remove" /></tr></thead>
          <tbody>
            {assignments.map((a) => (
              <tr key={a.id}>
                <td>{name.get(a.client_id) ?? "Archived client"}</td>
                <td>{a.member_name}</td>
                <td><span className="pay-kind">{ROLE_LABEL[a.role]}</span>{a.role === "upsell" && a.amount ? <span className="note"> +{fmtMoney(Number(a.amount))}/mo</span> : null}</td>
                <td className="nowrap">{day(a.signed_on)}</td>
                <td className="r"><button type="button" className="linkbtn note" disabled={removing} onClick={() => start(async () => { await deleteCommission(a.id); router.refresh(); })}>Remove</button></td>
              </tr>
            ))}
            {!assignments.length && <tr><td colSpan={5} className="note">No one set up yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div><button type="button" className="btn sm" onClick={() => { setClientId(""); setSigned(today); setRole("setter"); setOpen(true); }}>Add who earns on a client</button></div>
      {open && (
        <Modal title="Who earns on a client" onClose={() => setOpen(false)}>
          <form action={action}>
            <div className="field"><label htmlFor="cm-client">Client</label>
              <select className="sel" id="cm-client" name="client" value={clientId} required
                onChange={(e) => { setClientId(e.target.value); setSigned(signedFor(e.target.value, role)); }}>
                <option value="" disabled>Choose a client…</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></div>
            <div className="row top">
              <div className="field"><label htmlFor="cm-who">Team member</label>
                <select className="sel" id="cm-who" name="member" defaultValue="" required>
                  <option value="" disabled>Choose…</option>
                  {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
                </select></div>
              <div className="field"><label htmlFor="cm-role">Earns as</label>
                <select className="sel" id="cm-role" name="role" value={role}
                  onChange={(e) => { const r = e.target.value as CommissionRole; if (fromSigning(r) !== fromSigning(role)) setSigned(signedFor(clientId, r)); setRole(r); }}>
                  {(Object.keys(ROLE_LABEL) as CommissionRole[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select></div>
            </div>
            <div className="row top">
              <div className="field" style={{ maxWidth: 240 }}><label htmlFor="cm-signed">{ROLE_DATE[role]}</label>
                <input className="input" id="cm-signed" name="signed_on" type="date" value={signed} onChange={(e) => setSigned(e.target.value)} required />
                <span className="note">{role === "referral" ? "Month 7 is six months after it." : role === "renewal" ? "They earn on each month the client pays from this month on." : role === "upsell" ? "They earn on the added amount each month the client pays from this month on." : "Commission counts from this month."}</span></div>
              {role === "upsell" && (
                <div className="field" style={{ maxWidth: 200 }}><label htmlFor="cm-amt">Adds each month</label>
                  <input className="input" id="cm-amt" name="amount" inputMode="decimal" placeholder="$1,000" required /></div>
              )}
            </div>
            {state.error && <p className="error">{state.error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Add"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
