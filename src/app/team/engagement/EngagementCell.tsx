"use client";

import { useActionState, useEffect, useState } from "react";
import { Modal } from "@/app/Modal";
import { ACTION_CLASS, DEFAULT_PLATFORM, ENGAGEMENT_ACTIONS, ENGAGEMENT_PLATFORMS, PLATFORM_SHORT } from "@/lib/engagement";
import { saveEngagement } from "./actions";

export type EngagementEntry = { platforms?: string[]; actions: string[]; links: string[]; note: string | null; logged_by?: string | null };
type Person = { user_id: string; display_name: string };

/** One account on one day: shows what was done; click to log or change it. */
export function EngagementCell({ clientId, clientName, day, dayLabel, entry, canEdit, team, people }: {
  clientId: string;
  clientName: string;
  day: string;
  dayLabel: string;
  entry: EngagementEntry | null;
  canEdit: boolean;
  /** Everyone on this account, account manager first. */
  team: Person[];
  managerId: string | null;
  /** Names for anyone who may have logged a day (user id → name). */
  people: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveEngagement, {});
  useEffect(() => { if (state.ok) setOpen(false); }, [state]);
  const has = !!entry && (entry.actions.length > 0 || entry.links.length > 0 || !!entry.note);
  // Who logged it is recorded automatically when it's saved.
  const byName = entry?.logged_by ? team.find((p) => p.user_id === entry.logged_by)?.display_name ?? people[entry.logged_by] : undefined;

  return (
    <>
      <button type="button" className={`eg-cell ${has ? "" : "empty"}`} onClick={() => setOpen(true)}
        aria-label={`${clientName}, ${dayLabel}${has ? `: ${[...(entry!.platforms ?? []), ...entry!.actions].join(", ")}` : ", nothing logged"}`}>
        {has && entry!.platforms?.map((p) => <span key={p} className="eg-plat" title={p}>{PLATFORM_SHORT[p] ?? p}</span>)}
        {entry?.actions.map((a) => <span key={a} className={`eg-tag ${ACTION_CLASS[a] ?? ""}`}>{a}</span>)}
        {!!entry?.links.length && <span className="eg-links">{entry.links.length} link{entry.links.length === 1 ? "" : "s"}</span>}
        {!!entry?.note && !entry.actions.length && <span className="eg-links">Note</span>}
        {has && byName && <span className="eg-by" title={`Logged by ${byName}`}>{byName.split(" ")[0]}</span>}
        {!has && canEdit && <span className="eg-add" aria-hidden="true">+</span>}
      </button>
      {open && (
        <Modal title={`${clientName} · ${dayLabel}`} onClose={() => setOpen(false)}>
          {canEdit ? (
            <form action={action} style={{ display: "grid", gap: 14 }}>
              <input type="hidden" name="client" value={clientId} />
              <input type="hidden" name="day" value={day} />
              <fieldset className="eg-pick">
                <legend className="note">Platform</legend>
                {ENGAGEMENT_PLATFORMS.map((p) => (
                  <label key={p} className="eg-tag eg-platpick">
                    <input type="checkbox" name="platform" value={p} defaultChecked={entry?.platforms?.length ? entry.platforms.includes(p) : p === DEFAULT_PLATFORM} /> {p}
                  </label>
                ))}
              </fieldset>
              <fieldset className="eg-pick">
                <legend className="note">What did you do?</legend>
                {ENGAGEMENT_ACTIONS.map((a) => (
                  <label key={a} className={`eg-tag ${ACTION_CLASS[a]}`}>
                    <input type="checkbox" name="action" value={a} defaultChecked={entry?.actions.includes(a)} /> {a}
                  </label>
                ))}
              </fieldset>
              <div className="field"><label htmlFor="eg-links">Links to where you engaged</label>
                <textarea className="input" id="eg-links" name="links" style={{ minHeight: 90 }} defaultValue={entry?.links.join("\n") ?? ""}
                  placeholder={"One per line\nhttps://instagram.com/p/…"} /></div>
              <div className="field"><label htmlFor="eg-note">Note (optional)</label>
                <textarea className="input" id="eg-note" name="note" style={{ minHeight: 60 }} defaultValue={entry?.note ?? ""} placeholder="Engaged with 5 local accounts after the event" /></div>
              <p className="eg-byfield note">
                {entry?.logged_by && byName ? <>Logged by <b>{byName}</b>. Saving changes logs it as you.</> : "Saving logs this as you."}
              </p>
              <p className="note">Untick everything and clear the boxes to remove this day.</p>
              {state.error && <p className="error">{state.error}</p>}
              <div className="row">
                <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
                <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
              </div>
            </form>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {has ? (
                <>
                  <div className="eg-pick">{entry!.platforms?.map((p) => <span key={p} className="eg-tag eg-platpick">{p}</span>)}{entry!.actions.map((a) => <span key={a} className={`eg-tag ${ACTION_CLASS[a] ?? ""}`}>{a}</span>)}</div>
                  {entry!.links.length > 0 && <ul className="list">{entry!.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noreferrer">{l}</a></li>)}</ul>}
                  {entry!.note && <p>{entry!.note}</p>}
                  {byName && <p className="note">Logged by {byName}</p>}
                </>
              ) : <p className="note">Nothing logged this day.</p>}
            </div>
          )}
          {canEdit && has && entry!.links.length > 0 && (
            <div style={{ display: "grid", gap: 6 }}>
              <p className="note">Saved links</p>
              <ul className="list">{entry!.links.map((l) => <li key={l}><a href={l} target="_blank" rel="noreferrer" style={{ overflowWrap: "anywhere" }}>{l}</a></li>)}</ul>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
