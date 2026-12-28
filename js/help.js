// The help guide: a list of topics with a search box, and one page for each topic. It only shows words from text.js and never reads the budget.

import { FEATURES } from './gate.js';
import { h } from './html.js';
import { t } from './text.js';

const words = t.help;

/** Every topic, with its group. A feature's topic takes its title from the feature's own name. */
export const topics = words.groups.flatMap(([group, list]) => list.map((x) => ({ ...x, group, title: x.feature ? FEATURES[x.feature]?.[0] : x.title })));

/** Names between ** become bold. */
const show = (text) => text.split('**').map((part, i) => (i % 2 ? h`<strong>${part}</strong>` : part));
const howOn = (x) => (x.feature ? `${words.turnOnHow(x.title)}${x.on ? ` ${x.on}` : ''}` : '');

/** Lowercase words with one space before each, so a search finds the start of a word: "rent" doesn't find "current". */
const plain = (text) => ` ${text.toLowerCase().normalize('NFD').replace(/[\p{M}’']/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ')}`;
const texts = new Map(topics.map((x) => [x.id, plain([x.group, x.title, x.words, x.about, howOn(x), ...(x.steps ?? []), ...(x.notes ?? []), ...(x.sections ?? []).flat(2)].filter(Boolean).join(' '))]));

/** The topics that have every word that was typed. */
export function findTopics(search = '') {
  const typed = plain(search).split(/\s+/).filter(Boolean);
  return topics.filter((x) => typed.every((word) => texts.get(x.id).includes(` ${word}`)));
}

const link = (x) => h`<li><button class="row" data-act="go" data-to="${x.steps || x.sections ? `help/${x.id}` : `settings/${x.id}`}"><span class="grow">${x.title}</span><span aria-hidden="true">›</span></button></li>`;

export function helpResults(search) {
  const found = findTopics(search);
  if (!found.length) return h`<div class="card muted" style="margin-top:16px">${words.nothing}</div>`;
  const shown = words.groups.map(([group]) => [group, found.filter((x) => x.group === group)]).filter(([, list]) => list.length);
  return h`${shown.map(([group, list]) => h`<h2>${group}</h2><ul class="rows">${list.map(link)}</ul>`)}`;
}

/** What a topic says, below its title. Legal has no steps, only short texts under headings. */
const topicBody = (x) => (x.sections ? h`${x.sections.map(([title, lines]) => h`<h2>${title}</h2><div class="card stack">${lines.map((line) => h`<p>${line}</p>`)}</div>`)}` : h`${x.about ? h`<p class="help-about">${x.about}</p>` : ''}
    ${x.feature ? h`<div class="notice"><strong>${words.turnOn}</strong><br>${show(howOn(x))}</div>` : ''}
    <ol class="card steps">${x.steps.map((step) => h`<li>${show(step)}</li>`)}</ol>
    ${x.notes ? h`<h2>${words.goodToKnow}</h2><ul class="card notes">${x.notes.map((note) => h`<li>${show(note)}</li>`)}</ul>` : ''}`);

/** The steps for the Home Screen, also shown over the lock choice, because Help can't be opened before setup. */
const icon = topics.find((x) => x.id === 'home-screen');
export const homeScreen = { title: icon.title, body: topicBody(icon) };

/** The list of topics, or one topic. */
export function help(id, search) {
  const x = topics.find((topic) => topic.id === id && (topic.steps || topic.sections));
  if (!x) return h`<button class="link" data-act="go" data-to="settings">${t.settings.back}</button><h1>${words.title}</h1>
    <label class="field"><span>${words.search}</span><input type="search" data-help placeholder="${words.searchHint}" value="${search}" enterkeyhint="search" autocomplete="off"></label>
    <div id="help-results" aria-live="polite">${helpResults(search)}</div>`;
  return h`<button class="link" data-act="go" data-to="help">${words.back}</button><h1>${x.title}</h1>
    ${topicBody(x)}${x.see ? h`<ul class="rows" style="margin-top:16px">${x.see.map((other) => link(topics.find((y) => y.id === other)))}</ul>` : ''}`;
}
