import Link from "next/link";
import { redirect } from "next/navigation";
import { MonthSwitch } from "@/app/MonthSwitch";
import { canSeeScorecards } from "@/lib/ceo";
import { requireTeam } from "@/lib/session";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { loadTeamDocs } from "@/lib/teamDocs";
import { quarterMonths } from "@/lib/teamScorecard";
import { loadScorecards, scorecardProps } from "@/lib/teamScorecard.server";
import { SHARED_REVIEW_COLUMNS, type SharedReview } from "@/lib/teamReviews";
import { SharedReviews } from "../ceo/scorecards/Reviews";
import { ScorecardView } from "../ceo/scorecards/ScorecardView";

export const dynamic = "force-dynamic";

/** Scorecards the owner has shared with you: your own, or (for admins) someone else's. View only. */
export default async function SharedScorecards({ searchParams }: { searchParams: Promise<{ person?: string; month?: string }> }) {
  const { agency, userId, member } = await requireTeam();
  if (canSeeScorecards(agency, userId, member.role)) redirect("/team/ceo/scorecards");
  const sp = await searchParams;
  const { data: shares } = await (await createClient()).from("team_scorecard_shares").select("user_id").eq("agency_id", agency.id).eq("viewer_id", userId);
  // Someone else's scorecard only while they're an admin, in case their role changed since it was shared.
  const ids = new Set((shares ?? []).map((s) => s.user_id as string).filter((id) => id === userId || member.role === "admin"));
  if (!ids.size) redirect("/team/home");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const months = quarterMonths(month);
  // Access is checked above; the numbers behind a scorecard aren't readable with the viewer's own login.
  const admin = createAdminClient();
  const loaded = await Promise.all(months.map((m) => loadScorecards(agency.id, m, admin)));
  const people = loaded[loaded.length - 1].members.filter((m) => ids.has(m.user_id));
  const person = people.find((m) => m.user_id === sp.person) ?? people.find((m) => m.user_id === userId) ?? people[0];
  if (!person) redirect("/team/home");
  const { docs } = await loadTeamDocs(agency.id, person.user_id, admin);
  // Only reviews marked to show, and never the private note.
  const { data: reviews } = await admin.from("team_reviews").select(SHARED_REVIEW_COLUMNS).eq("agency_id", agency.id).eq("user_id", person.user_id).eq("shared", true).order("quarter", { ascending: false });
  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="top">
        <div>
          <p className="eyebrow">{person.user_id === userId ? "Your scorecard" : "Shared with you"} · View only</p>
          <h1 style={{ marginTop: 6 }}>{person.display_name}</h1>
        </div>
        <MonthSwitch month={month} current={today.slice(0, 7)} href={(m) => `/team/scorecards?person=${person.user_id}${m ? `&month=${m}` : ""}`} />
      </div>
      {people.length > 1 && (
        <nav className="row" aria-label="Scorecards shared with you">
          {people.map((p) => <Link key={p.user_id} className={`btn sm ${p.user_id === person.user_id ? "" : "line"}`} aria-current={p.user_id === person.user_id ? "page" : undefined} href={`/team/scorecards?person=${p.user_id}&month=${month}`}>{p.user_id === userId ? "Yours" : p.display_name}</Link>)}
        </nav>
      )}
      <ScorecardView key={`${person.user_id}-${month}`} {...scorecardProps(loaded, months, person, today)} readOnly />
      <SharedReviews reviews={(reviews ?? []) as unknown as SharedReview[]} />
      {docs.length > 0 && (
        <section className="panel">
          <h2>Focus areas &amp; documents</h2>
          <ul className="list">
            {docs.map((d) => <li key={d.id}>{d.url ? <a href={d.url} target="_blank" rel="noreferrer"><b>{d.title}</b></a> : <b>{d.title}</b>}</li>)}
          </ul>
        </section>
      )}
    </section>
  );
}
