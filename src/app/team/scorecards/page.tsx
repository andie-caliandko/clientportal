import Link from "next/link";
import { redirect } from "next/navigation";
import { MonthSwitch } from "@/app/MonthSwitch";
import { canSeeScorecards } from "@/lib/ceo";
import { requireTeam } from "@/lib/session";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { loadNotes, loadPersonTasks } from "@/lib/scorecardExtras";
import { loadTeamDocs } from "@/lib/teamDocs";
import type { PostedReview } from "@/lib/teamReviews";
import { quarterMonths } from "@/lib/teamScorecard";
import { loadScorecards, scorecardProps } from "@/lib/teamScorecard.server";
import { PostedReviews } from "../ceo/scorecards/Reviews";
import { NotesBox, TasksBox } from "../ceo/scorecards/NotesAndTasks";
import { DocPreview } from "../DocPreview";
import { ScorecardView } from "../ceo/scorecards/ScorecardView";

export const dynamic = "force-dynamic";

/** What the owner has shared with you: scorecards (your own, or for admins someone else's) and posted reviews. View only. */
export default async function SharedScorecards({ searchParams }: { searchParams: Promise<{ person?: string; month?: string; tab?: string }> }) {
  const { agency, userId, member } = await requireTeam();
  if (canSeeScorecards(agency, userId, member.role)) redirect("/team/ceo/scorecards");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: shares }, { data: postRows }] = await Promise.all([
    supabase.from("team_scorecard_shares").select("user_id").eq("agency_id", agency.id).eq("viewer_id", userId),
    supabase.from("team_review_posts").select("user_id, quarter, content, posted_at").eq("agency_id", agency.id).order("quarter", { ascending: false }),
  ]);
  const posts = (postRows ?? []) as (PostedReview & { user_id: string })[];
  // Someone else's scorecard only while they're an admin, in case their role changed since it was shared.
  const shared = new Set((shares ?? []).map((s) => s.user_id as string).filter((id) => id === userId || member.role === "admin"));
  // A posted review shows to its person even when their scorecard isn't shared.
  const ids = new Set([...shared, ...(posts.some((p) => p.user_id === userId) ? [userId] : [])]);
  if (!ids.size) redirect("/team/home");
  const { data: members } = await supabase.from("agency_members").select("user_id, display_name").eq("agency_id", agency.id).in("user_id", [...ids]).order("display_name");
  const people = members ?? [];
  const person = people.find((m) => m.user_id === sp.person) ?? people.find((m) => m.user_id === userId) ?? people[0];
  if (!person) redirect("/team/home");

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  const reviews = posts.filter((p) => p.user_id === person.user_id);
  const canSeeCard = shared.has(person.user_id);
  const onReviews = !canSeeCard || (sp.tab === "reviews" && reviews.length > 0);
  const link = (extra: string) => `/team/scorecards?person=${person.user_id}&month=${month}${extra}`;

  let card = null;
  if (!onReviews) {
    // Access is checked above; the numbers behind a scorecard aren't readable with the viewer's own login.
    const admin = createAdminClient();
    const months = quarterMonths(month);
    const monthLabel = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long" });
    const [loaded, { docs }, { notes }, tasks] = await Promise.all([
      Promise.all(months.map((m) => loadScorecards(agency.id, m, admin))), loadTeamDocs(agency.id, person.user_id, admin),
      // With their own login, so private notes never come back.
      loadNotes(supabase, agency.id, person.user_id, month, userId), loadPersonTasks(supabase, agency.id, person.user_id, month, today),
    ]);
    const full = loaded[loaded.length - 1].members.find((m) => m.user_id === person.user_id);
    if (!full) redirect("/team/home");
    card = (
      <>
        <ScorecardView key={`${person.user_id}-${month}`} {...scorecardProps(loaded, months, full, today)} readOnly>
          <div className="scv-two scv-even">
            <TasksBox tasks={tasks} monthLabel={monthLabel} />
            <NotesBox key={month} userId={person.user_id} name={person.display_name.split(" ")[0]} month={month} monthLabel={monthLabel} notes={notes} as={person.user_id === userId ? "person" : "viewer"} shared />
          </div>
          {docs.length > 0 && (
            <section className="panel">
              <h2>Focus areas &amp; documents</h2>
              <ul className="scv-docs">
                {docs.map((d) => (
                  <li key={d.id}>
                    <div className="scv-doc-head">{d.url ? <a href={d.url} target="_blank" rel="noreferrer"><b>{d.title}</b></a> : <b>{d.title}</b>}</div>
                    <DocPreview title={d.title} fileName={d.file_name} url={d.url} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </ScorecardView>
      </>
    );
  }
  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="top">
        <div>
          <p className="eyebrow">{person.user_id === userId ? (canSeeCard ? "Your scorecard" : "Your reviews") : "Shared with you"} · View only</p>
          <h1 style={{ marginTop: 6 }}>{person.display_name}</h1>
        </div>
        {people.length > 1 && (
          <nav className="row" aria-label="Scorecards shared with you">
            {people.map((p) => <Link key={p.user_id} className={`btn sm ${p.user_id === person.user_id ? "" : "line"}`} aria-current={p.user_id === person.user_id ? "page" : undefined} href={`/team/scorecards?person=${p.user_id}&month=${month}`}>{p.user_id === userId ? "Yours" : p.display_name}</Link>)}
          </nav>
        )}
      </div>
      {canSeeCard && (
        <div className="scv-tabs">
          {reviews.length > 0 ? (
            <div className="tabs" role="tablist" aria-label="Scorecard sections">
              <Link href={link("")} role="tab" aria-selected={!onReviews}>Scorecard</Link>
              <Link href={link("&tab=reviews")} role="tab" aria-selected={onReviews}>Quarterly reviews</Link>
            </div>
          ) : <span />}
          {!onReviews && <MonthSwitch month={month} current={today.slice(0, 7)} href={(m) => `/team/scorecards?person=${person.user_id}${m ? `&month=${m}` : ""}`} />}
        </div>
      )}
      {onReviews ? <PostedReviews reviews={reviews} /> : card}
    </section>
  );
}
