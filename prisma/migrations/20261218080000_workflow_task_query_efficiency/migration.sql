-- Apply PostgreSQL query-planning improvements to the durable workflow queue.
-- This is deliberately additive: no rows or task state are rewritten.
--
-- Supabase's live database advisors identified two missing FK indexes and two
-- RLS policies that re-evaluate transaction-local current_setting() values
-- for every candidate row. Scalar subqueries let PostgreSQL evaluate those
-- stable settings once per statement (InitPlan) instead.

CREATE INDEX IF NOT EXISTS "WorkflowTask_submittedByUserId_idx"
  ON public."WorkflowTask" ("submittedByUserId");

CREATE INDEX IF NOT EXISTS "WorkflowTaskEvent_taskId_ownerUserId_idx"
  ON public."WorkflowTaskEvent" ("taskId", "ownerUserId");

ALTER POLICY "workflow_task_owner_or_worker" ON public."WorkflowTask"
  USING (
    "ownerUserId" = NULLIF((SELECT current_setting('mudaala.actor_user_id', true)), '')
    OR (SELECT current_setting('mudaala.task_worker', true)) = 'true'
  )
  WITH CHECK (
    "ownerUserId" = NULLIF((SELECT current_setting('mudaala.actor_user_id', true)), '')
    OR (SELECT current_setting('mudaala.task_worker', true)) = 'true'
  );

ALTER POLICY "workflow_task_event_owner_or_worker" ON public."WorkflowTaskEvent"
  USING (
    "ownerUserId" = NULLIF((SELECT current_setting('mudaala.actor_user_id', true)), '')
    OR (SELECT current_setting('mudaala.task_worker', true)) = 'true'
  )
  WITH CHECK (
    "ownerUserId" = NULLIF((SELECT current_setting('mudaala.actor_user_id', true)), '')
    OR (SELECT current_setting('mudaala.task_worker', true)) = 'true'
  );
