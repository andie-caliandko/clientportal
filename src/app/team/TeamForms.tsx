"use client";

import { Modal } from "@/app/Modal";
import { ServicesPicker } from "./ServicesPicker";
import { FORMS } from "@/lib/questionnaires";
import { BASE_DAYS, PROJECTS, planProject, projectLabel, type ProjectId, type TemplateTask } from "@/lib/projectTasks";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";
import { avatarUrl } from "@/app/Avatar";
import { REPEATS } from "@/lib/recurring";
import { findLinks } from "@/app/Linkify";
import type { ProposedTask } from "./actions";
import { PhotoCropper } from "@/app/PhotoCropper";
import {
  addClientContact,
  addToClient,
  addTask,
  addBrief,
  addReviewedTasks,
  createClientAccount,
  sendQuestionnaire,
  saveProjectTasks,
  addProjectTasks,
  resendClientInvite,
  sendClientLoginLink,
  sendTeammateLoginLink,
  setDriveShared,
  deleteClient,
  editCalendar,
  saveNewClientTasks,
  setTeammateClients,
  setClientLogo,
  setMyPhoto,
  setContractLink,
  updateTeammate,
  inviteTeammate,
  sendCalendar,
  registerDocument,
  updateClientInfo,
  updateTask, renameClientContact, setClientsFolder } from "./actions";

type Opt = { id?: string; user_id?: string; name?: string; display_name?: string; role?: string };
const ROLE_NAMES: Record<string, string> = { admin: "Admin", account_manager: "Account manager", creator: "Creator" };

export type TaskPeople = {
  me: string;
  /** Teammates who can be assigned tasks (admins and account managers). */
  team: { user_id: string; display_name: string; role: string }[];
  /** client id -> teammates on that client */
  onClient: Record<string, string[]>;
  /** client id -> client contacts */
  contacts: Record<string, { user_id: string; display_name: string }[]>;
};

export function NewTask({ clients, people, clientId, startOpen = false, plan, label = "New task", forClient: clientFirst = false }: {
  clients: Opt[];
  people: TaskPeople;
  clientId?: string;
  startOpen?: boolean;
  /** Made from a plan on the planning board: the task is tagged with it. */
  plan?: { id: string; title: string };
  label?: string;
  /** Start with the client picked as the assignee (a client to-do). */
  forClient?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [client, setClient] = useState(clientId ?? "");
  const firstContact = clientId ? people.contacts[clientId]?.[0]?.user_id : undefined;
  const startWho = clientFirst && firstContact ? `client:${firstContact}` : `team:${people.me}`;
  const [assignee, setAssignee] = useState(startWho);
  const [done, setDone] = useState<string | null>(null);
  // Once a task is added, close the form and confirm next to the button.
  const [state, action, pending] = useActionState(async (prev: { error?: string; ok?: string }, form: FormData) => {
    const result = await addTask(prev, form);
    if (result.ok) {
      setOpen(false);
      setDone(result.ok);
      setClient(clientId ?? "");
      setAssignee(startWho);
      return {};
    }
    return result;
  }, {});
  const trigger = (
    <div className="row" style={{ alignItems: "center" }}>
      <button className="btn sm" type="button" onClick={() => { setDone(null); setOpen(true); }}>{label}</button>
      {done && <p className="flash" role="status" style={{ margin: 0 }}>{done}</p>}
    </div>
  );

  const team = people.team.filter((m) => !client || m.role === "admin" || people.onClient[client]?.includes(m.user_id));
  const contacts = client ? people.contacts[client] ?? [] : [];
  const clientName = clients.find((c) => c.id === client)?.name;
  const forClient = assignee.startsWith("client:");

  return (
    <>
      {trigger}
      {open && (
        <Modal title={label} onClose={() => setOpen(false)}>
          <form action={action} className="panel">
            <h2>{plan ? `New task for "${plan.title}"` : "New task"}</h2>
            {plan && <input type="hidden" name="plan" value={plan.id} />}
            <div className="row">
              <div className="field" style={{ flex: 2 }}><label htmlFor="t-title">Task</label><input className="input" id="t-title" name="title" placeholder="Send us your holiday hours" required /></div>
              {clientId ? (
                <input type="hidden" name="client" value={clientId} />
              ) : (
                <div className="field"><label htmlFor="t-client">Client</label>
                  <select className="sel" id="t-client" name="client" value={client}
                    onChange={(e) => { setClient(e.target.value); setAssignee(`team:${people.me}`); }}>
                    <option value="">No client</option>
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>
              )}
            </div>
            <div className="row">
              <div className="field"><label htmlFor="t-who">Assign to</label>
                <select className="sel" id="t-who" name="assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  {contacts.length > 0 && (
                    <optgroup label={clientName}>
                      {contacts.length > 1 && <option value="client:all">Everyone at {clientName} (client)</option>}
                      {contacts.map((c) => <option key={c.user_id} value={`client:${c.user_id}`}>{c.display_name} (client)</option>)}
                    </optgroup>
                  )}
                  <optgroup label="Team">
                    {team.map((m) => <option key={m.user_id} value={`team:${m.user_id}`}>{m.display_name}{m.user_id === people.me ? " (me)" : ""}</option>)}
                  </optgroup>
                </select></div>
              <div className="field"><label htmlFor="t-due">Due</label><input className="input" id="t-due" name="due" type="date" /></div>
              {!forClient && (
                <div className="field"><label htmlFor="t-repeat">Repeats</label>
                  <select className="sel" id="t-repeat" name="repeat" defaultValue="">
                    <option value="">Doesn&apos;t repeat</option>
                    {REPEATS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                  </select></div>
              )}
            </div>
            <div className="field"><label htmlFor="t-note">Note (optional)</label><textarea className="input" id="t-note" name="note" style={{ minHeight: 70 }} placeholder="Anything they need to know" /></div>
            <p className="note">
              {forClient
                ? "They'll see this in their portal and get an email. If it's late, reminders go out 2 days, 5 days and 1 week after the due date."
                : "Only your team sees this task."}
            </p>
            {state.error && <p className="error">{state.error}</p>}
            <div className="row"><button className="btn sm" disabled={pending}>{pending ? "Adding…" : "Add task"}</button><button type="button" className="btn sm line" onClick={() => setOpen(false)}>Close</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function SendCalendarForm({ clientId }: { clientId: string }) {
  const [state, action, pending] = useActionState(sendCalendar, {});
  const next = new Date();
  next.setMonth(next.getMonth() + 1);
  const defaultMonth = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <input type="hidden" name="client" value={clientId} />
      <div className="row">
        <div className="field"><label htmlFor="cal-month">Which month is this calendar for?</label><input className="input" id="cal-month" name="month" type="month" defaultValue={defaultMonth} required /></div>
        <div className="field" style={{ flex: 2 }}><label htmlFor="cal-url">Rella link</label><input className="input" id="cal-url" name="url" placeholder="https://…" required /></div>
      </div>
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="flash">{state.ok}</p>}
      <div><button className="btn warm" disabled={pending}>{pending ? "Sending…" : "Send for approval"}</button></div>
    </form>
  );
}

// Uploads go straight from the browser to storage, so large PDFs don't hit
// the hosting provider's request size limit.
export function UploadDocForm({ agencyId, clientId }: { agencyId: string; clientId: string }) {
  const [result, setResult] = useState<{ error?: string; ok?: string }>({});
  const [pending, startTransition] = useTransition();
  return (
    <form
      style={{ display: "grid", gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const file = data.get("file");
        const kind = String(data.get("kind"));
        const title = String(data.get("title") ?? "");
        if (!(file instanceof File) || file.type !== "application/pdf") return setResult({ error: "Choose a PDF file." });
        startTransition(async () => {
          const path = `${agencyId}/${clientId}/${kind}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
          const { error } = await createClient().storage.from("documents").upload(path, file, { contentType: "application/pdf" });
          if (error) return setResult({ error: "The PDF didn't upload. Try again." });
          const res = await registerDocument({ clientId, kind, title, path });
          setResult(res);
          if (res.ok) form.reset();
        });
      }}
    >
      <div className="row">
        <div className="field"><label htmlFor="doc-kind">Type</label>
          <select className="sel" id="doc-kind" name="kind"><option value="strategy">Strategy</option><option value="report">Monthly report</option></select></div>
        <div className="field" style={{ flex: 2 }}><label htmlFor="doc-title">Title clients will see</label><input className="input" id="doc-title" name="title" placeholder="Q4 2026 Social Strategy" required /></div>
      </div>
      <div className="field"><label htmlFor="doc-file">PDF</label><input id="doc-file" name="file" type="file" accept="application/pdf" required /></div>
      {result.error && <p className="error">{result.error}</p>}
      {result.ok && <p className="flash">{result.ok}</p>}
      <div><button className="btn sm" disabled={pending}>{pending ? "Uploading…" : "Add to portal"}</button></div>
    </form>
  );
}

function Connect({ id, label, hint, later, setLater, children }: {
  id: string;
  label: string;
  hint: string;
  later: boolean;
  setLater: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="connect">
      <div className="connect-head">
        <b>{label}</b>
        <label className="later"><input type="checkbox" name={`${id}_later`} checked={later} onChange={(e) => setLater(e.target.checked)} /> Set up later</label>
      </div>
      {later ? <p className="note">A task will be created for the account manager to finish this.</p> : <>{children}<p className="note">{hint}</p></>}
    </div>
  );
}

type ClientDefaults = { name?: string; contactName?: string; contactEmail?: string };

export function NewClientForm({ members, agencyId, meId, defaults, autoDrive = false }: { members: Opt[]; agencyId: string; meId: string; defaults?: ClientDefaults; autoDrive?: boolean }) {
  const [state, setState] = useState<{ error?: string }>({});
  const [review, setReview] = useState<{ clientId: string; next: string; tasks: (ProposedTask & { key: number })[] } | null>(null);
  const [sendNow, setSendNow] = useState(true);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  // Create the client, add the brief if there is one, then open their page.
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    startTransition(async () => {
      const res = await createClientAccount({}, form);
      if (!res.clientId) return setState({ error: res.error });
      const go = (briefNote: string) => `/team/clients/${res.clientId}?created=1${res.error ? "&invite=failed" : ""}${form.get("send_invite") === "on" ? "" : "&invite=later"}${briefNote ? `&brief=${briefNote}` : ""}`;
      const file = form.get("brief_file");
      const briefUrl = String(form.get("brief_url") ?? "").trim();
      let briefNote = "";
      if ((file instanceof File && file.size) || briefUrl) {
        let filePath: string | null = null;
        let fileName: string | null = null;
        if (file instanceof File && file.size) {
          fileName = file.name;
          filePath = `${agencyId}/${res.clientId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
          const { error } = await createClient().storage.from("briefs").upload(filePath, file, { contentType: file.type || undefined });
          if (error) { filePath = null; fileName = null; briefNote = "brief-file"; }
        }
        if (filePath || briefUrl) {
          const b = await addBrief({ clientId: res.clientId, title: String(form.get("brief_title") ?? "").trim() || "Project brief", notes: "", url: briefUrl, filePath, fileName });
          if (b.error) briefNote = "brief";
        }
      }
      // Look over the onboarding tasks before they're posted.
      setReview({ clientId: res.clientId, next: go(briefNote), tasks: (res.proposed ?? []).map((t, i) => ({ ...t, key: i })) });
    });
  };
  const [later, setLater] = useState<Record<string, boolean>>({});
  const set = (k: string) => (v: boolean) => setLater({ ...later, [k]: v });
  const [am, setAm] = useState("");
  const others = members.filter((m) => m.user_id !== am && m.role !== "admin");
  const f = (id: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={id}>{label}</label><input className="input" id={id} name={id} {...props} /></div>
  );
  if (review) return <ReviewTasks review={review} members={members} am={am} agencyMe={meId} onDone={() => router.push(review.next)} />;
  return (
    <form onSubmit={submit} className="panel new-client" style={{ gap: 18 }}>
      <h2>Business</h2>
      <div className="row">{f("name", "Business name", { required: true, defaultValue: defaults?.name })}{f("website", "Website", { placeholder: "bloomfloralstudio.com" })}</div>
      <div className="row top">
        <div className="field"><label htmlFor="account_manager">Account manager</label>
          <select className="sel" id="account_manager" name="account_manager" required value={am} onChange={(e) => setAm(e.target.value)}>
            <option value="" disabled>Choose one</option>
            {members.filter((m) => m.role !== "creator").map((m) => (
              <option key={m.user_id} value={m.user_id}>{m.display_name} · {ROLE_NAMES[m.role ?? ""]}</option>
            ))}
          </select>
          <span className="note">The client sees this person in their portal.</span></div>
        {f("start_date", "Start date", { type: "date" })}
      </div>
      <div className="field"><label htmlFor="services">Services</label>
        <ServicesPicker id="services" />
        <span className="note">Social clients get health scorecards and Daily engagement.</span></div>

      <fieldset className="checks">
        <legend>Questionnaires to send</legend>
        {FORMS.map((q) => (
          <label key={q.id}><input type="checkbox" name="questionnaires" value={q.id} defaultChecked={q.id === "social"} /> {q.title}</label>
        ))}
        <p className="note">They fill these out in their portal during onboarding. You can send another one from their page any time.</p>
      </fieldset>

      <fieldset className="checks">
        <legend>Anyone else from the team on this account?</legend>
        {others.map((m) => (
          <label key={m.user_id}><input type="checkbox" name="team" value={m.user_id} /> {m.display_name} · {ROLE_NAMES[m.role ?? ""]}</label>
        ))}
        {!others.length && <p className="note">No one else to add yet. Admins can already see every account.</p>}
      </fieldset>

      <SourcePicker members={members} />

      <h2>Main contact</h2>
      <div className="row">{f("contact_name", "Name", { required: sendNow, defaultValue: defaults?.contactName })}{f("contact_email", "Email", { type: "email", required: sendNow, defaultValue: defaults?.contactEmail })}</div>
      <label className="row" style={{ alignItems: "center", gap: 8 }}>
        <input type="checkbox" name="send_invite" checked={sendNow} onChange={(e) => setSendNow(e.target.checked)} /> Send them the portal invite now
      </label>
      <p className="note">{sendNow
        ? "They get an email invite to create their portal password. They can add one more person themselves."
        : "Their portal gets set up without emailing them. Send the invite from their page when you're ready."}</p>

      <h2>Connections</h2>
      <p className="note">These power the automations. If one isn&apos;t ready yet, tick Set up later and the account manager gets a task for it.</p>
      <Connect id="drive" label="Google Drive folder" hint={autoDrive
        ? "Leave this empty and their folder is made for you in your Clients folder, with everything inside. Or paste a folder you already made."
        : "Open their folder in Drive and copy the link from the address bar."} later={!!later.drive} setLater={set("drive")}>
        <input className="input" name="drive_folder" aria-label="Google Drive folder link" placeholder="https://drive.google.com/drive/folders/…" />
      </Connect>
      <Connect id="slack" label="Slack channel" hint="In Slack, right-click the client's channel, choose Copy link, and paste it here. Invite the portal app to the channel too." later={!!later.slack} setLater={set("slack")}>
        <input className="input" name="slack_channel" aria-label="Slack channel link" placeholder="https://yourworkspace.slack.com/archives/C0…" />
      </Connect>
      <Connect id="rella" label="Rella space" hint="The link to this client's space in Rella." later={!!later.rella} setLater={set("rella")}>
        <input className="input" name="rella" aria-label="Rella space link" placeholder="https://…" />
      </Connect>
      <Connect id="dubsado" label="Contract (Dubsado)" hint="The contract link shows as the client's Open contract button. When they sign, Zapier sends their email to the portal and the step checks off." later={!!later.dubsado} setLater={set("dubsado")}>
        <div className="row">
          <input className="input" name="dubsado_email" type="email" defaultValue={defaults?.contactEmail} aria-label="Client's email in Dubsado" placeholder="Client's email in Dubsado (defaults to the main contact)" style={{ flex: 1, minWidth: 220 }} />
          <input className="input" name="dubsado_project" aria-label="Contract link" placeholder="Contract link" style={{ flex: 1, minWidth: 220 }} />
        </div>
      </Connect>

      <h2>Project brief <span className="note" style={{ fontSize: ".9rem" }}>optional · internal</span></h2>
      <p className="note">Already have a brief? Add it here and it&apos;s saved to their Project briefs, which only your team sees.</p>
      <div className="row top">
        {f("brief_title", "Brief name", { placeholder: "Project brief" })}
        {f("brief_url", "Link", { type: "url", placeholder: "https://docs.google.com/…" })}
      </div>
      <div className="field"><label htmlFor="brief_file">Or upload a file</label><input className="input" id="brief_file" name="brief_file" type="file" /></div>

      <p className="note">
        Every new client automatically gets your onboarding checklist and the questionnaires you pick in their portal, plus your new-client
        tasks for the team (see Settings).
      </p>
      {state.error && <p className="error">{state.error}</p>}
      <div><button className="btn" disabled={pending}>{pending ? "Creating…" : sendNow ? "Create client and send invite" : "Create client"}</button></div>
    </form>
  );
}

/** First click asks, second click does it. */
export function ConfirmButton({ label, confirmLabel }: { label: string; confirmLabel: string }) {
  const [armed, setArmed] = useState(false);
  return armed ? (
    <button className="btn sm warm">{confirmLabel}</button>
  ) : (
    <button type="button" className="btn sm line" onClick={() => setArmed(true)}>{label}</button>
  );
}

export function InviteTeammateForm({ clients }: { clients: Opt[] }) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState("account_manager");
  const [state, action, pending] = useActionState(inviteTeammate, {});
  // Close the pop-up once it worked; the confirmation shows on the page.
  useEffect(() => { if (state.ok) setOpen(false); }, [state]);
  const trigger = (
    <div style={{ display: "grid", gap: 10 }}>
      {state.ok && <p className="flash">{state.ok}</p>}
      <div><button className="btn sm" onClick={() => setOpen(true)}>Invite teammate</button></div>
    </div>
  );
  return (
    <>
      {trigger}
      {open && (
        <Modal title="Invite a teammate" onClose={() => setOpen(false)}>
          <form action={action} className="panel">
            <h2>Invite a teammate</h2>
            <div className="row">
              <div className="field"><label htmlFor="inv-name">Name</label><input className="input" id="inv-name" name="name" required /></div>
              <div className="field"><label htmlFor="inv-email">Email</label><input className="input" id="inv-email" name="email" type="email" required /></div>
            </div>
            <div className="row">
              <div className="field"><label htmlFor="inv-title">Job title (optional)</label><input className="input" id="inv-title" name="title" placeholder="Content creator" /></div>
              <div className="field"><label htmlFor="inv-role">Role</label>
                <select className="sel" id="inv-role" name="role" value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="account_manager">Account manager</option>
                  <option value="creator">Creator</option>
                  <option value="admin">Admin</option>
                </select></div>
            </div>
            {role === "admin" ? (
              <p className="note">Admins automatically get every client.</p>
            ) : (
              <fieldset className="checks">
                <legend>Which client portals?</legend>
                {clients.map((c) => (
                  <label key={c.id}><input type="checkbox" name="clients" value={c.id} /> {c.name}</label>
                ))}
                {!clients.length && <p className="note">No clients yet. You can add them to clients later.</p>}
              </fieldset>
            )}
            {state.error && <p className="error">{state.error}</p>}
            {state.ok && <p className="flash">{state.ok}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Sending…" : "Send invite"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Close</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** "Edit details" on a client's page: the business name, links and accounts, in a pop-up. Admins only. */
export function EditClientInfo({ client }: { client: Parameters<typeof ClientInfoForm>[0]["client"] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn sm line" onClick={() => setOpen(true)}>Edit details</button>
      {open && (
        <Modal title={`Edit ${client.name}`} onClose={() => setOpen(false)} wide>
          <ClientInfoForm client={client} onSaved={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}

export function ClientInfoForm({ client, onSaved }: {
  client: {
    id: string; name: string; slack_channel_id: string | null; drive_folder_id: string | null; rella_space_url: string | null;
    dubsado_email: string | null; dubsado_project_url: string | null; website: string | null; start_date: string | null;
    services?: string[] | null;
  };
  /** In a pop-up: close once it's saved. */
  onSaved?: () => void;
}) {
  const [state, action, pending] = useActionState(updateClientInfo, {});
  useEffect(() => { if (state.ok) onSaved?.(); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const f = (id: string, label: string, value: string | null, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={`ci-${id}`}>{label}</label><input className="input" id={`ci-${id}`} name={id} defaultValue={value ?? ""} {...props} /></div>
  );
  return (
    <form action={action} style={{ display: "grid", gap: 12 }}>
      <input type="hidden" name="client" value={client.id} />
      {f("name", "Business name", client.name, { required: true })}
      <div className="row">{f("website", "Website", client.website)}{f("start_date", "Start date", client.start_date, { type: "date" })}</div>
      <div className="field"><label htmlFor="ci-services">Services</label>
        <ServicesPicker id="ci-services" initial={client.services ?? []} />
        <span className="note">Social clients get health scorecards and Daily engagement. Saving sets health tracking to match.</span></div>
      {f("drive_folder", "Google Drive folder link", client.drive_folder_id ? `https://drive.google.com/drive/folders/${client.drive_folder_id}` : "")}
      {f("slack_channel", "Slack channel link or ID", client.slack_channel_id)}
      {f("rella", "Rella space link", client.rella_space_url)}
      <div className="row">{f("dubsado_email", "Client's email in Dubsado", client.dubsado_email, { type: "email" })}{f("dubsado_project", "Contract link", client.dubsado_project_url)}</div>
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="flash">{state.ok}</p>}
      <div><button className="btn sm" disabled={pending}>Save changes</button></div>
    </form>
  );
}

/** A button in a card's heading that opens a form in a pop-up. */
export function PopupButton({ label, title, children, primary = false }: { label: string; title: string; children: React.ReactNode; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`btn sm ${primary ? "" : "line"}`} onClick={() => setOpen(true)}>{label}</button>
      {open && <Modal title={title} onClose={() => setOpen(false)}>{children}</Modal>}
    </>
  );
}

/** Delete client, as a button: the type-their-name confirmation opens in a pop-up. */
export function DeleteClientButton({ clientId, name }: { clientId: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn sm line" style={{ color: "var(--crit)" }} onClick={() => setOpen(true)}>Delete client</button>
      {open && (
        <Modal title={`Delete ${name}?`} onClose={() => setOpen(false)}>
          <DeleteClientForm clientId={clientId} name={name} />
        </Modal>
      )}
    </>
  );
}

export function DeleteClientForm({ clientId, name }: { clientId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(deleteClient, {});
  if (!open) return <div><button className="btn sm line" onClick={() => setOpen(true)}>Delete client</button></div>;
  return (
    <form action={action} style={{ display: "grid", gap: 10 }}>
      <input type="hidden" name="client" value={clientId} />
      <p className="error">This permanently deletes {name}&apos;s portal, files, messages and history. It can&apos;t be undone.</p>
      <div className="field"><label htmlFor="del-confirm">Type {name} to confirm</label><input className="input" id="del-confirm" name="confirm" autoComplete="off" /></div>
      {state.error && <p className="error">{state.error}</p>}
      <div className="row">
        <button className="btn sm warm" disabled={pending}>Delete permanently</button>
        <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** Today on this computer, yyyy-mm-dd (for coloring the due date). */
const todayKey = () => new Date().toLocaleDateString("en-CA");

export function EditTaskForm({ task, clients, people, readOnly, closeOnSave = false }: {
  task: { id: string; title: string; status: string; note: string; client: string; assignee: string; due: string; repeat?: string | null };
  clients: Opt[];
  people: TaskPeople;
  readOnly: boolean;
  /** In the task pop-up: close it after saving and refresh the page behind. */
  closeOnSave?: boolean;
}) {
  const [client, setClient] = useState(task.client);
  const [assignee, setAssignee] = useState(task.assignee);
  const [due, setDue] = useState(task.due);
  const [note, setNote] = useState(task.note);
  const noteLinks = [...new Map(findLinks(note).filter((p) => p.href).map((p) => [p.href, p])).values()];
  // Done is the Mark Complete button; the dropdown covers the rest.
  const [status, setStatus] = useState(task.status === "done" ? "done" : task.status);
  const [state, action, pending] = useActionState(updateTask, {});
  const router = useRouter();
  useEffect(() => {
    if (closeOnSave && state.ok) {
      router.back();
      router.refresh();
    }
  }, [state, closeOnSave, router]);
  // Changes save on their own when the task closes (click outside, ×, Esc) or the page is left.
  const formRef = useRef<HTMLFormElement>(null);
  const dirty = useRef(false);
  const submitted = useRef(false);
  useEffect(() => {
    if (readOnly) return;
    const form = formRef.current;
    if (!form) return;
    const flush = () => {
      if (!dirty.current || submitted.current) return;
      const data = new FormData(form);
      if (!String(data.get("title") ?? "").trim()) return;
      dirty.current = false;
      void updateTask({}, data).then(() => router.refresh());
    };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [readOnly, router]);
  const team = people.team.filter((m) => !client || m.role === "admin" || people.onClient[client]?.includes(m.user_id));
  const contacts = client ? people.contacts[client] ?? [] : [];
  const clientName = clients.find((c) => c.id === client)?.name;
  const forClient = assignee.startsWith("client:");

  const shownStatus = forClient ? "waiting" : status;
  const dueLabel = due ? new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) : null;

  return (
    <form action={action} className="tdet" ref={formRef}
      onChange={() => { dirty.current = true; }} onInput={() => { dirty.current = true; }}
      onSubmit={() => { submitted.current = true; dirty.current = false; }}>
      <input type="hidden" name="id" value={task.id} />
      <input type="hidden" name="status" value={shownStatus} />
      <fieldset disabled={readOnly} className="tdet-fields">
        <label className="sr-only" htmlFor="e-title">Task</label>
        <input className="tdet-title" id="e-title" name="title" defaultValue={task.title} required />

        <div className="tdet-row">
          <label htmlFor="e-who">Assignee</label>
          <div className="tdet-val">
            <select className="sel tdet-plain" id="e-who" name="assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              {contacts.length > 0 && (
                <optgroup label={clientName}>
                  {contacts.length > 1 && <option value="client:all">Everyone at {clientName} (client)</option>}
                  {contacts.map((c) => <option key={c.user_id} value={`client:${c.user_id}`}>{c.display_name} (client)</option>)}
                </optgroup>
              )}
              <optgroup label="Team">
                {team.map((m) => <option key={m.user_id} value={`team:${m.user_id}`}>{m.display_name}{m.user_id === people.me ? " (me)" : ""}</option>)}
              </optgroup>
            </select>
            <label className="sr-only" htmlFor="e-status">Status</label>
            <select className={`sel tdet-section st-${shownStatus}`} id="e-status" value={shownStatus} disabled={forClient} onChange={(e) => setStatus(e.target.value)}
              title={forClient ? "Tasks assigned to the client are always waiting on them." : "Status"}>
              <option value="todo">To Do</option>
              <option value="doing">In Progress</option>
              <option value="waiting">Waiting On Client</option>
              {shownStatus === "done" && <option value="done">Done</option>}
            </select>
          </div>
        </div>

        <div className="tdet-row">
          <label htmlFor="e-due">Due date</label>
          <div className={`tdet-val tdet-due ${due && due < todayKey() ? "late" : due === todayKey() ? "soon" : ""}`}>
            <span className="tdet-cal" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>
            </span>
            <input className="tdet-plain tdet-date" id="e-due" name="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-describedby="e-due-said" />
            <span id="e-due-said" className="sr-only">{dueLabel ?? "No due date"}</span>
            {due && !readOnly && <button type="button" className="tdet-x" aria-label="Remove the due date" onClick={() => { dirty.current = true; setDue(""); }}>×</button>}
          </div>
        </div>

        <div className="tdet-row">
          <label htmlFor="e-client">Client</label>
          <div className="tdet-val">
            <select className="sel tdet-plain" id="e-client" name="client" value={client}
              onChange={(e) => { setClient(e.target.value); if (assignee.startsWith("client:")) setAssignee(`team:${people.me}`); }}>
              <option value="">No client</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </div>

        {!forClient && (
          <div className="tdet-row">
            <label htmlFor="e-repeat">Repeats</label>
            <div className="tdet-val">
              <select className="sel tdet-plain" id="e-repeat" name="repeat" defaultValue={task.repeat ?? ""}>
                <option value="">Doesn&apos;t repeat</option>
                {REPEATS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
            </div>
          </div>
        )}

        <div className="tdet-desc">
          <label htmlFor="e-note">Description</label>
          <textarea className="input" id="e-note" name="note" defaultValue={task.note} onChange={(e) => setNote(e.target.value)}
            placeholder="Details, links, anything the assignee needs" />
          {noteLinks.length > 0 && (
            <ul className="tdet-links" aria-label="Links in the description">
              {noteLinks.map((l) => <li key={l.href}><a href={l.href} target="_blank" rel="noopener noreferrer" className="autolink">↗ {l.text}</a></li>)}
            </ul>
          )}
        </div>
      </fieldset>
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="flash">{state.ok}</p>}
      {!readOnly && (closeOnSave
        ? <p className="note tdet-autosave">Changes save on their own when you close this.</p>
        : <div><button className="btn" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button></div>)}
    </form>
  );
}

/** Fix a sent calendar's month or link. The approval deadline doesn't change. */
export function EditCalendar({ id, month, url }: { id: string; month: string; url: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(editCalendar, {});
  useEffect(() => { if (state.ok) setOpen(false); }, [state]);
  return (
    <>
      <button type="button" className="linkbtn note" onClick={() => setOpen(true)}>Edit</button>
      {open && (
        <Modal title="Edit content calendar" onClose={() => setOpen(false)}>
          <form action={action} className="panel" style={{ gap: 10 }}>
            <input type="hidden" name="id" value={id} />
            <div className="row">
              <div className="field"><label htmlFor={`ec-m-${id}`}>Month</label><input className="input" id={`ec-m-${id}`} name="month" type="month" defaultValue={month} required /></div>
              <div className="field" style={{ flex: 2 }}><label htmlFor={`ec-u-${id}`}>Rella link</label><input className="input" id={`ec-u-${id}`} name="url" defaultValue={url} required /></div>
            </div>
            {state.error && <p className="error">{state.error}</p>}
            {state.ok && <p className="flash">{state.ok}</p>}
            <div className="row"><button className="btn sm" disabled={pending}>Save</button><button type="button" className="btn sm line" onClick={() => setOpen(false)}>Close</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function TeammateRow({ member, isMe, onSaved }: {
  member: { user_id: string; display_name: string; title: string | null; role: string; email: string };
  isMe: boolean;
  onSaved?: () => void;
}) {
  const [state, action, pending] = useActionState(updateTeammate, {});
  useEffect(() => { if (state.ok) onSaved?.(); }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const id = member.user_id;
  return (
    <form action={action} className="teammate">
      <input type="hidden" name="user" value={id} />
      <div className="field"><label htmlFor={`tm-n-${id}`}>Name{isMe ? " (you)" : ""}</label><input className="input" id={`tm-n-${id}`} name="name" defaultValue={member.display_name} required /></div>
      <div className="field"><label htmlFor={`tm-t-${id}`}>Job title</label><input className="input" id={`tm-t-${id}`} name="title" defaultValue={member.title ?? ""} placeholder="Director of Ops" /></div>
      <div className="field"><label htmlFor={`tm-r-${id}`}>Role</label>
        <select className="sel" id={`tm-r-${id}`} name="role" defaultValue={member.role}>
          <option value="admin">Admin</option><option value="account_manager">Account manager</option><option value="creator">Creator</option>
        </select></div>
      <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      {state.error && <p className="error" style={{ gridColumn: "1 / -1" }}>{state.error}</p>}
      {state.ok && <p className="flash" style={{ gridColumn: "1 / -1" }}>{state.ok}</p>}
    </form>
  );
}

export function NewClientTasksEditor({ tasks }: { tasks: { title: string; days?: number; assignee?: string }[] }) {
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState(tasks.map((t, i) => ({ key: i, ...t })));
  const [state, action, pending] = useActionState(saveNewClientTasks, {});
  if (!editing) {
    return (
      <div style={{ display: "grid", gap: 10 }}>
        {state.ok && <p className="flash">{state.ok}</p>}
        <ul className="list">
          {tasks.map((t, i) => (
            <li key={i}>{t.title}<span className="r note">Day {t.days ?? 0}</span></li>
          ))}
        </ul>
        <div><button type="button" className="btn sm line" onClick={() => setEditing(true)}>Edit list</button></div>
      </div>
    );
  }
  return (
    <form action={async (f) => { action(f); setEditing(false); }} style={{ display: "grid", gap: 10 }}>
      {rows.map((r, i) => (
        <div className="task-row" key={r.key}>
          <div className="field"><label htmlFor={`nct-d-${r.key}`}>Day</label><input className="input" id={`nct-d-${r.key}`} name="days" type="number" min={0} defaultValue={r.days ?? 0} /></div>
          <div className="field"><label htmlFor={`nct-t-${r.key}`}>Task</label><input className="input" id={`nct-t-${r.key}`} name="title" defaultValue={r.title} /></div>
          <div className="field"><label htmlFor={`nct-a-${r.key}`}>Goes to</label>
            <select className="sel" id={`nct-a-${r.key}`} name="assignee" defaultValue={r.assignee ?? "account_manager"}>
              <option value="account_manager">Account manager</option><option value="me">Admin who adds the client</option>
            </select></div>
          <button type="button" className="btn sm line" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn sm line" onClick={() => setRows([...rows, { key: Date.now(), title: "", days: 0, assignee: "account_manager" }])}>Add a task</button>
        <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save list"}</button>
        <button type="button" className="btn sm line" onClick={() => setEditing(false)}>Cancel</button>
      </div>
      {state.error && <p className="error">{state.error}</p>}
      {state.ok && <p className="flash">{state.ok}</p>}
    </form>
  );
}

/** Settings: the website or branding project timeline (days from the project's start). */
export function ProjectTasksEditor({ project, label, tasks }: { project: string; label: string; tasks: TemplateTask[] }) {
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState(tasks.map((t, i) => ({ key: i, ...t })));
  const [state, action, pending] = useActionState(saveProjectTasks, {});
  if (!editing) {
    return (
      <div style={{ display: "grid", gap: 10 }}>
        {state.ok && <p className="flash">{state.ok}</p>}
        <ul className="list">
          {tasks.map((t, i) => <li key={i}>{t.title}<span className="r note">Day {t.days ?? 0}</span></li>)}
          {!tasks.length && <li className="note">No tasks yet.</li>}
        </ul>
        <div><button type="button" className="btn sm line" onClick={() => setEditing(true)}>Edit {label.toLowerCase()} timeline</button></div>
      </div>
    );
  }
  return (
    <form action={async (f) => { action(f); setEditing(false); }} style={{ display: "grid", gap: 10 }}>
      <input type="hidden" name="project" value={project} />
      {rows.map((r, i) => (
        <div className="task-row project-row" key={r.key}>
          <div className="field"><label htmlFor={`pt-d-${project}-${r.key}`}>Day</label><input className="input" id={`pt-d-${project}-${r.key}`} name="days" type="number" min={0} max={365} defaultValue={r.days ?? 0} /></div>
          <div className="field"><label htmlFor={`pt-t-${project}-${r.key}`}>Task</label><input className="input" id={`pt-t-${project}-${r.key}`} name="title" defaultValue={r.title} /></div>
          <div className="field"><label htmlFor={`pt-a-${project}-${r.key}`}>Goes to</label>
            <select className="sel" id={`pt-a-${project}-${r.key}`} name="assignee" defaultValue={r.assignee ?? "account_manager"}>
              <option value="account_manager">Account manager</option><option value="me">Whoever starts the project</option>
            </select></div>
          <button type="button" className="btn sm line" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>
          <div className="field wide"><label htmlFor={`pt-n-${project}-${r.key}`}>What to do (optional)</label><input className="input" id={`pt-n-${project}-${r.key}`} name="note" defaultValue={r.note ?? ""} /></div>
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn sm line" onClick={() => setRows([...rows, { key: Date.now(), title: "", days: 0, assignee: "account_manager" }])}>Add a task</button>
        <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save timeline"}</button>
        <button type="button" className="btn sm line" onClick={() => setEditing(false)}>Cancel</button>
      </div>
      {state.error && <p className="error">{state.error}</p>}
    </form>
  );
}

/**
 * Client page: start a new project. Pick the service, the start date and how long it runs
 * (the timeline stretches to fit), look over every task and date, then post them to the team.
 */
export function StartProject({ clientId, templates, people, am, me }: {
  clientId: string;
  templates: Record<string, TemplateTask[]>;
  people: Opt[];
  am: string | null;
  me: string;
}) {
  const router = useRouter();
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  const [open, setOpen] = useState(false);
  const [project, setProject] = useState<ProjectId>("website");
  const [start, setStart] = useState(today);
  const [length, setLength] = useState(BASE_DAYS);
  const [lead, setLead] = useState(am ?? me);
  const plan = (p = project, s = start, l = length, who = lead) =>
    planProject(p, templates[p] ?? [], { start: s || today, length: l || BASE_DAYS, am: who, me }).map((t, i) => ({ ...t, key: i }));
  const [rows, setRows] = useState(plan);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, startTransition] = useTransition();
  // Changing the project, start, length or lead redraws the list from the timeline.
  const redo = (patch: { p?: ProjectId; s?: string; l?: number; who?: string }) => {
    const p = patch.p ?? project, s = patch.s ?? start, l = patch.l ?? length, who = patch.who ?? lead;
    setProject(p); setStart(s); setLength(l); setLead(who);
    setRows(plan(p, s, l, who));
  };
  const set = (key: number, patch: Partial<ProposedTask>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const end = rows.reduce((m, r) => (r.date > m ? r.date : m), start);
  const team = people.filter((m) => m.role !== "creator" || rows.some((r) => r.assignee_id === m.user_id));
  return (
    <>
      <div className="row" style={{ alignItems: "center" }}>
        <button type="button" className="btn sm line" onClick={() => { setRows(plan()); setOpen(true); }}>Start a new project</button>
        {msg.ok && <p className="flash" role="status" style={{ margin: 0 }}>{msg.ok}</p>}
      </div>
      {open && (
        <Modal title="Start a new project" onClose={() => setOpen(false)} wide>
          <div className="project-start" style={{ display: "grid", gap: 14 }}>
            <div className="project-setup">
              <div className="field"><label htmlFor="pj-service">Service</label>
                <select className="sel" id="pj-service" value={project} onChange={(e) => redo({ p: e.target.value as ProjectId })}>
                  {PROJECTS.map((p) => <option key={p.id} value={p.id}>{p.label}{templates[p.id]?.length ? "" : " (no timeline yet)"}</option>)}
                </select></div>
              <div className="field"><label htmlFor="pj-start">Start date</label>
                <input className="input" id="pj-start" type="date" value={start} onChange={(e) => e.target.value && redo({ s: e.target.value })} /></div>
              <div className="field"><label htmlFor="pj-length">Project length (days)</label>
                <input className="input" id="pj-length" type="number" min={7} max={365} value={length}
                  onChange={(e) => setLength(Number(e.target.value))} onBlur={() => redo({ l: Math.max(7, Math.min(365, length || BASE_DAYS)) })} /></div>
              <div className="field"><label htmlFor="pj-lead">Goes to</label>
                <select className="sel" id="pj-lead" value={lead} onChange={(e) => redo({ who: e.target.value })}>
                  {people.filter((m) => m.role !== "creator").map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}{m.user_id === am ? " (account manager)" : m.user_id === me ? " (you)" : ""}</option>)}
                </select></div>
            </div>
            <p className="note">
              {rows.length} tasks from {new Date(`${start}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })} to {new Date(`${end}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" })}.
              A bigger or smaller scope? Change the length and every date stretches to fit, or change any date below. Changing the settings above redraws the list.
            </p>
            <ul className="review-list project-list">
              {rows.map((r) => (
                <li key={r.key}>
                  <input className="input" aria-label="Task" value={r.title} title={r.note ?? undefined} onChange={(e) => set(r.key, { title: e.target.value })} />
                  <input className="input" type="date" aria-label="Due" value={r.date} onChange={(e) => set(r.key, { date: e.target.value })} />
                  <select className="sel" aria-label="Who" value={r.assignee_id} onChange={(e) => set(r.key, { assignee_id: e.target.value })}>
                    {team.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
                  </select>
                  <button type="button" className="linkbtn note" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} aria-label={`Remove ${r.title}`}>Remove</button>
                </li>
              ))}
              {!rows.length && <li className="note">{projectLabel(project)} has no timeline yet. Add tasks below, or set one up in Settings under Project tasks.</li>}
            </ul>
            <div><button type="button" className="btn sm line" onClick={() => setRows([...rows, { key: Date.now(), title: `${projectLabel(project)}: `, note: null, date: end, assignee_id: lead }])}>Add a task</button></div>
            {msg.error && <p className="error">{msg.error}</p>}
            <div className="row">
              <button type="button" className="btn" disabled={pending || !rows.length} onClick={() => startTransition(async () => {
                const res = await addProjectTasks(clientId, project, rows.map(({ title, note, date, assignee_id }) => ({ title, note, date, assignee_id })));
                setMsg(res);
                if (res.ok) { setOpen(false); router.refresh(); }
              })}>{pending ? "Adding…" : `Add ${rows.length} task${rows.length === 1 ? "" : "s"}`}</button>
              <button type="button" className="btn line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Copies text to the clipboard and says so. */
export function CopyButton({ text, label, done = "Copied" }: { text: string; label: string; done?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn sm line" onClick={async () => {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }}>
      {copied ? done : label}
    </button>
  );
}

export function ContractLinkForm({ clientId, url }: { clientId: string; url: string | null }) {
  const [state, action, pending] = useActionState(setContractLink, {});
  return (
    <form action={action} className="row">
      <input type="hidden" name="client" value={clientId} />
      <div className="field">
        <label htmlFor="contract-link">Contract link</label>
        <input className="input" id="contract-link" name="contract" defaultValue={url ?? ""} placeholder="Paste the contract link from Dubsado" />
      </div>
      <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      {state.error && <p className="error" style={{ flexBasis: "100%" }}>{state.error}</p>}
      {state.ok && <p className="flash" style={{ flexBasis: "100%" }}>{state.ok}</p>}
      {!state.ok && !state.error && <p className="note" style={{ flexBasis: "100%" }}>Shows as the client&apos;s Open contract button on their first step.</p>}
    </form>
  );
}

export function ClientLogoForm({ agencyId, clientId, logoUrl, heading }: { agencyId: string; clientId: string; logoUrl: string | null; heading?: string }) {
  const [url, setUrl] = useState(logoUrl);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [pending, startTransition] = useTransition();
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {heading ? (
        <div className="card-head">
          <h2>{heading}</h2>
      <div className="row" style={{ alignItems: "center", flexWrap: "nowrap" }}>
        <label className="btn sm line" htmlFor={`logo-${clientId}`}>{pending ? "Uploading…" : url ? "Replace logo" : "Upload logo"}</label>
        <input id={`logo-${clientId}`} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > 5 * 1024 * 1024) return setMsg({ error: "Use an image under 5 MB." });
          startTransition(async () => {
            const path = `${agencyId}/${clientId}/logo-${Date.now()}.${file.name.split(".").pop()?.toLowerCase() ?? "png"}`;
            const { error } = await createClient().storage.from("logos").upload(path, file, { contentType: file.type });
            if (error) return setMsg({ error: "The logo didn't upload. Try again." });
            const res = await setClientLogo({ clientId, path });
            setMsg(res);
            if (res.ok) setUrl(URL.createObjectURL(file));
          });
        }} />
        {url && (
          <button type="button" className="linkbtn note" onClick={() => startTransition(async () => {
            const res = await setClientLogo({ clientId, path: null });
            setMsg(res);
            if (res.ok) setUrl(null);
          })}>Remove</button>
        )}
      </div>
        </div>
      ) : null}
      <div className="logo-box">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt="Client logo" /> : <span className="note">No logo yet</span>}
      </div>
      {!heading && (
      <div className="row" style={{ alignItems: "center" }}>
        <label className="btn sm line" htmlFor={`logo-${clientId}`}>{pending ? "Uploading…" : url ? "Replace logo" : "Upload logo"}</label>
        <input id={`logo-${clientId}`} type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > 5 * 1024 * 1024) return setMsg({ error: "Use an image under 5 MB." });
          startTransition(async () => {
            const path = `${agencyId}/${clientId}/logo-${Date.now()}.${file.name.split(".").pop()?.toLowerCase() ?? "png"}`;
            const { error } = await createClient().storage.from("logos").upload(path, file, { contentType: file.type });
            if (error) return setMsg({ error: "The logo didn't upload. Try again." });
            const res = await setClientLogo({ clientId, path });
            setMsg(res);
            if (res.ok) setUrl(URL.createObjectURL(file));
          });
        }} />
        {url && (
          <button type="button" className="linkbtn note" onClick={() => startTransition(async () => {
            const res = await setClientLogo({ clientId, path: null });
            setMsg(res);
            if (res.ok) setUrl(null);
          })}>Remove</button>
        )}
      </div>
      )}
      {msg.error && <p className="error">{msg.error}</p>}
      {msg.ok && <p className="flash">{msg.ok}</p>}
      <p className="note">PNG, JPG, SVG or WebP. It shows at the top right of their portal.</p>
    </div>
  );
}

/** "+ Add teammate" on a client's page: pick someone on the team, or invite someone new. */
export function AddTeammate({ clientId, clientName, existing }: {
  clientId: string;
  clientName: string;
  existing: { user_id: string; display_name: string; role: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"existing" | "new">(existing.length ? "existing" : "new");
  const [state, action, pending] = useActionState(inviteTeammate, {});
  // Close the pop-up once it worked; the confirmation shows on the page.
  useEffect(() => { if (state.ok) setOpen(false); }, [state]);
  const [adding, startAdding] = useTransition();
  const router = useRouter();

  const trigger = (
    <div style={{ display: "grid", gap: 8 }}>
      {state.ok && <p className="flash">{state.ok} They&apos;re on {clientName}&apos;s team.</p>}
      <div><button type="button" className="btn sm" onClick={() => setOpen(true)}>＋ Add teammate</button></div>
    </div>
  );
  return (
    <>
      {trigger}
      {open && (
        <Modal title={`Add a teammate to ${clientName}`} onClose={() => setOpen(false)}>
          <div className="panel" style={{ gap: 12, background: "var(--bg)" }}>
            <div className="tabs" role="tablist" style={{ margin: 0 }}>
              {existing.length > 0 && <button type="button" role="tab" aria-selected={mode === "existing"} onClick={() => setMode("existing")}>Someone on the team</button>}
              <button type="button" role="tab" aria-selected={mode === "new"} onClick={() => setMode("new")}>Invite someone new</button>
            </div>
            {mode === "existing" ? (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  startAdding(async () => {
                    await addToClient(data);
                    setOpen(false);
                    router.refresh();
                  });
                }}
              >
                <input type="hidden" name="client" value={clientId} />
                <div className="field">
                  <label htmlFor={`at-${clientId}`}>Teammate</label>
                  <select className="sel" id={`at-${clientId}`} name="user">
                    {existing.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name} · {ROLE_NAMES[m.role] ?? m.role}</option>)}
                  </select>
                </div>
                <button className="btn sm" disabled={adding}>{adding ? "Adding…" : "Add to this account"}</button>
              </form>
            ) : (
              <form action={action} style={{ display: "grid", gap: 10 }}>
                <input type="hidden" name="clients" value={clientId} />
                <div className="row">
                  <div className="field"><label htmlFor={`ic-name-${clientId}`}>Name</label><input className="input" id={`ic-name-${clientId}`} name="name" required /></div>
                  <div className="field"><label htmlFor={`ic-email-${clientId}`}>Email</label><input className="input" id={`ic-email-${clientId}`} name="email" type="email" required /></div>
                  <div className="field"><label htmlFor={`ic-role-${clientId}`}>Role</label>
                    <select className="sel" id={`ic-role-${clientId}`} name="role" defaultValue="account_manager">
                      <option value="account_manager">Account manager</option>
                      <option value="creator">Creator</option>
                    </select></div>
                </div>
                {state.error && <p className="error">{state.error}</p>}
                {state.ok && <p className="flash">{state.ok} They&apos;re on {clientName}&apos;s team.</p>}
                <div><button className="btn sm" disabled={pending}>{pending ? "Sending…" : "Send invite"}</button></div>
              </form>
            )}
            <div><button type="button" className="linkbtn note" onClick={() => setOpen(false)}>Close</button></div>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Change the name a client contact goes by in their portal. */
export function EditContactName({ clientId, userId, name }: { clientId: string; userId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(renameClientContact, {});
  useEffect(() => { if (state.ok) setOpen(false); }, [state]);
  return (
    <>
      <button type="button" className="linkbtn note" onClick={() => setOpen(true)}>Edit name</button>
      {open && (
        <Modal title="Edit their name" onClose={() => setOpen(false)}>
          <form action={action} style={{ display: "grid", gap: 12 }}>
            <input type="hidden" name="client" value={clientId} />
            <input type="hidden" name="user" value={userId} />
            <div className="field"><label htmlFor={`cn-${userId}`}>Name</label>
              <input className="input" id={`cn-${userId}`} name="name" defaultValue={name} required /></div>
            <p className="note">This is the name they&apos;re greeted by and shown as in their portal. Their sign-in email stays the same.</p>
            {state.error && <p className="error">{state.error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function AddClientContact({ clientId, full = false }: { clientId: string; full?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ error?: string; ok?: string }>({});
  const [pending, startTransition] = useTransition();
  // Stays on the page when the seats fill up, so the pop-up can close itself once the invite is sent.
  const send = (f: FormData) => startTransition(async () => {
    const res = await addClientContact({}, f);
    setState(res);
    if (res.ok) { setOpen(false); router.refresh(); }
  });
  return (
    <>
      <div style={{ display: "grid", gap: 8 }}>
        {state.ok && <p className="flash">{state.ok}</p>}
        {full ? <p className="note">2 of 2 client seats used.</p>
          : <div><button type="button" className="btn sm line" onClick={() => { setState({}); setOpen(true); }}>Add a person to their portal</button></div>}
      </div>
      {open && (
        <Modal title="Add a person to their portal" onClose={() => setOpen(false)}>
          <form action={send} style={{ display: "grid", gap: 10 }}>
            <input type="hidden" name="client" value={clientId} />
            <div className="row">
              <div className="field"><label htmlFor={`cc-name-${clientId}`}>Name</label><input className="input" id={`cc-name-${clientId}`} name="name" required /></div>
              <div className="field"><label htmlFor={`cc-email-${clientId}`}>Email</label><input className="input" id={`cc-email-${clientId}`} name="email" type="email" required /></div>
            </div>
            {state.error && <p className="error">{state.error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Sending…" : "Send invite"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Close</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** Your own circle in the sidebar: click it to add or change your photo. */
export function MyPhoto({ userId, name, path }: { userId: string; name: string; path: string | null }) {
  const [current, setCurrent] = useState(path);
  const [picked, setPicked] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const url = current?.startsWith("blob:") ? current : avatarUrl(current);
  return (
    <div style={{ display: "grid", gap: 4, justifyItems: "start" }}>
      <label className="photo-btn" htmlFor="my-photo" title={current ? "Change your photo" : "Add your photo"}>
        <span className="av" style={{ background: "var(--hi)", color: "var(--primary)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url ? <img src={url} alt="" /> : name[0]}
        </span>
        <span className="av-edit" aria-hidden="true">{current ? "Change" : "Add"}</span>
      </label>
      <input id="my-photo" type="file" accept="image/*" hidden aria-label="Your photo" onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        setError(null);
        if (file) setPicked(file);
      }} />
      {picked && (
        <PhotoCropper
          file={picked}
          saving={pending}
          onCancel={() => setPicked(null)}
          onSave={(blob) => startTransition(async () => {
            const filePath = `${userId}/photo-${Date.now()}.jpg`;
            const { error: upErr } = await createClient().storage.from("avatars").upload(filePath, blob, { contentType: "image/jpeg" });
            if (upErr) return setError("Your photo didn't upload. Try again.");
            const res = await setMyPhoto(filePath);
            if (res.error) return setError(res.error);
            setCurrent(URL.createObjectURL(blob));
            setPicked(null);
          })}
        />
      )}
      {error && <p className="error" style={{ fontSize: ".75rem" }}>{error}</p>}
    </div>
  );
}

/** Settings: how Drive copying is going. Files copy on their own. */
export function DriveSettings({ waiting, withoutFolder, clientsFolder }: { waiting: number; withoutFolder: number; clientsFolder: string | null }) {
  const [state, action, pending] = useActionState(setClientsFolder, {});
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <p className="note">
        Each client&apos;s Google Drive folder holds their onboarding questionnaire, Branding and Content (their uploads), Content Shoots (a folder
        per shoot with the plan you sent and model waivers) and Reports (Strategy and Analytics PDFs you add to their portal).
        {waiting ? ` ${waiting} older file${waiting === 1 ? " is" : "s are"} still being copied.` : ""}
      </p>
      <form action={action} className="row" style={{ alignItems: "flex-end" }}>
        <div className="field" style={{ flex: 1, minWidth: "min(100%, 320px)" }}>
          <label htmlFor="clients-folder">Clients folder</label>
          <input className="input" id="clients-folder" name="folder" defaultValue={clientsFolder ? `https://drive.google.com/drive/folders/${clientsFolder}` : ""} placeholder="https://drive.google.com/drive/folders/…" />
        </div>
        <button className="btn sm" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {state.error && <p className="error" style={{ flexBasis: "100%" }}>{state.error}</p>}
        {state.ok && <p className="flash" style={{ flexBasis: "100%" }}>{state.ok}</p>}
      </form>
      <p className="note">New clients get their own folder made in here when you add them without pasting a link. Existing clients aren&apos;t changed.</p>
      {withoutFolder > 0 && <p className="readonly">{withoutFolder} active client{withoutFolder === 1 ? " doesn't" : "s don't"} have a Drive folder link yet. Add it under Client info on their page and their files copy over automatically.</p>}
    </div>
  );
}

/** Clients page: "Add client" opens the new-client form in a pop-up. */
export function AddClientButton({ members, agencyId, meId, defaults, label = "Add client", autoDrive = false }: { members: Opt[]; agencyId: string; meId: string; defaults?: ClientDefaults; label?: string; autoDrive?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal title="Add a client" onClose={() => setOpen(false)} wide>
          <NewClientForm members={members} agencyId={agencyId} meId={meId} defaults={defaults} autoDrive={autoDrive} />
        </Modal>
      )}
    </>
  );
}

/** Client page: send them a questionnaire (or one they've had before, opened back up) and email the people picked. */
export function SendQuestionnaire({ clientId, contacts, sent }: {
  clientId: string;
  contacts: { user_id: string; display_name: string; email: string }[];
  /** The questionnaires they've been sent so far. */
  sent: string[];
}) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string>(FORMS.find((f) => !sent.includes(f.id))?.id ?? "social");
  const [state, action, pending] = useActionState(sendQuestionnaire, {});
  useEffect(() => { if (state.ok) setOpen(false); }, [state]);
  const again = sent.includes(pick);
  return (
    <>
      <div className="row" style={{ alignItems: "center" }}>
        <button type="button" className="btn sm line" onClick={() => setOpen(true)}>Send a questionnaire</button>
        {state.ok && <p className="flash" role="status" style={{ margin: 0 }}>{state.ok}</p>}
      </div>
      {open && (
        <Modal title="Send a questionnaire" onClose={() => setOpen(false)}>
          <form action={action} style={{ display: "grid", gap: 12 }}>
            <input type="hidden" name="client" value={clientId} />
            <fieldset className="checks">
              <legend>Which questionnaire?</legend>
              {FORMS.map((q) => (
                <label key={q.id}>
                  <input type="radio" name="form" value={q.id} checked={pick === q.id} onChange={() => setPick(q.id)} /> {q.title}
                  {sent.includes(q.id) && <span className="note"> · sent before</span>}
                </label>
              ))}
            </fieldset>
            <fieldset className="checks">
              <legend>Who should fill it out?</legend>
              {contacts.map((c) => (
                <label key={c.user_id}><input type="checkbox" name="contact" value={c.user_id} defaultChecked={contacts.length === 1} /> {c.display_name} · {c.email}</label>
              ))}
              {!contacts.length && <p className="note">No one has a portal login yet. It&apos;ll wait on their to-do list for when they sign in.</p>}
            </fieldset>
            {again && <>
              <label className="row" style={{ alignItems: "center", gap: 8 }}><input type="checkbox" name="fresh" /> Start fresh (clear their earlier answers)</label>
              <p className="note">Otherwise their answers stay filled in so they can update them.</p>
            </>}
            <p className="note">It goes on their to-do list and they get an email with a link.</p>
            <div className="field"><label htmlFor="rq-note">Note for them (optional)</label><textarea className="input" id="rq-note" name="note" style={{ minHeight: 60 }} placeholder="So excited to get started! Your answers help us plan." /></div>
            {state.error && <p className="error">{state.error}</p>}
            <div className="row">
              <button className="btn sm" disabled={pending}>{pending ? "Sending…" : "Send"}</button>
              <button type="button" className="btn sm line" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** Team page: each person's Edit button opens their details in a pop-up. */
export function EditTeammate({ member, isMe, removeAction, clients }: {
  member: { user_id: string; display_name: string; title: string | null; role: string; email: string };
  isMe: boolean;
  removeAction: (form: FormData) => Promise<void>;
  /** Every active client, and whether this person is on it or manages it. */
  clients: { id: string; name: string; on: boolean; manages: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  const [clientState, clientAction, savingClients] = useActionState(setTeammateClients, {});
  return (
    <>
      <button type="button" className="btn sm line" onClick={() => setOpen(true)}>Edit</button>
      {open && (
        <Modal title={isMe ? "Edit your details" : `Edit ${member.display_name}`} onClose={() => setOpen(false)}>
          <p className="note">{member.email}</p>
          <TeammateRow member={member} isMe={isMe} onSaved={() => setOpen(false)} />
          <form action={clientAction} className="tm-clients">
            <input type="hidden" name="user" value={member.user_id} />
            <h3>Clients</h3>
            {member.role === "admin" ? (
              <p className="note">Admins can open every client. Tick the ones where {isMe ? "you" : "they"} should show in the client&apos;s Members panel.</p>
            ) : (
              <p className="note">{isMe ? "You" : "They"} can only open the clients ticked here.</p>
            )}
            <div className="tm-client-list">
              {clients.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" name="client" value={c.id} defaultChecked={c.on || c.manages} disabled={c.manages} />
                  {c.manages && <input type="hidden" name="client" value={c.id} />}
                  <span>{c.name}</span>
                  {c.manages && <span className="pill info">Account manager</span>}
                </label>
              ))}
              {!clients.length && <p className="note">No active clients yet.</p>}
            </div>
            {clients.some((c) => c.manages) && <p className="note">To change an account manager, open that client&apos;s page.</p>}
            {clientState.error && <p className="error">{clientState.error}</p>}
            {clientState.ok && <p className="flash">{clientState.ok}</p>}
            <div><button className="btn sm" disabled={savingClients}>{savingClients ? "Saving…" : "Save clients"}</button></div>
          </form>
          {!isMe && (
            <form action={removeAction} style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
              <input type="hidden" name="user" value={member.user_id} />
              <ConfirmButton label="Remove from team" confirmLabel={`Remove ${member.display_name.split(" ")[0]} from the team?`} />
            </form>
          )}
        </Modal>
      )}
    </>
  );
}

/** After creating a client: look over the onboarding tasks, change anything, then post them. */
function ReviewTasks({ review, members, am, agencyMe, onDone }: {
  review: { clientId: string; tasks: (ProposedTask & { key: number })[] };
  members: Opt[];
  am: string;
  agencyMe: string;
  onDone: () => void;
}) {
  const [rows, setRows] = useState(review.tasks);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const people = members.filter((m) => m.role !== "creator");
  const set = (key: number, patch: Partial<ProposedTask>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  return (
    <div className="review-tasks">
      <div>
        <p className="flash" style={{ margin: 0 }}>Client created.</p>
        <h2 style={{ marginTop: 12 }}>Onboarding tasks</h2>
        <p className="note">These go on your team&apos;s board for this client. Change anything you&apos;d like first.</p>
      </div>
      <ul className="review-list">
        {rows.map((r) => (
          <li key={r.key}>
            <input className="input" aria-label="Task" value={r.title} onChange={(e) => set(r.key, { title: e.target.value })} />
            <input className="input" type="date" aria-label="Due" value={r.date} onChange={(e) => set(r.key, { date: e.target.value })} />
            <select className="sel" aria-label="Who" value={r.assignee_id} onChange={(e) => set(r.key, { assignee_id: e.target.value })}>
              {people.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}{m.user_id === am ? " (account manager)" : m.user_id === agencyMe ? " (you)" : ""}</option>)}
            </select>
            <button type="button" className="linkbtn note" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} aria-label={`Remove ${r.title}`}>Remove</button>
          </li>
        ))}
        {!rows.length && <li className="note">No onboarding tasks. Add one below, or skip.</li>}
      </ul>
      <div><button type="button" className="btn sm line" onClick={() => setRows([...rows, { key: Date.now(), title: "", note: null, date: today, assignee_id: am }])}>Add a task</button></div>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button type="button" className="btn" disabled={pending} onClick={() => startTransition(async () => {
          const r = await addReviewedTasks(review.clientId, rows.map((r) => ({ title: r.title, note: r.note, date: r.date, assignee_id: r.assignee_id })));
          if (r.error) return setError(r.error);
          onDone();
        })}>{pending ? "Adding…" : rows.length ? `Add ${rows.length} task${rows.length === 1 ? "" : "s"}` : "Continue"}</button>
        <button type="button" className="btn line" disabled={pending} onClick={onDone}>Skip, add none</button>
      </div>
    </div>
  );
}

/** A client set up without an invite: send it to the saved main contact in one click. */
export function SendSavedInvite({ clientId, name, email }: { clientId: string; name: string; email: string }) {
  const [state, action, pending] = useActionState(addClientContact, {});
  if (state.ok) return <p className="flash">{state.ok}</p>;
  return (
    <form action={action} className="saved-invite">
      <input type="hidden" name="client" value={clientId} />
      <input type="hidden" name="name" value={name} />
      <input type="hidden" name="email" value={email} />
      <p style={{ margin: 0 }}><b>Not invited yet.</b> <span className="note">{name} · {email}</span></p>
      <button className="btn sm" disabled={pending}>{pending ? "Sending…" : "Send portal invite"}</button>
      {state.error && <p className="error" style={{ flexBasis: "100%" }}>{state.error}</p>}
    </form>
  );
}

/** Someone hasn't joined their portal yet: email them a fresh invite link. */
export function ResendInviteButton({ clientId, userId }: { clientId: string; userId: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (msg) return <span className="note">{msg}</span>;
  return (
    <button type="button" className="btn sm line" disabled={pending}
      onClick={() => startTransition(async () => { const r = await resendClientInvite(clientId, userId); setMsg(r.ok ?? r.error ?? null); })}>
      {pending ? "Sending…" : "Resend invite"}
    </button>
  );
}

/** Email a fresh login link (sign-in page plus a set-a-new-password link) to a client contact or a teammate. */
export function SendLoginLinkButton({ clientId, userId }: { clientId?: string; userId: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (msg) return <span className="note">{msg}</span>;
  return (
    <button type="button" className="btn sm line" disabled={pending}
      onClick={() => startTransition(async () => {
        const r = clientId ? await sendClientLoginLink(clientId, userId) : await sendTeammateLoginLink(userId);
        setMsg(r.ok ?? r.error ?? null);
      })}>
      {pending ? "Sending…" : "Send login link"}
    </button>
  );
}

/** Client page: share their Google Drive folder with the people on their portal. */
export function DriveShareToggle({ clientId, shared, hasFolder }: { clientId: string; shared: boolean; hasFolder: boolean }) {
  const [on, setOn] = useState(shared);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [pending, startTransition] = useTransition();
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <label className="row" style={{ alignItems: "center", gap: 8 }}>
        <input type="checkbox" checked={on} disabled={pending || !hasFolder} onChange={(e) => {
          const next = e.target.checked;
          setOn(next);
          startTransition(async () => {
            const r = await setDriveShared(clientId, next);
            setMsg(r);
            if (r.error) setOn(!next);
          });
        }} />
        Share their Drive folder with them
      </label>
      <span className="note">{!hasFolder ? "Add their Drive folder link under Client info first." : pending ? "Updating Google Drive…" : on ? "They can open it from their portal and add files." : "Only your team can open it."}</span>
      {msg.error && <span className="error">{msg.error}</span>}
    </div>
  );
}

/** How the client came in, so whoever earns on it is set up in Pay & commission. */
const SOURCES = [
  { id: "none", label: "No one on the team", note: "They found us on their own, or it was your lead and you closed it" },
  { id: "referral", label: "A team member referred them", note: "Warm intro. You ran the call and closed" },
  { id: "setter", label: "A setter booked the call", note: "You ran the call and closed" },
  { id: "setter_closer", label: "A setter booked it and closed it", note: "One person did both" },
  { id: "closer", label: "A closer closed your lead", note: "Your lead, they ran the call and closed" },
] as const;

function SourcePicker({ members }: { members: Opt[] }) {
  const [source, setSource] = useState("");
  const who = source === "referral" ? "Who referred them?" : source === "closer" ? "Which closer?" : "Which setter?";
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <fieldset className="checks">
        <legend>Did anyone on the team bring them in?</legend>
      {SOURCES.map((s) => (
        <label key={s.id}><input type="radio" name="source" value={s.id} required checked={source === s.id} onChange={() => setSource(s.id)} /> {s.label} <span className="note">· {s.note}</span></label>
      ))}
      </fieldset>
      {source && source !== "none" && (
        <div className="field" style={{ maxWidth: 320 }}><label htmlFor="source_member">{who}</label>
          <select className="sel" id="source_member" name="source_member" required defaultValue="">
            <option value="" disabled>Choose…</option>
            {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.display_name}</option>)}
          </select></div>
      )}
      <p className="note">They&apos;re added to Who earns on each client in Pay &amp; commission, counting from the start date, and you get reminders to pay them.</p>
    </div>
  );
}
