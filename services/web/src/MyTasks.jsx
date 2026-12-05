// All my tasks (078): a view in Tasks with every open task assigned to you, in every list you can see, grouped by
// due date. It reads weft.my_tasks (a security_invoker view: the Tasks rules decide every row). Ticking a task is
// an ordinary update of weft.tasks under the Tasks rules (the assignee may tick their own task even as a viewer).
// A ticked task stays in its place, struck through, until you leave the view, so it can be unticked. Live: any
// task or list change the person may see refetches (notices go to members only).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { dueLabel, today, REPEATS } from './TaskList.jsx';

const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
export const GROUPS = [
  ['overdue', 'Overdue'], ['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next 7 days'], ['later', 'Later'], ['none', 'No due date'],
];
export const groupOf = (due, t0 = today()) => (!due ? 'none' : due < t0 ? 'overdue' : due === t0 ? 'today'
  : due === addDays(t0, 1) ? 'tomorrow' : due <= addDays(t0, 7) ? 'week' : 'later');
export const where = (t) => (t.space_kind === 'channel' ? `#${t.space_name}` : t.space_kind === 'personal' ? 'Personal' : t.space_name || '');
export const MY_TASKS = '/my_tasks?select=id,title,due_on,repeats,position,list_id,list_title,space_id,space_kind,space_name,project_name&order=due_on.asc.nullslast,list_title,position';

export default function MyTasks({ notice, onOpenList }) {
  const [tasks, setTasks] = useState(null);
  const [ticked, setTicked] = useState({});   // id -> the task as it was, kept in place while this view is open
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const pending = useRef(new Set());   // ticks on their way to the database
  // A ticked task that comes back open was reopened elsewhere (in its list, or by an editor): show it open again.
  const load = useCallback(() => api(MY_TASKS).then((r) => {
    setTasks(r);
    setTicked((m) => (r.some((t) => m[t.id] && !pending.current.has(t.id)) ? Object.fromEntries(Object.entries(m).filter(([id]) => pending.current.has(id) || !r.some((t) => t.id === id))) : m));
  }), []);
  useEffect(() => { load().catch((e) => setError(`Your tasks could not load: ${e.message}`)); }, [load]);
  useEffect(() => { if (['tasks', 'items', 'members', 'projects'].includes(notice?.t)) load().catch(() => {}); }, [notice, load]);

  const tick = async (t, done) => {
    setTicked((m) => { const n = { ...m }; if (done) n[t.id] = t; else delete n[t.id]; return n; });
    pending.current.add(t.id);
    try {
      await api(`/tasks?id=eq.${t.id}`, { method: 'PATCH', body: { done }, prefer: 'return=minimal' });
      setError('');
      setInfo(done ? (t.repeats ? `"${t.title}" is done. It repeats ${REPEATS[t.repeats].toLowerCase()}, so the next one is on your list.` : `"${t.title}" is done.`) : `"${t.title}" is open again.`);
    } catch (e) {
      setTicked((m) => { const n = { ...m }; if (done) delete n[t.id]; else n[t.id] = t; return n; });
      setError(`That change was not saved: ${e.message}`); setInfo('');
    } finally { pending.current.delete(t.id); load().catch(() => {}); }
  };

  if (!tasks) return error ? <p className="send-error" role="alert">{error}</p> : <div className="skeleton" aria-label="Loading your tasks"><span /><span /><span /></div>;
  const t0 = today();
  // Open tasks from the database, plus the ones ticked here (shown done, where they were).
  const rows = [...tasks.filter((t) => !ticked[t.id]).map((t) => ({ ...t, done: false })), ...Object.values(ticked).map((t) => ({ ...t, done: true }))]
    .sort((a, b) => (a.due_on || '9999').localeCompare(b.due_on || '9999') || (a.list_title || '').localeCompare(b.list_title || '') || a.position - b.position);
  const open = rows.filter((t) => !t.done).length;

  const row = (t) => (
    <li key={t.id} className={`task mytask${t.done ? ' is-done' : ''}`}>
      <input type="checkbox" className="task-check" checked={t.done} aria-label={`Done: ${t.title}`} onChange={(e) => tick(t, e.target.checked)} />
      <span className="task-title task-title--read">{t.title}{t.repeats && <span className="task-meta mytask-repeat"> {REPEATS[t.repeats].toLowerCase()}</span>}</span>
      <button type="button" className="link-btn mytask-list" onClick={() => onOpenList(t.list_id)}>
        <span className="visually-hidden">Open the list </span>{t.list_title}<span className="mytask-where"> in {where(t)}{t.project_name ? ` › ${t.project_name}` : ''}</span>
      </button>
      <span className={`task-meta${!t.done && t.due_on && t.due_on < t0 ? ' is-late' : ''}`}>{t.due_on ? dueLabel(t.due_on) : 'No due date'}</span>
    </li>
  );

  return (
    <div className="tasks mytasks">
      {error && <p className="send-error" role="alert">{error}</p>}
      <p className="docs-hint task-info" role="status">{info}</p>
      <div className="task-filters"><span className="task-count" role="status">{open} open {open === 1 ? 'task' : 'tasks'} assigned to you</span></div>
      {!rows.length ? <p className="convo-empty">Nothing is assigned to you. Tasks given to you in any list show up here.</p>
        : GROUPS.map(([k, label]) => {
          const g = rows.filter((t) => groupOf(t.due_on, t0) === k);
          if (!g.length) return null;
          return (
            <section key={k} className="mytask-group" aria-labelledby={`mytask-${k}`}>
              <h3 id={`mytask-${k}`} className={`tree-group mytask-head${k === 'overdue' ? ' is-late' : ''}`}>{label} <span className="mytask-n">{g.filter((t) => !t.done).length}</span></h3>
              <ul className="task-list" aria-label={label}>{g.map(row)}</ul>
            </section>
          );
        })}
    </div>
  );
}
