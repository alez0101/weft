// All my tasks in real browsers, on the test stack (tests/run.sh --keep). Olive (editor) has tasks in #festival and
// Organizers; Pat (viewer in #festival) has tasks in #festival and her Personal list. Olive opens Tasks › All my
// tasks: her open tasks from both channels, grouped Overdue / Today / Tomorrow / Next 7 days / Later / No due date,
// none of anyone else's. She ticks one: it stays in place, struck through, and the database has it done; unticking
// reopens it. Alex (owner, dark mode) has All my tasks open; Olive assigns him a new task in a #festival list and it
// appears in his view live. Pat opens the view from her Home widget, sees only her own tasks (no Organizers), ticks
// one off as a viewer, and the list button opens the list read-only.
// Run from a dir with playwright:  WEFT_REPO=<this repo> WEFT_SHOTS=<dir> node all-my-tasks-browser.cjs
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const path = require('path');
const SHOTS = process.env.WEFT_SHOTS || require('os').tmpdir();
const BASE = process.env.WEFT_BASE || 'http://localhost:3211/';
const API = process.env.WEFT_API || 'http://127.0.0.1:3200';
const REPO = process.env.WEFT_REPO || (require('fs').existsSync(path.resolve(__dirname, '../stacks')) ? path.resolve(__dirname, '..') : `${process.env.HOME}/work/weft`);
const TAG = Date.now().toString(36).slice(-5);
const tok = (who) => execFileSync('python3', ['-I', path.join(REPO, 'tools', 'mint_token.py'), who], { encoding: 'utf8' }).trim();
const api = async (who, p, method = 'GET', body) => {
  const r = await fetch(`${API}${p}`, { method, headers: { Authorization: `Bearer ${tok(who)}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body && JSON.stringify(body) });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${t}`); return t ? JSON.parse(t) : null;
};
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

(async () => {
  const b = await chromium.launch(); const errs = []; const out = (...a) => console.log(...a); let failed = 0;
  const expect = (name, ok, detail = '') => { out(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (${detail})`}`); if (!ok) failed += 1; };
  const open = async (who, dark) => {
    const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: dark ? 'dark' : 'light' })).newPage();
    p.on('pageerror', (e) => errs.push(`${who}: ${e.message}`));
    p.on('dialog', (d) => d.accept());
    await p.goto(BASE, { waitUntil: 'networkidle' }); await p.getByRole('button', { name: who }).click(); await p.waitForSelector('.rail-title');
    return p;
  };
  const openMine = async (p) => {
    await p.locator('#tab-home').click();
    await p.locator('.app:has-text("Tasks")').click(); await p.waitForSelector('.docs-list');
    await p.getByRole('button', { name: 'All my tasks', exact: true }).click(); await p.waitForSelector('.mytasks');
  };
  const row = (p, title) => p.locator('.mytask', { hasText: title });
  const groupOf = (p, title) => row(p, title).locator('xpath=ancestor::section[1]').getAttribute('aria-labelledby').catch(() => null);
  const t = (s) => `${s} ${TAG}`;
  try {
    const [fest] = await api('u-alex', '/spaces?kind=eq.channel&name=eq.festival&select=id');
    const [org] = await api('u-alex', '/spaces?kind=eq.channel&name=eq.organizers&select=id');
    const [patHome] = await api('u-pub', '/spaces?kind=eq.personal&select=id');
    const users = await api('u-alex', '/users?select=id,display_name');
    const id = (name) => users.find((u) => u.display_name === name).id;
    const [O, P] = [id('Olive Organizer'), id('Pat Public')];
    const [fl] = await api('u-org', '/items', 'POST', { space_id: fest.id, kind: 'tasklist', title: t('Gate crew') });
    const [ol] = await api('u-org', '/items', 'POST', { space_id: org.id, kind: 'tasklist', title: t('Budget') });
    const [pl] = await api('u-pub', '/items', 'POST', { space_id: patHome.id, kind: 'tasklist', title: t('My errands') });
    const add = (who, list, title, extra) => api(who, '/tasks', 'POST', { list_id: list, title: t(title), ...extra });
    await add('u-org', fl.id, 'Fix the gate sign', { assignee_id: O, due_on: day(-2) });
    await add('u-org', fl.id, 'Order more bins', { assignee_id: O, due_on: day(0) });
    await add('u-org', ol.id, 'Renegotiate the caterer', { assignee_id: O, due_on: day(1) });
    await add('u-org', ol.id, 'Draft the sponsor letter', { assignee_id: O, due_on: day(4), repeats: 'weekly' });
    await add('u-org', ol.id, 'Book the auditor', { assignee_id: O, due_on: day(30) });
    await add('u-org', fl.id, 'Think about next year', { assignee_id: O });
    await add('u-org', fl.id, 'Hang the banners', { assignee_id: P, due_on: day(0) });
    await add('u-org', fl.id, 'Count the cones', { assignee_id: P, due_on: day(3) });
    await add('u-pub', pl.id, 'Buy sunscreen', { assignee_id: P, due_on: day(1) });
    await add('u-org', fl.id, 'Already done', { assignee_id: O, done: true });

    const olive = await open('Olive Organizer');
    const alex = await open('Alex (test admin)', true);
    const pat = await open('Pat Public');

    // Olive: her tasks from both channels, grouped by due date.
    await openMine(olive);
    await row(olive, t('Book the auditor')).waitFor({ timeout: 8000 });
    const want = { 'Fix the gate sign': 'overdue', 'Order more bins': 'today', 'Renegotiate the caterer': 'tomorrow', 'Draft the sponsor letter': 'week', 'Book the auditor': 'later', 'Think about next year': 'none' };
    const got = {}; for (const k of Object.keys(want)) got[k] = (await groupOf(olive, t(k)))?.replace('mytask-', '');
    expect('Olive sees her tasks from #festival and Organizers, each under its due-date group', Object.keys(want).every((k) => got[k] === want[k]), JSON.stringify(got));
    expect('Overdue comes first and is in the error colour', (await olive.locator('.mytask-head').first().getAttribute('class')).includes('is-late')
      && (await olive.locator('.mytask-head').first().innerText()).startsWith('Overdue'));
    expect('Each row says its list and channel', /Budget .* in #organizers/.test(await row(olive, t('Renegotiate the caterer')).locator('.mytask-list').innerText()));
    expect('Not in it: done tasks and other people\'s', await row(olive, t('Already done')).count() === 0 && await row(olive, t('Hang the banners')).count() === 0);
    expect('A repeating task says so', (await row(olive, t('Draft the sponsor letter')).innerText()).includes('every week'));

    // Tick in place.
    await row(olive, t('Order more bins')).locator('.task-check').check();
    await olive.locator('.task-info', { hasText: 'is done' }).waitFor({ timeout: 6000 });
    await olive.waitForTimeout(800);   // the refetch after the tick
    const kept = row(olive, t('Order more bins'));
    const [bins] = await api('u-org', `/tasks?list_id=eq.${fl.id}&title=eq.${encodeURIComponent(t('Order more bins'))}&select=done`);
    expect('Ticked: it stays in place, struck through, and the database has it done', await kept.count() === 1 && (await kept.getAttribute('class')).includes('is-done')
      && await groupOf(olive, t('Order more bins')) === 'mytask-today' && bins.done === true, JSON.stringify(bins));
    await olive.screenshot({ path: `${SHOTS}/1-all-my-tasks-light.png` });
    await kept.locator('.task-check').uncheck();
    await olive.locator('.task-info', { hasText: 'open again' }).waitFor({ timeout: 6000 });
    const [bins2] = await api('u-org', `/tasks?list_id=eq.${fl.id}&title=eq.${encodeURIComponent(t('Order more bins'))}&select=done`);
    expect('Unticking reopens it', bins2.done === false && !(await kept.getAttribute('class')).includes('is-done'));
    // A repeating task: ticked, its next one comes in.
    await row(olive, t('Draft the sponsor letter')).locator('.task-check').check();
    await olive.locator('.task-info', { hasText: 'next one' }).waitFor({ timeout: 6000 });
    await olive.locator('.mytask:not(.is-done)', { hasText: t('Draft the sponsor letter') }).waitFor({ timeout: 6000 }).catch(() => {});
    expect('Ticking a weekly task brings the next one in, a week later', await row(olive, t('Draft the sponsor letter')).count() === 2
      && await olive.locator('.mytask:not(.is-done)', { hasText: t('Draft the sponsor letter') }).locator('xpath=ancestor::section[1]').getAttribute('aria-labelledby') === 'mytask-later');

    // Alex (dark) has the view open; Olive assigns him a task in the #festival list: it appears live.
    await openMine(alex);
    await olive.getByRole('button', { name: new RegExp(`Open the list ${t('Gate crew')}`) }).first().click();
    await olive.waitForSelector('.task-add');
    expect('The list button opens the list', (await olive.locator('.docs-title').inputValue()) === t('Gate crew'));
    await olive.locator('#task-new').fill(t('Check the generator'));
    await olive.locator('#task-new-who').selectOption({ label: 'Alex (test admin)' });
    await olive.locator('#task-new-due').fill(day(0));
    await olive.getByRole('button', { name: 'Add task' }).click();
    expect('Alex sees the new task in All my tasks live, under Today', await row(alex, t('Check the generator')).waitFor({ timeout: 8000 }).then(() => true).catch(() => false)
      && await groupOf(alex, t('Check the generator')) === 'mytask-today');
    expect('Alex does not see Olive\'s tasks', await row(alex, t('Fix the gate sign')).count() === 0);
    await alex.screenshot({ path: `${SHOTS}/2-all-my-tasks-dark.png` });

    // Pat (viewer in #festival): from her Home widget, only her own, and she may tick them.
    await pat.locator('#tab-home').click(); await pat.waitForSelector('.widgets');
    if (await pat.locator('.widget:has(h3:has-text("Your open tasks"))').count() === 0) {
      await pat.getByRole('button', { name: 'Customize' }).click();
      await pat.getByLabel('Your open tasks').check();
      await pat.getByRole('button', { name: 'Done' }).click();
    }
    const w = pat.locator('.widget:has(h3:has-text("Your open tasks"))');
    await w.locator('.widget-row').first().waitFor({ timeout: 8000 });
    expect('Home widget: Pat sees her counts by due date', /Today[\s\S]*task/.test(await w.innerText()) && /Tomorrow/.test(await w.innerText()), await w.innerText());
    await w.getByRole('button', { name: 'Open all my tasks' }).click();
    await pat.waitForSelector('.mytasks');
    await row(pat, t('Buy sunscreen')).waitFor({ timeout: 8000 });
    expect('Pat sees her #festival and Personal tasks', await row(pat, t('Hang the banners')).count() === 1 && await row(pat, t('Count the cones')).count() === 1);
    expect('Pat sees nothing of Organizers or Olive\'s tasks', await pat.locator('.mytask', { hasText: TAG }).count() === 3
      && !(await pat.locator('.mytasks').innerText()).includes('#organizers'));
    await row(pat, t('Hang the banners')).locator('.task-check').check();
    await pat.locator('.task-info', { hasText: 'is done' }).waitFor({ timeout: 6000 });
    const [hb] = await api('u-org', `/tasks?list_id=eq.${fl.id}&title=eq.${encodeURIComponent(t('Hang the banners'))}&select=done`);
    expect('Pat (viewer) ticks her own task off in place', hb.done === true && (await row(pat, t('Hang the banners')).getAttribute('class')).includes('is-done'));
    await pat.screenshot({ path: `${SHOTS}/3-viewer-all-my-tasks.png` });
    await row(pat, t('Count the cones')).locator('.mytask-list').click();
    await pat.waitForSelector('.tasks');
    expect('Her list button opens the #festival list, read-only for her', await pat.locator('.docs-hint', { hasText: 'You can read this list' }).count() === 1 && await pat.locator('.task-add').count() === 0);
  } catch (e) {
    failed += 1; out(`FAIL ${e.message.split('\n')[0]}`);
    for (const [i, pg] of b.contexts().flatMap((c) => c.pages()).entries()) await pg.screenshot({ path: `${SHOTS}/all-my-tasks-failed-${i}.png` }).catch(() => {});
  }
  expect('No page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  out(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
