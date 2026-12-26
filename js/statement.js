// What a statement says. The preview, the PDF and the text message are all made from the same list of parts,
// so they can't say different things. No screen or storage code.
//
// kind: 'title', 'text', 'heading', 'row' ({ left, sub, right }) or 'total' (a row that stands out)

import { fullDate } from './dates.js';
import { getEnvelope } from './engine.js';
import { formatMoney } from './money.js';
import { getPerson, openCharges, ratesOf } from './tabs.js';
import { t } from './text.js';

/** What is ticked when the screen opens. The envelope is private, so it stays hidden until it is ticked. */
export const showAtFirst = () => ({ charges: true, interest: true, payments: true, writeoffs: true, terms: true, envelope: false });

const LISTS = [['charges', 'charge'], ['payments', 'payment'], ['writeoffs', 'writeoff']];

/** Everything that counts on someone's tab, oldest first. Gifts and deleted entries don't. */
export function listEntries(state, personId, kind) {
  return state.tabEntries.filter((x) => x.personId === personId && x.kind === kind && !x.voided)
    .map((x, i) => ({ x, i })).sort((a, b) => (a.x.date === b.x.date ? a.i - b.i : a.x.date < b.x.date ? -1 : 1)).map(({ x }) => x);
}

/** Interest up to a date, for each charge that has any: what is owed now and what was already paid or written off. */
function interestLines(state, personId, today) {
  return openCharges(state, { personId, asOf: today }).map((c) => ({ x: c.charge, cents: c.interest + c.interestPaid + c.interestWritten })).filter((l) => l.cents);
}

/** What there is to tick for this person. */
export function choicesFor(state, personId, today) {
  const has = Object.fromEntries(LISTS.map(([key, kind]) => [key, listEntries(state, personId, kind).length > 0]));
  const interest = ratesOf(getPerson(state, personId)).length > 0 || interestLines(state, personId, today).length > 0;
  const { terms } = getPerson(state, personId);
  const envelope = listEntries(state, personId, 'charge').some((x) => x.envelopeId);
  return Object.entries({ charges: has.charges, interest, ...has, terms: !!terms && !terms.voided, envelope }).filter(([, there]) => there).map(([key]) => key);
}

export function buildStatement(state, personId, show, today) {
  const words = t.statement;
  const person = getPerson(state, personId);
  const lists = LISTS.map(([key, kind]) => {
    const entries = listEntries(state, personId, kind);
    const cents = entries.reduce((sum, x) => sum + x.amountCents, 0);
    return { key, entries, cents: kind === 'charge' ? cents : -cents };
  }).filter((l) => l.entries.length);
  const interest = interestLines(state, personId, today);
  const rates = ratesOf(person);
  if (interest.length || rates.length) lists.splice(1, 0, { key: 'interest', entries: interest, cents: interest.reduce((sum, l) => sum + l.cents, 0) });
  const shown = lists.filter((l) => show[l.key]);
  const hidden = lists.filter((l) => !show[l.key]);
  const add = (all) => all.reduce((sum, l) => sum + l.cents, 0);

  const parts = [
    { kind: 'title', text: words.heading(person.name) },
    { kind: 'text', text: words.asOf(fullDate(today)) },
    ...shown.map((l) => ({ kind: 'row', left: l.key === 'interest' ? words.interestUpTo : words[l.key], right: formatMoney(l.cents) })),
    ...(hidden.length ? [{ kind: 'row', left: words.notListed, right: formatMoney(add(hidden)) }] : []),
    { kind: 'total', left: words.owes(person.name), right: formatMoney(add(lists)) },
  ];
  for (const { key, entries } of shown) {
    parts.push({ kind: 'heading', text: words[key] });
    if (key === 'interest') {
      for (const r of rates) parts.push({ kind: 'text', text: `${t.interest.rate(r)}. ${t.interest.from(fullDate(r.from))}` });
      for (const { x, cents } of entries) parts.push({ kind: 'row', left: words.interestOn(x.note), right: formatMoney(cents) });
      continue;
    }
    for (const x of entries) {
      const what = x.note || (x.kind === 'payment' ? t.payment : x.reason === 'gift' ? t.turnedIntoGift : t.writtenOff);
      const from = key === 'charges' && show.envelope && x.envelopeId ? words.from(getEnvelope(state, x.envelopeId).name) : '';
      const ofInterest = show.interest && x.interest ? words.includes(formatMoney(x.interest.reduce((sum, p) => sum + p.cents, 0))) : '';
      parts.push({ kind: 'row', left: what, sub: [fullDate(x.date), from, ofInterest].filter(Boolean).join(' · '), right: formatMoney(x.amountCents) });
    }
  }
  const { terms } = person;
  if (show.terms && terms && !terms.voided) {
    parts.push({ kind: 'heading', text: words.terms }, { kind: 'text', text: words.agreedOn(fullDate(terms.date)) }, { kind: 'text', text: terms.text });
    if (terms.dueDate) parts.push({ kind: 'text', text: words.dueBy(fullDate(terms.dueDate)) });
  }
  return { parts, note: words.note };
}

/** The same statement as a plain message. */
export function statementText({ parts, note }) {
  const line = (p) => (p.text !== undefined ? p.text : `${p.left}${p.sub ? ` (${p.sub})` : ''}: ${p.right}`);
  return [...parts.map((p) => (p.kind === 'heading' ? `\n${line(p)}` : line(p))), '', note].join('\n');
}
