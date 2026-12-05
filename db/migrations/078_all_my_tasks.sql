-- 078 all my tasks: a view in Tasks listing every open task assigned to you, across all your lists and channels,
-- grouped by due date on the screen, with ticking done in place.
-- What this adds:
--   * weft.my_tasks, a read-only view: one row per open (not done) task whose assignee is the caller
--     (weft_private.uid()), with its list (list_id, list_title), the list's space (space_id, space_kind,
--     space_name) and home project (project_id, project_name), due date, repeat and the message it came from.
--   * security_invoker: the caller's row-level security on weft.tasks, weft.items, weft.spaces and weft.projects
--     (all built on weft_private.is_member(), so the channel-scope claim and disabled accounts apply) decides every
--     row. A task assigned to you in a space you have left, or outside a scoped token's channel, is not there.
--     No new table, policy or function.
--   * Nobody writes through it: select only. Ticking a task done is an ordinary update of weft.tasks under the
--     Tasks rules (022): editors, and the assignee even as a viewer (done only). Repeats (050) still apply.
--   * The assistant role reads it with the person's own token (it sees that person's tasks, as in Tasks), and
--     cannot write through it.
--   * Live: task and list changes already send notices to the space's members only (022, 006); the screen refetches.
--   * A partial index keeps "my open tasks" quick however many tasks there are.
set client_min_messages = warning;

create index if not exists tasks_assignee_open_idx on weft.tasks (assignee_id, due_on) where not done;

create or replace view weft.my_tasks with (security_invoker = true) as
  select k.id, k.title, k.due_on, k.repeats, k.position, k.created_at, k.message_id,
         k.list_id, l.title as list_title,
         l.space_id, s.kind as space_kind, s.name as space_name,
         l.project_id, p.name as project_name
    from weft.tasks k
    join weft.items l on l.id = k.list_id and l.kind = 'tasklist'
    join weft.spaces s on s.id = l.space_id
    left join weft.projects p on p.id = l.project_id
   where not k.done and k.assignee_id = weft_private.uid();

revoke all on weft.my_tasks from public;
grant select on weft.my_tasks to weft_user, weft_assistant;
