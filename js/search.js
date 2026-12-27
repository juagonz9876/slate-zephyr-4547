// One search for everything: notes, amounts, envelopes, categories, kinds of entry and dates. Every word has to match something.

import { WEEKDAYS, addDays, weekday } from './dates.js';
import { getEnvelope, sortedHistory } from './engine.js';
import { debtOf } from './debts.js';
import { planOf } from './plans.js';
import { getPerson, tabEntryOf } from './tabs.js';
import { t } from './text.js';

export const TYPE = t.types;
const say = t.search;

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('’', "'");
const monthNamed = (word) => (word.length < 3 ? -1 : say.months.findIndex((m, i) => m.startsWith(word) || (word === say.september && i === 8)));

/** Splits what was typed into words, keeping "dec 18" together so it means the date and not an amount of $18. */
function readQuery(text) {
  const dates = [];
  const typed = plain(text).replace(/,(?!\d)/g, ' ');
  const dayFirst = !say.dayFirst ? typed : typed.replace(/(?<![\w.,/$-])(\d{1,2})\s+(?:de\s+)?([a-z]+)\.?(?:\s+de(?=\s+\d{4}\b))?(?![\w.,/$-])/g, (all, day, word) => {
    const month = monthNamed(word);
    if (month < 0 || day < 1 || day > 31) return all;
    dates.push({ month: month + 1, day: Number(day), text: all });
    return ' ';
  });
  const rest = dayFirst.replace(/\b([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?![\w.,/$-])/g, (all, word, day) => {
    const month = monthNamed(word);
    if (month < 0 || day < 1 || day > 31) return all;
    dates.push({ month: month + 1, day: Number(day), text: all });
    return ' ';
  });
  return { dates, words: rest.split(/\s+/).filter(Boolean) };
}

function matchesAmount(word, cents) {
  const typed = word.replace(/^[+−-]?\$?/, '');
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{0,2})?$/.test(typed)) return false;
  const [dollars, part] = typed.replaceAll(',', '').split('.');
  const shown = String(Math.abs(cents) % 100).padStart(2, '0');
  return Number(dollars) === Math.trunc(Math.abs(cents) / 100) && shown.startsWith(part ?? '');
}

function matchesDate(word, iso) {
  const slashed = word.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/);
  if (!slashed) return (/^\d{4}$/.test(word) && iso.startsWith(word)) || (/^\d{4}-[\d-]*$/.test(word) && iso.startsWith(word));
  const [year, month, day] = iso.split('-').map(Number);
  const [first, second] = say.dayFirst ? [day, month] : [month, day];
  return Number(slashed[1]) === first && Number(slashed[2]) === second && (!slashed[3] || String(year).endsWith(slashed[3]));
}

/** Returns a test for history entries. An empty search matches everything. */
export function matcher(state, text, today) {
  const { dates, words } = readQuery(text);
  if (!dates.length && !words.length) return () => true;
  const names = new Map([...state.envelopes, ...state.categories].map((x) => [x.id, plain(x.name)]));
  const people = new Map([...state.tabEntries.map((x) => [x.id, plain(getPerson(state, x.personId).name)]),
    ...[...state.debts, ...state.plans].flatMap((d) => [d, ...d.entries].map((x) => [x.id, plain(d.name)]))]);
  return (entry) => {
    const own = [plain(entry.note), names.get(entry.envelopeId), names.get(entry.categoryId) ?? '', people.get(entry.groupId) ?? ''];
    const [, month, day] = entry.date.split('-').map(Number);
    // Kinds and date words match from their start, so "day" doesn't find every Monday.
    const labels = plain([TYPE[entry.type], WEEKDAYS[weekday(entry.date)], say.months[month - 1], month === 9 ? say.september : '',
      entry.date === today ? say.today : entry.date === addDays(today, -1) ? say.yesterday : '',
      entry.voided ? say.deleted : entry.edited ? say.edited : ''].join(' ')).split(' ').filter(Boolean);
    const cents = entry.voided ? entry.edits?.at(-1)?.amountCents ?? 0 : entry.amountCents; // deleted ones are found by what they were
    return dates.every((d) => (d.month === month && d.day === day) || own[0].includes(d.text))
      && words.every((w) => own.some((t) => t.includes(w)) || labels.some((l) => l === w || (w.length > 2 && l.startsWith(w)))
        || matchesAmount(w, cents) || matchesDate(w, entry.date));
  };
}

/** Newest first. `from` and `to` are dates, and both count. */
export function findEntries(state, { search = '', envelopeId = '', from = '', to = '' } = {}, today) {
  const matches = matcher(state, search, today);
  return sortedHistory(state, (h) => (!envelopeId || h.envelopeId === envelopeId)
    && (!from || h.date >= from) && (!to || h.date <= to) && matches(h));
}

/** What a row says it is. Loans, repayments, gifts, debts and plan payments also name who or what. */
export function entryLabel(state, entry) {
  const onTab = tabEntryOf(state, entry);
  const owed = debtOf(state, entry);
  if (owed) return (owed.x ? t.debts.paidTo : t.debts.borrowedFrom)(owed.debt.name);
  const onPlan = planOf(state, entry);
  if (onPlan) return t.plans.paidOn(onPlan.plan.name);
  return onTab ? { lend: t.lentTo, repaid: t.repaidBy, interest: t.interestFrom, gift: t.giftTo }[entry.type](getPerson(state, onTab.personId).name) : TYPE[entry.type];
}

/** "Moved to Food" or "Moved from Savings", for the two halves of a transfer. */
export function moveLabel(state, entry) {
  const other = state.history.find((h) => h.groupId === entry.groupId && h !== entry);
  if (!other) return TYPE[entry.type];
  const outgoing = (entry.voided ? entry.edits?.at(-1)?.amountCents : entry.amountCents) < 0;
  return (outgoing ? t.movedTo : t.movedFrom)(getEnvelope(state, other.envelopeId).name);
}
