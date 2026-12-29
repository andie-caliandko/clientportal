import Link from "next/link";
import { redirect } from "next/navigation";
import { canSeeScorecards, isOwner } from "@/lib/ceo";
import { monthName } from "@/lib/ceoTracker";
import { requireTeam } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { inMonth, quarterLabel, quarterMonths, resolveCard } from "@/lib/teamScorecard";
import { loadScorecards, quarterScores, scorecardProps, scoresFor } from "@/lib/teamScorecard.server";
import { loadTeamDocs } from "@/lib/teamDocs";
import { quarterKey, quarterText, reviewQuarter, shiftQuarter, type PostedReview, type Review } from "@/lib/teamReviews";
import { Reviews } from "./Reviews";
import { loadNotes, loadPersonTasks } from "@/lib/scorecardExtras";
import { NotesBox, TasksBox } from "./NotesAndTasks";
import { TeamDocs } from "./TeamDocs";
import { EditCard, ScorecardView, ShareOne, ShareScorecards } from "./ScorecardView";
import { MonthSwitch } from "@/app/MonthSwitch";

export const dynamic = "force-dynamic";

const ROLE: Record<string, string> = { admin: "Admin", account_manager: "Account manager", creator: "Creator" };
const pctText = (n: number | null) => (n === null ? "—" : `${Math.round(n)}%`);

/** Each teammate's scorecard: KPIs by role, tied to the accounts they manage. The owner's, shared with chosen admins. */
export default async function TeamScorecards({ searchParams }: { searchParams: Promise<{ person?: string; month?: string; position?: string; tab?: string }> }) {
  const { agency, userId, member } = await requireTeam();
  if (!canSeeScorecards(agency, userId, member.role)) redirect("/team");
  const sp = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: agency.timezone }).format(new Date());
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : today.slice(0, 7);
  // This month, plus the quarter's earlier months for the quarter-to-date scores.
  const months = quarterMonths(month);
  const loaded = await Promise.all(months.map((m) => (m === month ? null : loadScorecards(agency.id, m))));
  const d = await loadScorecards(agency.id, month);
  const all = loaded.map((x) => x ?? d);
  const team = d.members.filter((m) => m.user_id !== agency.owner_id);
  const cardFor = (m: (typeof team)[number]) => resolveCard(m, d.rows.get(m.user_id), d.templates, month);
  const scored = (m: (typeof team)[number]) => scoresFor(d, m, month, today);
  const quarter = (m: (typeof team)[number]) => quarterScores(all, months, m, today);
  const here = (extra: string) => `/team/ceo/scorecards?${extra}`;
  // Quarterly reviews, for everyone (the overview) or one person.
  const supabase = await createClient();
  const [{ data: reviewRows, error: noReviews }, { data: postRows, error: noPosts }] = await Promise.all([
    supabase.from("team_reviews").select("*").eq("agency_id", agency.id),
    supabase.from("team_review_posts").select("user_id, quarter, content, posted_at").eq("agency_id", agency.id),
  ]);
  const postsOf = (id: string) => ((postRows ?? []) as (PostedReview & { user_id: string })[]).filter((p) => p.user_id === id);
  const reviewsOf = (id: string) => ((reviewRows ?? []) as (Review & { user_id: string })[]).filter((r) => r.user_id === id);
  const reviewFor = (id: string) => reviewQuarter(month, today, (q) => reviewsOf(id).some((r) => r.quarter === q && r.held_on));
  const person = sp.person ? team.find((m) => m.user_id === sp.person) : undefined;

  const monthNav = (base: string) => (
    <MonthSwitch month={month} current={today.slice(0, 7)} href={(m) => (m ? here(`${base}month=${m}`) : here(base.replace(/&$/, "")))} />
  );

  // A position's scorecard: the same for everyone in it.
  if (sp.position) {
    const t = sp.position === "new" ? null : d.templates.find((x) => x.id === sp.position);
    if (sp.position !== "new" && !t) redirect("/team/ceo/scorecards");
    const inIt = t ? team.filter((m) => cardFor(m).template?.id === t.id && !cardFor(m).custom) : [];
    return (
      <section style={{ display: "grid", gap: 18 }}>
        <Link href={here(`month=${month}`)} className="note">← All team scorecards</Link>
        <div>
          <p className="eyebrow">Position scorecard{inIt.length ? ` · ${inIt.map((m) => m.display_name.split(" ")[0]).join(", ")}` : ""}</p>
          <h1 style={{ marginTop: 6 }}>{t ? t.title : "New position"}</h1>
        </div>
        <EditCard key={sp.position} mode={{ id: t?.id ?? null, auto_role: t?.auto_role ?? null, auto_title: t?.auto_title ?? null, people: inIt.length }}
          card={t ? { role_title: t.title, mission: t.mission, kpis: t.kpis } : { role_title: "", mission: "", kpis: [] }}
          back={here(`month=${month}`)} />
      </section>
    );
  }

  if (person) {
    const resolved = cardFor(person);
    const { docs, missing } = await loadTeamDocs(agency.id, person.user_id);
    const samePosition = team.filter((m) => m.user_id !== person.user_id && resolved.template && cardFor(m).template?.id === resolved.template.id);
    const { data: shares } = await supabase.from("team_scorecard_shares").select("viewer_id").eq("agency_id", agency.id).eq("user_id", person.user_id);
    const sharedWith = (shares ?? []).map((x) => x.viewer_id as string);
    const props = scorecardProps(all, months, person, today);
    const onReviews = sp.tab === "reviews";
    const [notes, personTasks] = await Promise.all([loadNotes(supabase, agency.id, person.user_id, month, userId), loadPersonTasks(supabase, agency.id, person.user_id, month, today)]);
    const toDiscuss = (reviewsOf(person.user_id).find((r) => r.quarter === reviewFor(person.user_id))?.topics ?? []).filter((t) => !t.done).length;
    return (
      <section style={{ display: "grid", gap: 18 }}>
        <Link href={here(`month=${month}`)} className="note">← All team scorecards</Link>
        <div className="top">
          <div>
            <p className="eyebrow">{!isOwner(agency, userId) ? "Shared with you" : sharedWith.length ? "Shared" : "Only you"} · {resolved.card?.role_title || person.title || ROLE[person.role]}</p>
            <h1 style={{ marginTop: 6 }}>{person.display_name}</h1>
          </div>
            {isOwner(agency, userId) && !missing && (
              <ShareOne key={sharedWith.join()} person={{ user_id: person.user_id, name: props.name }} shared={sharedWith}
                admins={d.members.filter((m) => m.role === "admin" && m.user_id !== userId && m.user_id !== person.user_id).map((m) => ({ user_id: m.user_id, name: m.display_name }))} />
            )}
        </div>
        <div className="scv-tabs">
          <div className="tabs" role="tablist" aria-label={`${props.name}'s scorecard`}>
            <Link href={here(`person=${person.user_id}&month=${month}`)} role="tab" aria-selected={!onReviews}>Scorecard</Link>
            <Link href={here(`person=${person.user_id}&month=${month}&tab=reviews`)} role="tab" aria-selected={onReviews}>Quarterly reviews{toDiscuss ? ` (${toDiscuss})` : ""}</Link>
          </div>
          {!onReviews && monthNav(`person=${person.user_id}&`)}
        </div>
        {onReviews ? (
          noReviews || noPosts ? <p className="readonly">Quarterly reviews need migration 0070 run in Supabase.</p> : (
          <Reviews key={`reviews-${person.user_id}-${month}`} userId={person.user_id} name={props.name} today={today} start={reviewFor(person.user_id)}
            reviews={reviewsOf(person.user_id)} posts={postsOf(person.user_id)}
            quarters={[...new Set([...[1, 0, -1, -2, -3, -4].map((n) => shiftQuarter(quarterKey(month), n)), ...reviewsOf(person.user_id).map((r) => r.quarter)])].sort().reverse()} />
        )
        ) : <>
        <ScorecardView key={`${person.user_id}-${month}`} {...props} card={resolved.card ?? { role_title: person.title ?? ROLE[person.role] ?? "", mission: "", kpis: [] }}
          position={{ id: resolved.template?.id ?? null, title: resolved.template?.title ?? null, custom: resolved.custom, picked: d.rows.get(person.user_id)?.template_id ?? null }}
          positions={d.templates.map((t) => ({ id: t.id, title: t.title }))}>
          <div className="scv-two scv-even">
            <TasksBox tasks={personTasks} monthLabel={monthName(month).split(" ")[0]} />
            {notes.missing ? <p className="readonly">Notes need migration 0071 run in Supabase.</p>
              : <NotesBox key={month} userId={person.user_id} name={props.name} month={month} monthLabel={monthName(month).split(" ")[0]} notes={notes.notes} as="admin" shared={sharedWith.includes(person.user_id)} />}
          </div>
        {missing ? <p className="readonly">Documents need migration 0068 run in Supabase.</p> : (
          <TeamDocs key={`docs-${person.user_id}`} agencyId={agency.id} person={{ user_id: person.user_id, name: props.name }} shared={sharedWith.includes(person.user_id)}
            others={samePosition.map((m) => ({ user_id: m.user_id, name: m.display_name }))} docs={docs} />
        )}
        </ScorecardView>
        </>}
      </section>
    );
  }

  const admins = d.members.filter((m) => m.role === "admin" && m.user_id !== userId);
  return (
    <section style={{ display: "grid", gap: 18 }}>
      <div className="top">
        <div>
          <p className="eyebrow">{isOwner(agency, userId) ? "Only you" : "Shared with you"} · {monthName(month)} · Q{Math.ceil(Number(month.slice(5)) / 3)}</p>
          <h1 style={{ marginTop: 6 }}>Team scorecards</h1>
        </div>
        {monthNav("")}
      </div>
      {/* Every card has the same five rows (a subgrid), so names, scores, KPI counts and lists line up across cards. */}
      <div className="tsc-grid">
        {team.map((m) => {
          const now = scored(m);
          const card = now.card;
          const rows = now.rows;
          const counted = rows.filter((r) => r.status === "hit" || r.status === "miss");
          const hit = counted.filter((r) => r.status === "hit").length;
          const accounts = now.accounts;
          const open = rows.filter((r) => r.status === "open").length;
          const q = quarter(m);
          const monthShort = monthName(month, "short").split(" ")[0];
          return (
            <Link key={m.user_id} href={here(`person=${m.user_id}&month=${month}`)} className="panel tsc-card">
              <div className="tsc-head">
                <h2>{m.display_name}</h2>
                <p className="note">{card?.role_title || m.title || ROLE[m.role]}{cardFor(m).custom ? " (their own)" : ""} · {now.teamWide ? "all " : ""}{accounts.length} account{accounts.length === 1 ? "" : "s"}</p>
              </div>
              <div className="tsc-overall"><b>{pctText(q.overall)}</b><span>Overall, {quarterLabel(month)} so far</span></div>
              <div className="tsc-parts">
                <div><b>{pctText(q.scorecard)}</b><span>Scorecard</span></div>
                <div><b>{accounts.length ? pctText(q.accountsHealth) : "—"}</b><span>{accounts.length ? "Client accounts" : "No accounts yet"}</span></div>
              </div>
              <div className="tsc-month">
                {!card?.kpis.length ? <p className="note">No position matches yet. Open to pick one.</p>
                  : counted.length ? <>
                    <p className="tsc-score"><b>{hit}</b> on target in {monthShort}, {counted.length} of {rows.filter((r) => r.status !== "none").length} KPIs scored</p>
                    <div className="prc-meter" role="img" aria-label={`${hit} of ${counted.length} on target`}><i style={{ "--w": hit / counted.length } as React.CSSProperties} /></div>
                  </> : <p className="tsc-score">No KPIs to score yet in {monthShort}</p>}
              </div>
              <ul className="tsc-misses">
                {rows.filter((r) => r.status === "miss").slice(0, 3).map((r) => <li key={r.kpi.id}><span className="pill crit">Off</span><span>{r.kpi.label}</span></li>)}
                {open > 0 && <li className="note">{open} still to enter</li>}
              </ul>
            </Link>
          );
        })}
      </div>
      {!noReviews && (
        <section className="panel">
          <h2>Quarterly reviews</h2>
          <ul className="list">
            {team.filter((m) => cardFor(m).card).map((m) => {
              const q = reviewFor(m.user_id);
              const r = reviewsOf(m.user_id).find((x) => x.quarter === q);
              const left = (r?.topics ?? []).filter((t) => !t.done).length;
              return (
                <li key={m.user_id}>
                  <span><Link href={here(`person=${m.user_id}&month=${month}&tab=reviews`)}><b>{m.display_name}</b></Link> <span className="note">· {quarterText(q)}{left ? ` · ${left} to discuss` : ""}</span></span>
                  <span className="r">{r?.held_on ? <span className="pill ok">Done</span> : <span className="pill info">Not held yet</span>}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section className="panel">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
          <h2>Positions</h2>
          <Link className="btn sm line" href={here(`position=new&month=${month}`)}>New position</Link>
        </div>
        <p className="note">Each position has one scorecard. Everyone in it gets it automatically, matched by their team role or job title. Change it once and it changes for all of them.</p>
        <ul className="list">
          {d.templates.map((t) => {
            const inIt = team.filter((m) => cardFor(m).template?.id === t.id && !cardFor(m).custom);
            return (
              <li key={t.id}>
                <span><b>{t.title}</b><br /><span className="note">
                  {[t.auto_role && `Everyone with the ${ROLE[t.auto_role] ?? t.auto_role} role`, t.auto_title && `job titles with "${t.auto_title}"`].filter(Boolean).join(" or ") || "Picked person by person"}
                  {" · "}{inIt.length ? inIt.map((m) => m.display_name.split(" ")[0]).join(", ") : "No one yet"} · {t.kpis.filter((k) => inMonth(k, month)).length} KPIs{t.kpis.some((k) => k.from && k.from > month) ? ", with changes coming up" : ""}
                </span></span>
                <span className="r"><Link className="btn sm line" href={here(`position=${t.id}&month=${month}`)}>Edit</Link></span>
              </li>
            );
          })}
          {!d.templates.length && <li className="note">No positions yet.</li>}
        </ul>
      </section>
      {isOwner(agency, userId) && (
        <section className="panel">
          <h2>Sharing</h2>
          <p className="note">Admins picked here can see and update every scorecard, including their own, with your notes. To share just one, open it and use Share.</p>
          <ShareScorecards admins={admins} shared={agency.scorecards_shared_with ?? []} />
        </section>
      )}
    </section>
  );
}
