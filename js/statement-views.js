// The statement screen, its preview and the form for agreed terms. Every word comes from text.js.

import { fullDate } from './dates.js';
import { h } from './html.js';
import { buildStatement, choicesFor, listEntries } from './statement.js';
import { getPerson } from './tabs.js';
import { t } from './text.js';
import { finish } from './views.js';

const words = t.statement;

function show(part) {
  if (part.kind === 'title') return h`<h2>${part.text}</h2>`;
  if (part.kind === 'heading') return h`<h3>${part.text}</h3>`;
  if (part.kind === 'text') return h`<p>${part.text}</p>`;
  return h`<div class="line ${part.kind === 'total' ? 'total' : ''}"><span class="grow">${part.left}${part.sub ? h`<small>${part.sub}</small>` : ''}</span><span class="num">${part.right}</span></div>`;
}

export function statementPreview(state, id, showing, today) {
  const { parts, note } = buildStatement(state, id, showing, today);
  return h`${parts.map(show)}<p class="muted small">${note}</p>`;
}

function termsRow(id, terms) {
  if (!terms) return h`<button class="btn" data-act="terms" data-id="${id}">${words.addTerms}</button>`;
  return h`<ul class="rows"><li><button class="row ${terms.voided ? 'void' : ''}" data-act="terms" data-id="${id}"><span class="grow"><span class="title">${terms.text}</span>
    <span class="sub">${[words.agreedOn(fullDate(terms.date)), terms.dueDate && words.dueBy(fullDate(terms.dueDate))].filter(Boolean).join(' · ')}
      ${terms.voided ? h`<span class="tag">${t.deleted}</span>` : terms.edited ? h`<span class="tag">${t.edited}</span>` : ''}</span></span><span aria-hidden="true">›</span></button></li></ul>`;
}

export function statement(state, id, showing, today) {
  const person = getPerson(state, id);
  const back = h`<button class="link" data-act="go" data-to="person/${id}">${words.back(person.name)}</button><h1>${words.title}</h1>`;
  if (!listEntries(state, id, 'charge').length) return h`${back}<div class="card muted">${words.nothing}</div>`;
  return h`${back}
    <h2>${words.choose}</h2>
    <div class="card">${choicesFor(state, id, today).map((key) => h`<label class="check"><input type="checkbox" data-show="${key}" ${showing[key] ? h`checked` : ''}><span>${words.show[key]}</span></label>`)}
      <p class="muted small" style="margin-top:8px">${words.chooseHelp}</p></div>
    <h2>${words.terms}</h2>${termsRow(id, person.terms)}
    <h2>${words.previewTitle}</h2>
    <div class="card statement" id="statement-preview">${statementPreview(state, id, showing, today)}</div>
    <div class="card stack"><p>${words.previewHelp}</p><p><strong>${words.notPrivate}</strong> ${words.notPrivateWhy}</p>
      <button class="btn main" data-act="statement-pdf" data-id="${id}">${words.sharePdf}</button>
      <button class="btn" data-act="statement-text" data-id="${id}">${words.shareText}</button></div>`;
}

/** Adds, changes, deletes or brings back what was agreed. */
export function termsSheet(terms, today) {
  const earlier = terms?.edits?.length ? h`<h3>${t.earlier}</h3><ul style="padding-left:18px">${terms.edits.map((e) => h`<li class="small muted">${e.voided ? t.wasDeleted
    : words.termsWas(e.text, fullDate(e.date), e.dueDate && fullDate(e.dueDate))}</li>`)}</ul>` : '';
  if (terms?.voided) return h`<p class="as-typed">${terms.text}</p><p>${words.termsDeleted}</p>
    <button type="button" class="btn main" data-act="terms-back">${t.bringBack}</button>${earlier}`;
  return h`<p class="muted">${words.termsHelp}</p>
    <label class="field"><span>${words.termsText}</span><textarea name="text" rows="4" maxlength="1000" placeholder="${words.termsHint}">${terms?.text}</textarea></label>
    <label class="field"><span>${words.termsDate}</span><input type="date" name="date" value="${terms?.date ?? today}" max="${today}"></label>
    <label class="field"><span>${words.termsDue}</span><input type="date" name="dueDate" value="${terms?.dueDate}"></label>
    ${finish(terms ? t.saveChanges : t.save)}
    ${terms ? h`<button type="button" class="btn danger" data-act="terms-delete">${words.deleteTerms}</button>${earlier}` : ''}`;
}
