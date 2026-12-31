// "Payoff plans": the calculator, payment dates, payments, undo, and the check before every save. All names and amounts are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as P from '../js/plans.js';
import * as V from '../js/views.js';
import * as W from '../js/plan-views.js';
import { addDays, addMonths, isDate } from '../js/dates.js';
import { newBudget } from '../js/seed.js';
import { findEntries } from '../js/search.js';
import { choicesFor, buildStatement } from '../js/statement.js';
import * as T from '../js/tabs.js';

const DAY = '2026-12-18';
const [SAVE, SPEND, FUN] = ['env-savings', 'env-spending', 'env-fun'];
const on = { date: DAY, today: DAY };
function budget(payoff = true) {
  const s = newBudget('2026-12-01', { envelopes: ['savings', 'spending', 'fun'].map((key) => ({ key })) });
  B.setFeature(s, 'payoff', payoff, DAY);
  B.deposit(s, { envelopeId: SAVE, amountCents: 100000, date: '2026-12-01', today: DAY });
  B.deposit(s, { envelopeId: SPEND, amountCents: 20000, date: '2026-12-01', today: DAY });
  return s;
}
const FORM = { name: 'Sofa', totalCents: 40000, start: '2026-12-11', months: 6, deadline: '2027-06-11', every: 'weekly', target: '2027-04-11', first: DAY, today: DAY };
const plan = (s, changes = {}) => P.addPlan(s, { ...FORM, ...changes });
const edit = (s, x, changes) => P.editPlan(s, x.id, { ...FORM, name: x.name, totalCents: x.totalCents, start: x.start, months: x.months, deadline: x.deadline, every: x.every, target: x.target, ...changes });
const pay = (s, x, amountCents, envelopeId = SPEND, changes = {}) => P.payPlan(s, x.id, { ...on, amountCents, envelopeId, ...changes });
const bal = (s, id) => B.getEnvelope(s, id).balanceCents;
const good = (s) => B.checkState(JSON.parse(JSON.stringify(s)));
const money = (s) => JSON.stringify([s.envelopes.map((e) => e.balanceCents), B.leftToSpend(s).cents, s.history.length]);
const facts = (s) => JSON.stringify([s.envelopes.map((e) => e.balanceCents), B.leftToSpend(s).cents, P.totalOnPlans(s),
  s.plans.map((x) => [!!x.voided, x.name, x.totalCents, x.start, x.deadline, x.target, x.every, P.planSums(x), P.planDates(x, DAY)])]);
const refused = (s, change, message) => {
  const copy = structuredClone(s);
  assert.throws(() => change(copy), (e) => e instanceof B.BudgetError && message.test(e.message), String(message));
};
const total = (list) => list.reduce((sum, d) => sum + d.cents, 0);

// ---------- A second calculator, written on its own. Never make js/plans.js use it, or the other way around. ----------

/** Walks every day of the plan and counts the ones that are payment days. Then it hands out the money one cent at a time. */
function slowly({ cents, start, first, every, target }) {
  const [, , startDay] = start.split('-').map(Number);
  const [, , firstDay] = first.split('-').map(Number);
  const lastOf = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  const days = [];
  const d = new Date(`${first}T00:00:00Z`);
  const wanted = firstDay === lastOf(d) && startDay > firstDay ? startDay : firstDay;
  for (let n = 0; d.toISOString().slice(0, 10) <= target; n++, d.setUTCDate(d.getUTCDate() + 1)) {
    const hit = every === 'monthly' ? d.getUTCDate() === Math.min(wanted, lastOf(d)) : n % (every === 'weekly' ? 7 : 14) === 0;
    if (hit) days.push(d.toISOString().slice(0, 10));
  }
  let each = Math.floor(cents / days.length);
  while (each * days.length < cents) each += 1;
  const schedule = [];
  for (let left = cents; left > 0; left -= each) schedule.push({ date: days[schedule.length], cents: Math.min(each, left) });
  return { each, schedule };
}

test('calculator: the four worked examples, with every finish date', () => {
  const examples = [
    [{ totalCents: 40000, start: '2027-01-01', months: 6, every: 'weekly' }, '2027-01-08', [[25, 1600, 1600], [21, 1905, 1900], [17, 2353, 2352]]],
    [{ totalCents: 100000, start: '2027-01-31', months: 12, every: 'monthly' }, '2027-02-28', [[12, 8334, 8326], [11, 9091, 9090], [10, 10000, 10000]]],
    [{ totalCents: 250000, start: '2027-03-15', months: 24, every: 'biweekly' }, '2027-03-29', [[52, 4808, 4792], [50, 5000, 5000], [48, 5209, 5177]]],
    [{ totalCents: 90000, alreadyPaidCents: 25000, start: '2027-01-01', months: 12, every: 'monthly', today: '2027-04-10' }, '2027-05-01', [[9, 7223, 7216], [8, 8125, 8125], [7, 9286, 9284]]],
  ];
  for (const [input, first, answers] of examples) {
    const today = input.today ?? input.start;
    const deadline = P.deadlineOf(input.start, input.months);
    assert.equal(P.firstPayment(input.start, input.every, today), first);
    const found = P.workOut({ ...input, deadline, target: deadline, first, today });
    assert.deepEqual(P.compare(found).map((x) => [x.count, x.each, x.last]), answers);
    for (const x of P.compare(found)) assert.equal(x.each * (x.count - 1) + x.last, input.totalCents - (input.alreadyPaidCents ?? 0));
  }
  // $400 over 6 months, paid weekly, done by month 4
  const four = P.workOut({ totalCents: 40000, start: '2027-01-01', months: 6, deadline: '2027-07-01', every: 'weekly', target: '2027-05-01', first: '2027-01-08', today: '2027-01-01' });
  assert.deepEqual([four.plan.count, four.plan.each, four.plan.last, four.plan.lastDate, four.deadline], [17, 2353, 2352, '2027-04-30', '2027-07-01']);
});

test('calculator: never short, never higher than needed, and the same as a second calculator', () => {
  let seed = 5;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  for (let i = 0; i < 1500; i++) {
    const start = addDays('2027-01-01', random(1500));
    const months = [6, 12, 24, 1 + random(40)][random(4)];
    const every = P.EVERY[random(3)];
    const cents = [1 + random(60), 1 + random(30000), 1 + random(2000000)][random(3)];
    const first = random(2) ? P.firstPayment(start, every, start) : addDays(start, random(20));
    const target = random(2) ? P.deadlineOf(start, months) : addDays(first, random(400));
    const input = { cents, start, first, every, target };
    if (target < first) continue;
    const { each, count, last, schedule } = P.calculate(input);
    assert.deepEqual({ each, schedule }, slowly(input), JSON.stringify(input));
    assert.equal(total(schedule), cents);
    assert.ok(last > 0 && last <= each && count === schedule.length && schedule.at(-1).date <= target);
    const dates = slowly({ ...input, cents: 1e8 }).schedule.length;
    assert.ok(each === 1 || (each - 1) * dates < cents, 'one cent less would be short');
  }
});

test('calculator: month ends, leap years, tiny amounts and other lengths', () => {
  const dates = (start, months, first = P.firstPayment(start, 'monthly', start)) => P.calculate({ cents: 1e6, start, first, every: 'monthly', target: P.deadlineOf(start, months) }).schedule.map((d) => d.date);
  assert.deepEqual(dates('2027-01-31', 4), ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  assert.deepEqual(dates('2027-12-31', 3), ['2028-01-31', '2028-02-29', '2028-03-31']); // a leap year
  assert.deepEqual(dates('2028-02-29', 12).at(-1), '2029-02-28');
  assert.deepEqual(dates('2027-01-10', 3, '2027-01-30'), ['2027-01-30', '2027-02-28', '2027-03-30']); // a first date picked by hand keeps its own day
  assert.deepEqual([P.monthsEarly('2027-08-31', '2028-02-29', 1), P.monthsEarly('2027-08-31', '2028-02-29', 2)], ['2028-01-31', '2027-12-31']);
  assert.equal(addMonths('2027-01-15', -13), '2025-12-15');
  const tiny = P.calculate({ cents: 3, start: DAY, first: DAY, every: 'weekly', target: '2027-06-18' });
  assert.deepEqual([tiny.each, tiny.count, tiny.last], [1, 3, 1]); // no payment is ever $0.00
  assert.deepEqual(P.calculate({ cents: 5000, start: DAY, first: DAY, every: 'monthly', target: DAY }).schedule, [{ date: DAY, cents: 5000 }]);
});

test('calculator: a target before the first payment is refused, on the form and when saving', () => {
  const s = budget();
  const early = { first: '2027-01-08', target: '2027-01-07' };
  const message = /Your target date, Jan 7, 2027, is before the first payment on Jan 8, 2027\. Pick a later target date or an earlier first payment\./;
  refused(s, (c) => plan(c, early), message);
  assert.match(String(W.planAnswer({ ...FORM, ...early })), message);
  assert.deepEqual(s.plans, []);
  const x = plan(s, { ...early, target: early.first }); // the same day is fine: one payment
  assert.deepEqual(x.schedule, [{ date: '2027-01-08', cents: 40000 }]);
  refused(s, (c) => edit(c, x, { again: true, ...early }), message);
  good(s);
});

test('plans: mistakes in the form are explained', () => {
  const s = budget();
  refused(s, (c) => plan(c, { name: ' ' }), /what the plan is for/);
  refused(s, (c) => plan(c, { totalCents: 0 }), /above/);
  for (const months of [0, 1.5, NaN, 121]) refused(s, (c) => plan(c, { months }), /from 1 to 120 months/);
  refused(s, (c) => plan(c, { every: 'daily' }), /how often/);
  refused(s, (c) => plan(c, { target: '' }), /valid date/);
  refused(s, (c) => plan(c, { deadline: '2026-12-11' }), /after the start date/);
  refused(s, (c) => plan(c, { target: '2027-06-12' }), /after the plan’s real deadline, Jun 11, 2027/);
  refused(s, (c) => plan(c, { first: '2026-12-17' }), /can’t be before today/);
  refused(s, (c) => plan(c, { alreadyPaidCents: 40001 }), /already paid/);
  const x = plan(s);
  refused(s, (c) => pay(c, x, 100, ''), /Choose which envelope/);
  refused(s, (c) => pay(c, x, 100, SPEND, { date: '2026-12-19' }), /future/);
  refused(s, (c) => pay(c, x, 40001), /Only \$400\.00 is left on “Sofa”/);
});

test('plans: a plan never changes Left to spend or an envelope by itself. Only payments do', () => {
  const s = budget();
  const start = money(s);
  const same = (what) => { assert.equal(money(s), start, what); good(s); };
  const x = plan(s, { alreadyPaidCents: 5000 }); same('adding');
  edit(s, x, { name: 'Laptop', deadline: '2027-06-20' }); same('renaming and correcting the deadline');
  edit(s, x, { again: true, totalCents: 90000, every: 'monthly' }); same('spreading again');
  P.movePlanDate(s, x.id, 2, '2027-01-20', DAY); same('moving a date');
  const old = pay(s, x, 500, null); same('a payment from before using the app');
  P.voidPlanEntry(s, old.id); same('deleting that');
  P.voidPlan(s, x.id); same('deleting the plan');
  P.undoPlan(s, x.id); same('bringing it back');
  assert.equal(B.canAfford(s, SPEND, 20000).enough, true);
  pay(s, x, 4000);
  assert.deepEqual([bal(s, SPEND), B.leftToSpend(s).cents, bal(s, SAVE)], [16000, 16000, 100000]);
  good(s);
});

test('plans: each date is upcoming, due today, overdue or paid, and payments cover the oldest first', () => {
  const s = budget();
  const x = plan(s, { totalCents: 4000, target: '2027-01-08' });
  assert.deepEqual(x.schedule.map((d) => [d.date, d.cents]), [[DAY, 1000], ['2026-12-25', 1000], ['2027-01-01', 1000], ['2027-01-08', 1000]]);
  const statuses = (today) => P.planDates(x, today).map((d) => d.status);
  assert.deepEqual(statuses('2026-12-17'), ['upcoming', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(statuses(DAY), ['due', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(statuses('2026-12-19'), ['overdue', 'upcoming', 'upcoming', 'upcoming']);
  assert.deepEqual(P.attention(x, '2026-12-25'), { dueCents: 1000, overdueCents: 1000, overdueCount: 1 });
  assert.equal(P.suggestPlanPayment(s, x, '2026-12-25').amountCents, 2000);
  pay(s, x, 1500);
  assert.deepEqual(P.planDates(x, DAY).map((d) => [d.status, d.left]), [['paid', 0], ['upcoming', 500], ['upcoming', 1000], ['upcoming', 1000]]);
  assert.deepEqual(P.suggestPlanPayment(s, x, DAY), { amountCents: 500, envelopeId: SPEND });
  assert.deepEqual(P.planSums(x), { paid: 1500, left: 2500 });
  pay(s, x, 2500);
  assert.deepEqual(statuses('2028-01-01'), ['paid', 'paid', 'paid', 'paid']);
  refused(s, (c) => pay(c, x, 1), /Nothing is left/);
  good(s);
});

test('plans: Home speaks up only when something is due today or overdue, and only when switched on', () => {
  const s = budget();
  const x = plan(s, { totalCents: 4000, target: '2027-01-08', first: '2026-12-25' });
  const home = (today) => String(V.home(s, today));
  assert.doesNotMatch(home(DAY), /plan-pay|overdue|due today/);
  assert.match(home(DAY), /data-to="plans">\s*<span class="grow">Payoff plans<\/span><span class="muted">\$40\.00/);
  assert.match(home('2026-12-25'), /class="notice ">[\s\S]*?\$13\.34 is due today[\s\S]*?data-act="plan-pay"/);
  assert.match(home('2027-01-02'), /class="notice alert"><strong>Sofa<\/strong>[\s\S]*?\$26\.68 is overdue \(2 payments\)/);
  pay(s, x, 4000);
  assert.doesNotMatch(home('2027-02-01'), /plan-pay|overdue/);
  B.setFeature(s, 'payoff', false, DAY);
  assert.doesNotMatch(home('2027-02-01'), /payoff/i);
  for (const f of ['payoff', 'lending', 'owing']) B.setFeature(s, f, true, DAY);
  assert.match(home(DAY), /<h2>Debts and totals<\/h2><ul class="rows"><li><button[^>]*data-to="owed-to-me"[\s\S]*?data-to="i-owe"[\s\S]*?data-to="plans"/);
});

test('plans: moving a date, also past the deadline, and the part that is paid stays', () => {
  const s = budget();
  const x = plan(s, { totalCents: 4000, target: '2027-01-08' });
  pay(s, x, 1400);
  P.movePlanDate(s, x.id, 1, '2027-01-05', DAY);
  assert.deepEqual(P.planDates(x, DAY).map((d) => [d.date, d.cents, d.left]), [[DAY, 1000, 0], ['2026-12-25', 400, 0], ['2027-01-01', 1000, 1000], ['2027-01-05', 600, 600], ['2027-01-08', 1000, 1000]]);
  assert.doesNotMatch(String(W.planPage(s, x.id, DAY)), /dated after/);
  P.movePlanDate(s, x.id, 4, '2027-06-12', DAY);
  assert.match(String(W.planPage(s, x.id, DAY)), /dated after the plan’s real deadline, Jun 11, 2027/);
  refused(s, (c) => P.movePlanDate(c, x.id, 0, '2027-01-05', DAY), /already paid/);
  refused(s, (c) => P.movePlanDate(c, x.id, 2, '2026-12-17', DAY), /today or a later/);
  refused(s, (c) => P.movePlanDate(c, x.id, 2, '', DAY), /valid date/);
  assert.equal(P.movePlanDate(s, x.id, 2, '2027-01-01', DAY).edits.length, 2); // the same date changes nothing
  P.undoPlan(s, x.id);
  assert.equal(x.schedule.at(-1).date, '2027-01-08');
  good(s);
});

test('plans: spreading again keeps what is paid, and nothing changes the schedule by itself', () => {
  const s = budget();
  const x = plan(s, { totalCents: 4000, target: '2027-01-08' });
  const before = JSON.stringify(x.schedule);
  pay(s, x, 2500); // ahead: covers two dates and half of the third
  assert.equal(JSON.stringify(x.schedule), before);
  edit(s, x, { name: 'Couch' });
  assert.equal(JSON.stringify(x.schedule), before);
  edit(s, x, { again: true, totalCents: 5500, first: '2026-12-20', target: '2027-01-03' });
  assert.deepEqual(P.planDates(x, DAY).map((d) => [d.date, d.cents, d.status]),
    [[DAY, 1000, 'paid'], [DAY, 1000, 'paid'], [DAY, 500, 'paid'], ['2026-12-20', 1000, 'upcoming'], ['2026-12-27', 1000, 'upcoming'], ['2027-01-03', 1000, 'upcoming']]);
  refused(s, (c) => edit(c, x, { again: true, totalCents: 2499 }), /\$25\.00 is already paid/);
  refused(s, (c) => edit(c, x, { deadline: '2027-01-02' }), /after the plan’s real deadline/);
  edit(s, x, { again: true, totalCents: 2500 }); // a refund can finish it
  assert.deepEqual([P.planSums(x).left, total(x.schedule)], [0, 2500]);
  P.undoPlan(s, x.id);
  assert.equal(P.planSums(x).left, 3000);
  good(s);
});

test('plans: every change can be undone, and everything can be deleted and brought back', () => {
  const s = budget();
  const x = plan(s, { alreadyPaidCents: 500 });
  const paid = pay(s, x, 3000);
  const gone = pay(s, x, 700);
  const round = (change, undo) => {
    const was = facts(s);
    change();
    assert.notEqual(facts(s), was);
    good(s);
    undo();
    assert.equal(facts(s), was);
    good(s);
  };
  round(() => P.editPlanEntry(s, paid.id, { ...on, amountCents: 4000, envelopeId: SAVE }), () => P.undoPlanEntry(s, paid.id));
  round(() => P.editPlanEntry(s, paid.id, { ...on, amountCents: 3000, envelopeId: null }), () => P.undoPlanEntry(s, paid.id));
  for (const e of x.entries) round(() => P.voidPlanEntry(s, e.id), () => P.undoPlanEntry(s, e.id));
  round(() => edit(s, x, { name: 'Bed', deadline: '2027-07-01' }), () => P.undoPlan(s, x.id));
  round(() => edit(s, x, { again: true, totalCents: 50000, every: 'monthly' }), () => P.undoPlan(s, x.id));
  round(() => P.movePlanDate(s, x.id, 6, '2027-05-05', DAY), () => P.undoPlan(s, x.id));
  P.voidPlanEntry(s, gone.id);
  round(() => P.voidPlan(s, x.id), () => P.undoPlan(s, x.id));
  assert.ok(gone.voided && !paid.voided); // what was deleted before the plan stays deleted
  P.voidPlan(s, x.id);
  assert.deepEqual([bal(s, SAVE), bal(s, SPEND), P.totalOnPlans(s)], [100000, 20000, 0]);
  refused(s, (c) => pay(c, x, 100), /deleted/);
  refused(s, (c) => P.undoPlanEntry(c, gone.id), /deleted/);
  refused(s, (c) => edit(c, x, {}), /deleted/);
  refused(s, (c) => P.movePlanDate(c, x.id, 5, '2027-05-05', DAY), /deleted/);
});

test('plans: its history changes only from Payoff plans, and archived envelopes stay as they are', () => {
  const s = budget();
  const x = plan(s);
  B.deposit(s, { envelopeId: FUN, amountCents: 500, ...on });
  const paid = pay(s, x, 500, FUN);
  const h = s.history.find((e) => e.type === 'plan');
  refused(s, (c) => B.voidEntry(c, h.id), /belongs to Payoff plans/);
  refused(s, (c) => B.undoChange(c, h.id), /belongs to Payoff plans/);
  refused(s, (c) => B.editEntry(c, h.id, { ...on, amountCents: 1, note: '' }), /belongs to Payoff plans/);
  B.archiveEnvelope(s, FUN);
  refused(s, (c) => P.voidPlanEntry(c, paid.id), /Bring Fun back/);
  refused(s, (c) => P.voidPlan(c, x.id), /Bring Fun back/);
  refused(s, (c) => pay(c, x, 100, FUN), /Choose which envelope/);
  assert.equal(P.suggestPlanPayment(s, x, DAY).envelopeId, '');
  good(s);
});

test('plans: the switch starts off, and can’t hide what is left', () => {
  const s = budget(false);
  assert.equal(newBudget(DAY, { envelopes: [{ key: 'savings' }] }).settings.features.payoff, false);
  refused(s, (c) => plan(c), /Turn on Payoff plans/);
  B.setFeature(s, 'payoff', true, DAY);
  const x = plan(s, { totalCents: 10000 });
  assert.throws(() => B.setFeature(s, 'payoff', false, DAY), (e) => /\$100\.00 is left on “Sofa”/.test(e.message) && e.links[0].to === `plan/${x.id}`);
  const p = pay(s, x, 10000);
  B.setFeature(s, 'payoff', false, DAY);
  good(s);
  refused(s, (c) => P.voidPlanEntry(c, p.id), /Turn on Payoff plans/);
});

test('plans: in History and search, but never in Spending totals or statements', () => {
  const s = budget();
  B.setFeature(s, 'lending', true, DAY);
  B.setFeature(s, 'statements', true, DAY);
  const { personId } = T.lend(s, { ...on, newName: 'Riley', envelopeId: SAVE, amountCents: 900, note: 'Lunch' });
  B.addPurchase(s, { ...on, envelopeId: SPEND, amountCents: 700, note: 'Lunch', categoryId: 'cat-food' });
  const everything = Object.fromEntries(choicesFor(s, personId, DAY).map((key) => [key, true]));
  const others = () => JSON.stringify([B.summarize(s, B.findPurchases(s)), buildStatement(s, personId, everything, DAY), s.debts]);
  const before = others();
  pay(s, plan(s, { name: 'Riley’s sofa' }), 2353);
  assert.equal(others(), before);
  const found = (search) => findEntries(s, { search }, DAY).map((h) => h.type);
  assert.deepEqual([found('sofa'), found('plan'), found('23.53')], [['plan'], ['plan'], ['plan']]);
  assert.match(String(V.home(s, DAY)), /Plan payment: Riley’s sofa/);
});

test('plans: the screens and forms show what matters, and names never run as code', () => {
  const s = budget();
  const x = plan(s, { name: '<img src=x>' });
  const page = String(W.planPage(s, x.id, DAY));
  assert.match(page, /Your target date[\s\S]*?Apr 11, 2027[\s\S]*?114 days left[\s\S]*?real deadline[\s\S]*?Jun 11, 2027[\s\S]*?175 days left/);
  assert.match(page, /deferred interest/);
  assert.match(page, /due today/);
  assert.equal(page.match(/data-act="plan-date"/g).length, 17);
  pay(s, x, 3000);
  const done = plan(s, { name: 'Done', totalCents: 100, alreadyPaidCents: 100 });
  const old = plan(s, { name: 'Old' });
  P.voidPlan(s, old.id);
  const list = String(W.planList(s, DAY));
  assert.match(list, /Finished or deleted \(2\)/);
  assert.equal(list.match(/data-act="plan-pay"/g).length, 1);
  const pages = [list, ...s.plans.map((d) => W.planPage(s, d.id, DAY)), W.planSheet(null, DAY), W.planSheet(x, DAY), W.planSheet(done, DAY), W.planPaySheet(s, x, DAY), W.planDateSheet(x, P.planDates(x, DAY)[3]),
    W.planAnswer(null), W.planAnswer({ ...FORM, alreadyPaidCents: 0 }), W.planAnswer({ ...FORM, first: DAY }, x), W.planAnswer(FORM, done), ...x.entries.map((e) => W.planEntrySheet(s, x, e, DAY)),
    W.planEntrySheet(s, x, { ...x.entries[0], voided: true }, DAY)].join('');
  assert.doesNotMatch(pages, /<img|undefined|NaN|\[object/);
  assert.match(String(W.planAnswer(FORM)), /\$23\.53[\s\S]*?17 payments in total\. The last one is \$23\.52\.[\s\S]*?By the deadline[\s\S]*?26 payments/);
  assert.match(String(W.planPage(s, old.id, DAY)), /data-act="plan-back"/);
  assert.doesNotMatch(String(W.planPage(s, old.id, DAY)), /data-act="plan-(pay|date|edit)"/);
  assert.doesNotMatch(String(W.planPage(s, done.id, DAY)), /data-act="plan-pay"/);
});

test('plans: a reset clears the plans with their history, and a budget with only a plan needs a backup', () => {
  const s = newBudget(DAY, { envelopes: [{ key: 'savings' }] });
  B.setFeature(s, 'payoff', true, DAY);
  assert.equal(B.backupDue(s, DAY), null);
  plan(s);
  assert.equal(B.backupDue(s, DAY), 'never');
  pay(s, s.plans[0], 100, SAVE);
  B.resetToEmpty(s, DAY);
  assert.deepEqual([s.plans, s.history], [[], []]);
  good(s);
});

test('plans: anything that doesn’t add up is never saved', () => {
  const s = budget();
  const x = plan(s);
  pay(s, x, 3000);
  pay(s, x, 1000, null);
  const damages = {
    'paid past the total': (c) => { c.plans[0].totalCents = 3999; c.plans[0].schedule = [{ date: DAY, cents: 3999 }]; },
    'dates under the total': (c) => { c.plans[0].schedule.pop(); },
    'dates past the total': (c) => { c.plans[0].schedule[0].cents += 1; },
    'dates out of order': (c) => { c.plans[0].schedule.reverse(); },
    'a payment date of $0.00': (c) => { c.plans[0].schedule.push({ date: '2027-06-01', cents: 0 }); },
    'payment changed on one side': (c) => { c.plans[0].entries[0].amountCents += 1; },
    'history changed on one side': (c) => { const h = c.history.find((e) => e.type === 'plan'); h.amountCents -= 1; B.getEnvelope(c, h.envelopeId).balanceCents -= 1; },
    'payment date changed on one side': (c) => { c.plans[0].entries[0].date = '2026-12-02'; },
    'payment removed': (c) => { c.plans[0].entries.shift(); },
    'plan removed': (c) => { c.plans = []; },
    'history removed': (c) => { c.history.splice(c.history.findIndex((e) => e.type === 'plan'), 1); B.getEnvelope(c, SPEND).balanceCents += 3000; },
    'history twice': (c) => { c.history.push({ ...c.history.find((e) => e.type === 'plan'), id: 'h-twice' }); B.getEnvelope(c, SPEND).balanceCents -= 3000; },
    'history of another kind': (c) => { c.history.find((e) => e.type === 'plan').type = 'withdrawal'; },
    'deleted on one side': (c) => { c.plans[0].voided = true; },
    'half a cent': (c) => { c.plans[0].entries[1].amountCents = 0.5; },
    'an unknown envelope': (c) => { c.plans[0].entries[0].envelopeId = 'gone'; },
    'the same id twice': (c) => { c.plans[0].entries[1].id = c.plans[0].entries[0].id; },
    'target after the deadline': (c) => { c.plans[0].target = '2027-06-12'; },
    'a deadline that is no date': (c) => { c.plans[0].deadline = '2027-06-31'; },
    'an unknown rhythm': (c) => { c.plans[0].every = 'daily'; },
    'no length': (c) => { delete c.plans[0].months; },
    'switched off with money left': (c) => { c.settings.features.payoff = false; },
    'no switch': (c) => { delete c.settings.features.payoff; },
    'no list': (c) => { delete c.plans; },
    'a damaged earlier version': (c) => { c.plans[0].edits = [{ at: 'x', name: 'Sofa' }]; },
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.ok(B.balancesHold(s, structuredClone(s)));
    for (const [name, damage] of Object.entries(damages)) {
      const c = structuredClone(s);
      damage(c);
      assert.equal(B.balancesHold(s, c), false, name);
      assert.throws(() => B.readState(JSON.stringify(c)), /damaged/, name);
    }
  } finally { console.error = quiet; }
});

test('plans: thousands of random changes, and everything still adds up', () => {
  let seed = 23;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const pick = (list) => list[random(list.length)];
  let [done, undone] = [0, 0];
  const kinds = new Set();
  for (let round = 0; round < 8; round++) {
    let s = budget();
    for (let i = 0; i < 250; i++) {
      const next = structuredClone(s);
      const x = s.plans.length ? pick(s.plans) : null;
      const e = x?.entries.length ? pick(x.entries) : null;
      const fields = () => {
        const [start, months] = [pick(['2026-10-31', '2026-12-01', DAY, '2027-01-31']), 1 + random(12)];
        const deadline = P.deadlineOf(start, months);
        const every = pick(P.EVERY);
        return { name: pick(['Sofa', 'Phone']), totalCents: 1 + random(20000), start, months, deadline, every, today: DAY, target: random(2) ? deadline : addDays(deadline, -random(60)), first: P.firstPayment(start, every, DAY) };
      };
      const entry = () => ({ ...on, date: pick(['2026-12-01', DAY]), amountCents: 1 + random(6000), envelopeId: pick([SAVE, SPEND, FUN, null]) });
      const [name, change] = pick([
        ['add', () => P.addPlan(next, { ...fields(), alreadyPaidCents: random(2) * random(3000) })],
        ['pay', () => x && P.payPlan(next, x.id, entry())], ['pay', () => x && P.payPlan(next, x.id, entry())],
        ['edit plan', () => x && P.editPlan(next, x.id, { ...fields(), again: !!random(3) })], ['delete plan', () => x && P.voidPlan(next, x.id)], ['undo plan', () => x && P.undoPlan(next, x.id)],
        ['edit date plan', () => x && P.movePlanDate(next, x.id, random(x.schedule.length), addDays(DAY, random(300)), DAY)],
        ['edit entry', () => e && P.editPlanEntry(next, e.id, entry())], ['delete entry', () => e && P.voidPlanEntry(next, e.id)], ['undo entry', () => e && P.undoPlanEntry(next, e.id)],
      ]);
      try { change(); } catch (error) { assert.ok(error instanceof B.BudgetError, String(error.stack)); continue; }
      assert.ok(B.balancesHold(s, next), name);
      for (const plan of next.plans) {
        const dates = P.planDates(plan, DAY);
        assert.equal(dates.reduce((sum, d) => sum + d.left, 0), P.planSums(plan).left);
        assert.ok(dates.every((d) => isDate(d.date)));
      }
      if (/^(edit|delete)/.test(name) && JSON.stringify(next.plans) !== JSON.stringify(s.plans)) {
        const back = structuredClone(next);
        if (name.endsWith('plan')) P.undoPlan(back, x.id); else P.undoPlanEntry(back, e.id);
        assert.equal(facts(back), facts(s), name);
        assert.ok(B.balancesHold(next, back));
        undone += 1;
      }
      kinds.add(name);
      done += 1;
      s = next;
    }
    good(s);
  }
  assert.ok(done > 700 && undone > 100 && kinds.size === 9, `${done} ${undone} ${[...kinds]}`);
});
