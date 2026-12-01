import { beijingDate } from "./domain";

type DB = Pick<D1Database, "prepare" | "batch">;

export async function generateRecurringTasks(db: DB, now: Date): Promise<void> {
  const today = beijingDate(now),
    stamp = now.toISOString();
  // A single D1 transaction covers all missing occurrences and cursors. The trigger creates
  // its task only on the first occurrence insert; deleted tasks can never be recreated.
  await db.batch([
    db
      .prepare(
        `WITH RECURSIVE days(plan_id,day) AS (
  SELECT id,CASE WHEN generated_until='' THEN start_date ELSE date(generated_until,'+1 day') END FROM recurring_plans WHERE user_id=1 AND start_date<=? AND generated_until<?
  UNION ALL SELECT plan_id,date(day,'+1 day') FROM days WHERE day<?
 ) INSERT OR IGNORE INTO recurring_occurrences(plan_id,scheduled_date,task_id,created_at)
 SELECT d.plan_id,d.day,lower(hex(randomblob(12))),? FROM days d
 JOIN recurring_revisions r ON r.plan_id=d.plan_id AND r.effective_date=(SELECT MAX(effective_date) FROM recurring_revisions WHERE plan_id=d.plan_id AND effective_date<=d.day)
 WHERE d.day<=? AND r.status='active' AND d.day<=r.end_date`,
      )
      .bind(today, today, today, stamp, today),
    db
      .prepare(
        "UPDATE recurring_plans SET generated_until=? WHERE user_id=1 AND start_date<=? AND generated_until<?",
      )
      .bind(today, today, today),
  ]);
}
