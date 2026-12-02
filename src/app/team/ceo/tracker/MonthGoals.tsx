import Link from "next/link";
import { goalProgress } from "@/lib/goals";
import { AddGoal, EditGoal, GoalCheck, type Goal } from "../../goals/GoalForms";

/**
 * Your own goals for the month (the same ones as on your Dashboard and the Goals page),
 * whether you met them, and room to add or change them right here.
 */
export function MonthGoals({ goals, month, today }: { goals: Goal[]; month: string; today: string }) {
  const start = `${month}-01`;
  const label = new Date(`${start}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
  const over = month < today.slice(0, 7);
  const met = (g: Goal) => g.done || (!!g.target && g.progress >= g.target);
  const metCount = goals.filter(met).length;
  return (
    <section className="panel month-goals" aria-labelledby="h-month-goals">
      <div className="sec-head">
        <div>
          <h2 id="h-month-goals">Your Goals</h2>
          <p className="note">{goals.length ? `${metCount} of ${goals.length} ${over ? "met" : "done so far"} in ${label.split(" ")[0]}` : `No goals set for ${label}.`}</p>
        </div>
        <span className="row" style={{ alignItems: "center" }}>
          <Link className="note" href={`/team/goals?start=${start}&who=me`}>Goals page →</Link>
          <AddGoal period="month" start={start} label={label} />
        </span>
      </div>
      {goals.length > 0 && (
        <ul className="mg-list">
          {goals.map((g) => {
            const pct = Math.round(goalProgress(g) * 100);
            const ok = met(g);
            return (
              <li key={g.id}>
                <GoalCheck id={g.id} done={g.done} title={g.title} />
                <span className="mg-text">
                  <b>{g.title}</b>
                  {g.target ? <span className="mg-bar" role="img" aria-label={`${pct}% of the way`}><i style={{ width: `${pct}%` }} /></span> : null}
                </span>
                <span className="mg-num">{g.target ? `${g.progress} / ${g.target}` : ""}</span>
                <span className={`pill ${ok ? "ok" : over ? "crit" : "info"}`}>{ok ? "Met" : over ? "Not met" : "In progress"}</span>
                <EditGoal goal={g} period="month" start={start} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
