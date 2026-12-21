import { Avatar } from "@/app/Avatar";
import { MenuToggle } from "../MenuToggle";
import Link from "next/link";
import { Logo } from "@/lib/brand";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import type { ClientUser } from "@/lib/types";
import { signOut } from "../login/actions";
import { PortalNav } from "./PortalNav";
import { Bell } from "../notifications/Bell";
import { loadNotifications } from "@/lib/notificationsList";
import { RailPeople } from "./PortalForms";
import { clientLogoUrl } from "@/lib/links";
import { openCount } from "./sections";
import { shootDates, timeLabel } from "@/lib/shoots";
import type { PortalBase } from "./context";

type TeamPerson = { user_id: string; display_name: string; title: string | null; role: string; avatar_path: string | null };

/** Three columns: page menu on the left, the page, and Members on the right. */
export async function PortalShell({ ctx, children }: { ctx: PortalBase; children: React.ReactNode }) {
  const supabase = await createClient();
  const [{ data: teamRows }, { data: people }, open] = await Promise.all([
    supabase.from("client_team").select("user_id, added_at").eq("client_id", ctx.client.id).order("added_at"),
    supabase.from("client_users").select("*").eq("client_id", ctx.client.id).order("created_at"),
    openCount(ctx),
  ]);
  const contacts = (people ?? []) as ClientUser[];
  // Team messages since this person last opened Messages.
  const readAt = (contacts.find((c) => c.user_id === ctx.userId) as (ClientUser & { messages_read_at?: string }) | undefined)?.messages_read_at;
  const { count: newMessages } = readAt
    ? await supabase.from("messages").select("id", { count: "exact", head: true }).eq("client_id", ctx.client.id).eq("author_kind", "team").gt("created_at", readAt)
    : { count: 0 };
  // Everyone the agency put on this account, account manager first.
  const teamIds = [...new Set([ctx.client.account_manager_id, ...(teamRows ?? []).map((t) => t.user_id)].filter(Boolean))] as string[];
  const { data: teamPeople } = teamIds.length
    ? await supabase.from("agency_members").select("user_id, display_name, title, role, avatar_path").in("user_id", teamIds)
    : { data: [] as TeamPerson[] };
  // Admins stay hidden from clients unless they're this client's account manager.
  const team = teamIds
    .map((id) => (teamPeople ?? []).find((p) => p.user_id === id))
    .filter((p): p is TeamPerson => !!p && (p.role !== "admin" || p.user_id === ctx.client.account_manager_id));
  // Their sign-in email, so clients can write to them directly.
  const admin = createAdminClient();
  const emails = new Map(await Promise.all(team.map(async (p) => [p.user_id, (await admin.auth.admin.getUserById(p.user_id)).data.user?.email ?? null] as const)));
  // Upcoming content shoots, for the Members panel.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.agency.timezone }).format(new Date());
  const { data: shoots } = await supabase.from("content_shoots").select("id, shoot_date, end_date, start_time, location")
    .eq("client_id", ctx.client.id).eq("status", "scheduled").or(`shoot_date.gte.${today},end_date.gte.${today}`).order("shoot_date").limit(3);
  const { count: galleries } = await supabase.from("content_shoots").select("id", { count: "exact", head: true })
    .eq("client_id", ctx.client.id).not("gallery_sent_at", "is", null);
  const notes = ctx.preview ? { userId: null, items: [] } : await loadNotifications();
  const me = contacts.find((c) => c.user_id === ctx.userId);
  const short = ctx.agency.brand.shortName ?? ctx.agency.name;

  return (
    <>
      {ctx.preview && (
        <div className="preview-bar sticky">
          <span><b>Preview:</b> this is exactly what {ctx.client.name} sees. Buttons are turned off here.</span>
          <Link className="btn sm" href={`/team/clients/${ctx.client.id}`}>Back to client page</Link>
        </div>
      )}
      {ctx.client.archived_at && ctx.client.access_ends_at && (
        <div className="preview-bar sticky closing-bar" role="status">
          <span>
            <b>Your portal closes on {new Date(ctx.client.access_ends_at).toLocaleDateString("en-US", { timeZone: ctx.agency.timezone, weekday: "long", month: "long", day: "numeric" })}.</b>{" "}
            Download your strategy, reports and anything else you&apos;d like to keep before then.
          </span>
        </div>
      )}
      <div className="cp">
        <aside className="side cp-side">
          <div className="side-top">
            <div className="brand" style={{ padding: 0 }}><Logo brand={ctx.agency.brand} name={ctx.agency.name} height={52} /></div>
            <span className="side-actions">
              {!ctx.preview && notes.userId && <Bell userId={notes.userId} initial={notes.items} />}
              <MenuToggle />
            </span>
          </div>
          <PortalNav base={ctx.base} openTasks={open} newMessages={newMessages ?? 0} showShoots={(shoots ?? []).length > 0 || (galleries ?? 0) > 0} showPlanning={!!(ctx.client as { planning_enabled?: boolean }).planning_enabled} />
          <div className="me">
            <span className="av" style={{ background: "var(--hi)", color: "var(--primary)" }}>{(me?.display_name ?? ctx.firstName)[0]}</span>
            <div>
              <b>{me?.display_name ?? ctx.firstName}</b>
              <p className="note">{ctx.client.name}</p>
              {!ctx.preview && <form action={signOut}><button className="linkbtn note">Sign out</button></form>}
            </div>
          </div>
        </aside>

        <main className="cp-main">
          <div className="cp-page">{children}</div>
        </main>

        <aside className="side cp-rail" aria-labelledby="h-members">
          {clientLogoUrl(ctx.client.logo_path) && (
            <div className="rail-logo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={clientLogoUrl(ctx.client.logo_path)!} alt={ctx.client.name} />
            </div>
          )}
          <p className="eyebrow" id="h-members">Members</p>
          <div className="rail-group">
            <p className="rail-label">{short} team</p>
            <ul className="people">
              {team.map((p) => (
                <li key={p.user_id}>
                  <Avatar className="warm" name={p.display_name} path={p.avatar_path} />
                  <span>
                    <b>{p.display_name}</b>
                    <span className="note">{p.user_id === ctx.client.account_manager_id ? "Account manager" : p.title ?? "Your team"}</span>
                    {emails.get(p.user_id) && <a className="note rail-email" href={`mailto:${emails.get(p.user_id)}`}>{emails.get(p.user_id)}</a>}
                  </span>
                </li>
              ))}
              {!team.length && <li><span className="note">Your team will show here.</span></li>}
            </ul>
          </div>
          {/* Always here; empty until a shoot is scheduled (the Shoots tab on the left only shows once there is one). */}
          <div className="rail-group">
            <p className="rail-label">{(shoots ?? []).length ? <Link href={`${ctx.base}/shoots`}>Upcoming content shoots</Link> : "Upcoming content shoots"}</p>
            {(shoots ?? []).length > 0 && <ul className="rail-shoots">
              {(shoots ?? []).map((sh) => {
                const part = (o: Intl.DateTimeFormatOptions) => new Date(`${sh.shoot_date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
                return (
                  <li key={sh.id}>
                    <span className="date"><small>{part({ month: "short" })}</small><b>{part({ day: "numeric" })}</b></span>
                    <span>
                      <b>{sh.end_date && sh.end_date > sh.shoot_date ? shootDates(sh.shoot_date, sh.end_date) : part({ weekday: "long" })}</b>
                      <span className="note">{[timeLabel(sh.start_time), sh.location].filter(Boolean).join(" · ") || "Details to come"}</span>
                    </span>
                  </li>
                );
              })}
            </ul>}
          </div>
          <div className="rail-group">
            <p className="rail-label">{ctx.client.name}</p>
            <RailPeople people={contacts} canAdd={!ctx.preview && contacts.length < 2} />
          </div>
        </aside>
      </div>
    </>
  );
}
