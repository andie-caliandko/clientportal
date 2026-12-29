"use client";

import { useState, useTransition } from "react";
import { Modal } from "@/app/Modal";
import { createClient } from "@/lib/supabase/browser";
import type { TeamDoc } from "@/lib/teamDocs";
import { DocPreview } from "../../DocPreview";
import { ConfirmButton } from "../../TeamForms";
import { addTeamDocument, removeTeamDocument } from "./actions";

/** On a teammate's scorecard: documents for them, like their focus areas. They see these on their dashboard. */
export function TeamDocs({ agencyId, person, others, docs, shared }: {
  /** Whether they can see this scorecard. */
  shared: boolean;
  agencyId: string;
  person: { user_id: string; name: string };
  /** Others in the same position, who can be given the same document. */
  others: { user_id: string; name: string }[];
  docs: TeamDoc[];
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="panel">
      <div className="sec-head">
        <h2>Focus areas &amp; documents</h2>
        <button type="button" className="btn sm line" onClick={() => { setError(null); setOpen(true); }}>Upload a document</button>
      </div>
      <p className="note">{person.name} sees these on their dashboard{shared ? "" : ", but not this scorecard unless you share it"}.</p>
      {docs.length > 0 && (
        <ul className="scv-docs">
          {docs.map((d) => (
            <li key={d.id}>
              <div className="scv-doc-head">
              <span>{d.url ? <a href={d.url} target="_blank" rel="noreferrer"><b>{d.title}</b></a> : <b>{d.title}</b>}<br /><span className="note">{d.file_name}</span></span>
              <form action={removeTeamDocument} className="r">
                <input type="hidden" name="id" value={d.id} />
                <ConfirmButton label="Remove" confirmLabel="Remove document?" />
              </form>
              </div>
              <DocPreview title={d.title} fileName={d.file_name} url={d.url} />
            </li>
          ))}
        </ul>
      )}
      {open && (
        <Modal title="Upload a document" onClose={() => setOpen(false)}>
          <form style={{ display: "grid", gap: 12 }} onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const file = data.get("file");
            if (!(file instanceof File) || !file.size) return setError("Pick a file.");
            start(async () => {
              const filePath = `${agencyId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
              const { error: failed } = await createClient().storage.from("team-docs").upload(filePath, file, { contentType: file.type || undefined });
              if (failed) return setError("The file didn't upload. Try again.");
              const r = await addTeamDocument({ title: String(data.get("title") ?? ""), filePath, fileName: file.name, people: [person.user_id, ...data.getAll("also").map(String)] });
              if (r.error) return setError(r.error);
              setOpen(false);
            });
          }}>
            <div className="field"><label htmlFor="td-title">Name</label><input className="input" id="td-title" name="title" defaultValue="Focus areas" required /></div>
            <div className="field"><label htmlFor="td-file">File</label><input className="input" id="td-file" name="file" type="file" required /></div>
            {others.length > 0 && (
              <fieldset className="checks">
                <legend>Also give this to</legend>
                {others.map((o) => <label key={o.user_id}><input type="checkbox" name="also" value={o.user_id} /> {o.name}</label>)}
              </fieldset>
            )}
            {error && <p className="error">{error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Uploading…" : "Upload"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
