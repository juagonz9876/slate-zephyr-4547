// Draws every screen, form and question with every saved version's data, and hands each to `check(name, html)`.
// The screens are loaded here and not before, because they read their words while they load.

export async function drawAll(check) {
  const [B, V, G, TV, DV, PV, CV, IV, SV, H, W, IO, { COLORS, ICONS }, { releases }] = await Promise.all(['../js/engine.js', '../js/views.js', '../js/gate.js', '../js/tab-views.js', '../js/debt-views.js', '../js/plan-views.js',
    '../js/cash-views.js', '../js/interest-views.js', '../js/statement-views.js', '../js/help.js', '../js/welcome.js', '../js/in-out.js', '../js/seed.js', '../tools/releases.mjs'].map((f) => import(f)));

  const day = '2027-01-08';
  const all = ['payday', 'payouts', 'weekly', 'cushion', 'reset', 'lending', 'statements', 'interest', 'owing', 'payoff', 'cash', 'checklist', 'totals', 'protect', 'inout'];
  // Everything typed by a person becomes numbers, so any letter left on a screen was written by the app.
  let n = 0;
  const blank = (s) => {
    const names = [...s.envelopes, ...s.categories, ...s.people, ...s.debts, ...s.plans, ...s.quickAdds, ...s.scheduledPayouts];
    names.forEach((x) => { x.name = `${++n}`; });
    [...s.history, ...s.tabEntries, ...s.debts, ...s.plans, ...s.quickAdds].forEach((x) => { if (x.note) x.note = `${++n}`; x.edits?.forEach((e) => { if (e.note) e.note = `${++n}`; if (e.name) e.name = `${++n}`; }); });
    s.people.forEach((p) => { if (p.terms) { p.terms.text = `${++n}`; p.terms.edits?.forEach((e) => { e.text = `${++n}`; }); } });
    s.debts.concat(s.plans).forEach((d) => d.entries.forEach((e) => { if (e.note) e.note = `${++n}`; }));
    return s;
  };
  for (const { state: old, version } of releases) {
    for (const mode of ['as saved', 'all on', 'all off', 'monthly']) {
      const s = blank(B.openSaved(JSON.stringify(old)));
      if (mode === 'all on' || mode === 'monthly') all.forEach((f) => { if (!B.hasFeature(s, f)) B.setFeature(s, f, true, day); });
      if (mode === 'all off') Object.keys(s.settings.features).forEach((f) => { s.settings.features[f] = false; });
      if (mode === 'monthly') s.settings.paySchedule = { frequency: 'monthly', days: [31] };
      const label = `${version}, ${mode}`;
      const filter = { search: '', period: B.budgetPeriod(s, day).start, categoryId: '', envelopeId: '', historySearch: '', historyEnvelopeId: '', historyFrom: '', historyTo: '' };
      const none = { ...filter, search: 'zzz', historySearch: 'zzz' };
      const pay = { payCents: 90000, date: day, askCents: {}, shortIds: [] };
      const form = { step: 'amount', payText: '', askText: {}, ...pay };
      check(`${label}, bar`, V.tabBar(s, 'home'));
      check(`${label}, home`, V.home(s, day));
      for (const lastBackupAt of [null, '2026-12-30']) for (const passcodeChanged of [false, true]) check(`${label}, home, backup`, V.home({ ...s, isSample: false, settings: { ...s.settings, lastBackupAt, passcodeChanged, backupEvery: 7 } }, day));
      check(`${label}, home, sample`, V.home({ ...s, isSample: true }, day));
      check(`${label}, home, empty`, V.home({ ...s, envelopes: [], history: [], tabEntries: [], debts: [], plans: [], quickAdds: [], scheduledPayouts: [], cash: { start: 'bank', moves: [], checklists: [] }, settings: { ...s.settings, spendingEnvelopeId: null } }, day));
      for (const f of [filter, none, { ...none, historyFrom: '2027-01-02', historyTo: '2027-01-01' }]) { check(`${label}, spending`, V.spending(s, f, day)); check(`${label}, history`, V.history(s, f, day, 5)); }
      check(`${label}, settings`, V.settings(s, day, '1.0.0'));
      for (const id of ['envelopes', 'features', 'security', 'start-over', 'whats-new']) for (const level of ['strong', 'short', 'none']) check(`${label}, ${id}`, V.settingsPage(s, id, day, level));
      for (const photo of [true, false]) { s.settings.appearance.photo = photo; check(`${label}, look`, V.appearance(s, false, false)); }
      for (const reset of [{ to: 'ask', mode: 'fixed', amountCents: 500 }, { to: 'leave', mode: 'all', amountCents: 0 }]) check(`${label}, leftovers`, V.settingsPage({ ...s, settings: { ...s.settings, reset: { ...s.settings.reset, ...reset } } }, 'features', day));
      check(`${label}, payday`, V.payday(s, form, null, day));
      for (const payCents of [100, 90000]) {
        const plan = B.previewPayday(s, { ...pay, payCents });
        for (const step of ['ask', 'short', 'preview']) check(`${label}, payday ${step}`, V.payday(s, { ...form, payCents, step, duplicate: true }, plan, day));
      }
      for (const e of s.envelopes) {
        check(`${label}, envelope`, V.envelope(s, e.id, day, 2));
        check(`${label}, envelope form`, V.envelopeSheet(s, e, COLORS, ICONS));
        for (const cents of [null, 1, 99_999_900]) check(`${label}, afford`, V.affordResult(s, e.id, cents));
        for (const dir of ['in', 'out']) check(`${label}, move`, V.moveSheet(s, e, dir, day));
        const draft = structuredClone(s);
        draft.envelopes.find((x) => x.id === e.id).balanceCents = -100;
        check(`${label}, below zero`, V.home(draft, day));
        const warning = V.warningFor(s, draft);
        if (warning) check(`${label}, warning`, `<p>${warning.title}</p><p>${warning.message}</p>`);
      }
      for (const entry of s.history) check(`${label}, ${entry.type}`, V.entrySheet(s, entry, day));
      const pending = { period: B.budgetPeriod(s, day), leftoverCents: 900, suggestedCents: 500, latePayCents: 100 };
      const [one, two] = B.activeEnvelopes(s).map((e) => e.id);
      for (const [fromId, toId] of [[null, null], [one, null], [one, two]]) check(`${label}, leftover`, V.leftoverSheet({ ...s, settings: { ...s.settings, spendingEnvelopeId: fromId } }, { ...pending, fromId, toId }));
      for (const sheet of [V.purchaseSheet(s, day), V.transferSheet(s, one, day), V.quickSheet(s, {}), V.quickMoreSheet(s), V.leftSheet(s), V.affordSheet(s), V.categorySheet({ name: '1', color: COLORS[0] }, COLORS), V.categorySheet(s.categories[0], COLORS),
        V.payoutSheet(s, { name: '1', dayOfMonth: 1 }), V.scheduleSheet(s, day), V.resetSheet(s), IO.onePage(s, IO.newDraft(), day), IO.severalPage(s, IO.newDraft('out'), day)]) check(`${label}, form`, sheet);
      if (mode === 'all on') {
        for (const x of [TV.owedToMe(s, day), DV.iOwe(s, day), PV.planList(s, day), CV.totalPage(s, day), CV.startSheet(), CV.eachSheet(s), DV.debtSheet(s, null, day), PV.planSheet(null, day), TV.lendSheet(s, {}, day)]) check(`${label}, newer screens`, x);
        for (const p of s.people) for (const x of [TV.personTab(s, p.id, day), IV.interestScreen(s, p.id, day), SV.statement(s, p.id, {}, day)]) check(`${label}, person`, x);
        for (const d of s.debts) check(`${label}, debt`, DV.debtPage(s, d.id, day));
        for (const p of s.plans) check(`${label}, plan`, PV.planPage(s, p.id, day));
      }
    }
  }
  for (const restart of [true, false]) { check('setup', G.setup(restart, day)); check('first backup', G.firstBackup(restart)); check('lock choice', G.welcome(restart)); check('problem', G.updateFailed('1', restart)); }
  for (const level of ['strong', 'short', 'none', 'backup', undefined]) { check('locked', G.locked(level)); check('backup login', G.backupLogin(level)); check('lock fields', G.lockFields(level, true, G.currentPasscode(level))); }
  for (const value of ['now', 'old', 5, 60, 1440]) check('lock again after', G.lockAfterField(value, ''));
  for (const x of [G.elsewhere(), G.blocked(), G.backupPasswordFields, G.ownSheet(1), H.help(undefined, ''), ...H.topics.map((x) => H.help(x.id, '')), ...[0, 1, 2, 3].map((i) => W.welcomeScreen(i))]) check('other', x);
}
