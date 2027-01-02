# Budget app

A personal envelope-budgeting app: phone-first, installed on an iPhone from Safari (Add to Home Screen).
Several people use it, each on their own phone with their own passcode and data. There are no accounts and nothing is shared.
The owner is not a professional developer, so explain things in plain language.

## Hard rules
- **Zero cost.** No paid services, APIs, subscriptions or new accounts. Ask before anything that could cost money.
- **Legal and low-risk.** No bank logins, no scraping, no real personal data in code or in the repo.
- **Never write the owner's name, real amounts, pay dates or payees anywhere in this repo**: not in code, tests,
  docs, sample data, screenshots or commit messages. Real amounts are typed on the phone during setup.
  Commit with the repo's own anonymous git identity and `TZ=UTC`.
- **Never write a place name, address, city, state, region or country anywhere in this repo**: not in the app, its text, code, comments, tests,
  test data, this file, commit messages or file names. Reasons that come from local rules stay outside the repo. The personal-data search looks for place names too.
  Time zones in tests are UTC and `Etc/GMT` offsets. Runs with a named zone are made from outside the repo, by setting `TZ` for the whole test run.
- **Never assume one person's setup.** Everything beyond envelopes is optional. If a feature is off, don't ask for it or show it.
- **Plans, notes, documents and screenshots stay out of this repo** and its history. `.gitignore` blocks the usual kinds.
- **Never push without the owner's approval for that specific change.** Scan files and history for personal data first.
- **No analytics, trackers, or third-party scripts or fonts.** Search engines are told to stay out.
- **DATA SAFETY: an update must never lose or hide anyone's data.** This applies to every update.
  - Every change to how data is saved raises `SCHEMA_VERSION` and adds a step to `upgrade()`. Keep every old step.
  - Before every upload, run `node tools/check-updates.mjs` and show the owner the results. It updates from **every** released
    version in a real browser and compares balances, history, settings, photos and old backups.
    It also goes back: what this version saves has to open in the version before it, while both have the same data version.
    Also run `node tools/check-off.mjs`: it makes the same taps in 1.15.0 and in this version with Protected envelopes off, and compares everything.
    It does the same for 1.18.0, 1.19.0, 1.20.0, 1.21.0, 1.22.0, 1.23.0, 1.24.0, 1.25.0 and 1.26.0. From 1.19.0 on every form, message, question, setup and lock screen has to match word for word, so it fails if any English is changed. Its parts can run at the same time, such as `node tools/check-off.mjs 1.19.0-forms`. Run two parts at a time at most: on a crowded computer it can compare two screens at different moments and fail. Repeat a failed part alone before trusting it.
    Home has a new layout since 1.25.0, so there `homeOf()` in `tools/tours.mjs` compares every amount, date, name, button and message instead. No other screen may differ. If Home gets a new text, teach `homeOf()` to read it, or the check fails.
    Spending has a new layout since 1.26.0, and `spendingOf()` does the same there. It also fails if the total, the categories, a day and the list ever disagree. Compared with 1.25.0, Home has to be the same in full.
    Payday has a new layout since 1.27.0, and `paydayOf()` does the same there, for every step. Compared with 1.26.0, Home and Spending have to be the same in full.
    The part `payday` draws every step with the data of every version and many kinds of rules and paychecks.
    It does the same with 1.18.0, also comparing the HTML: with saved data, on every page with everything on, and with every optional feature off. Only the new switch in Features, the welcome, Help, the version number and What's new may differ, and the ways to choose a language.
    Also run `node tools/check-language.mjs`: it uses the app in Spanish and in English side by side, looks for English left behind, measures the fit at four widths, and tries switching, offline use, forced failures and the link to the Home Screen steps. Its parts can run at the same time too.
    Also run `node tools/check-access.mjs`: contrast in every look, names, sizes and reading order on every screen, the whole app with only a keyboard, large text, 200% zoom, and the same look as 1.26.0, 1.25.0, 1.24.0 and 1.23.0 at the normal text size, except on Payday, on Spending before 1.26.0, and on Home before 1.25.0.
  - For every new step in `upgrade()`, add a line to `FORCED` in `tools/check-updates.mjs` that makes that step fail.
  - If an update step fails, the saved data stays untouched and a clear message shows. Never erase or overwrite it.
  - `tools/releases.mjs` lists the saved releases, sorted as numbers so 1.10.0 comes after 1.9.0.
  - After committing a version for upload, run `node tools/save-release.mjs` and commit the file it adds to `tests/saved`. Never edit or delete those files.
- **All user data stays on the device.** The app makes no network requests except for its own files.
- **Money is stored as integer cents, never floats.** Turn text into cents only with `parseMoney`.
- Do as much as possible without asking. If the owner must act, give exact steps.

## Run and test (nothing to install; needs Node 22+)
- Run: `node tools/serve.mjs`, then open http://localhost:8080. Encryption needs https or localhost, so not over plain Wi-Fi.
- Test: `node --test tests/*.test.mjs`
- **Sheets open at full height.** Before every upload, also run `node tools/check-sheets.mjs`: every sheet has to open at its full height, and sit right above the keyboard while someone types.
  A phone's numbers about the keyboard (`visualViewport`) can be wrong, late or missing, so `fitKeyboard()` only trusts them while the place is in a text box of an open sheet. Never keep one of those numbers for later. No computer shows this fault by itself, so it is imitated.
  The outline on a sheet's title is hidden after a finger only (`.finger`). It has to stay for the keyboard and VoiceOver.
- **Browser checks never save to the real Downloads folder.** Every check in a real browser, including one-off scripts outside this repo, must
  open Chrome with `openBrowser()` from `tools/browser.mjs` and end with `close()`. It sends saved files, such as backups, to a temporary
  folder and deletes it afterwards. Never start Chrome another way. Test files in Downloads look just like someone's real backups.
  Checks that restore an old backup run on `QUIET_DAY`, because a payout in the made-up data comes due at the end of a month and then adds an entry and its own message.
- **After changing any app file: `node tools/stamp.mjs`.** Installed phones only update when the stamp in `sw.js`
  changes. A test fails if you forget. New app files must be added to `FILES` in `sw.js`.

## How it is built
Plain HTML, CSS and JavaScript modules. No frameworks, packages or build step.

| File | Job |
|---|---|
| `js/engine.js` | Every money rule. No screen or storage code. |
| `js/tabs.js` | Every rule for tabs: who owes what, lending, payments, write-offs, gifts, and `verifyTabs()` |
| `js/tab-views.js`, `js/tab-actions.js` | Screens, forms and buttons for tabs |
| `js/interest.js` | The math for interest, the suggested rate and the cap. Its header explains how it counts |
| `js/interest-views.js` | The interest screen, the form for a rate, and "What could I have earned?". Its buttons are in `js/tab-actions.js` |
| `js/statement.js` | What a statement says: one list of parts, from which the preview, the PDF and the text message are all made |
| `js/statement-views.js` | The statement screen and the form for agreed terms. Its buttons are in `js/tab-actions.js` |
| `js/debts.js` | Every rule for "I owe": debts, payments, forgiven amounts, payment dates, and `verifyDebts()` |
| `js/debt-views.js`, `js/debt-actions.js` | Screens, forms and buttons for "I owe" |
| `js/plans.js` | Every rule for "Payoff plans": the calculator, payment dates, payments, and `verifyPlans()` |
| `js/plan-views.js`, `js/plan-actions.js` | Screens, forms and buttons for payoff plans |
| `js/cash.js` | Every rule for "Cash and bank", the payday checklist and "Total money", and `verifyCash()` |
| `js/cash-views.js`, `js/cash-actions.js` | Their screens, forms and buttons, and the "Paid from" field for every other form |
| `js/pdf.js` | Writes the PDF by hand, with no library |
| `js/start.js` | Runs first: reads the chosen language, sets the words, then opens the app |
| `js/text.js` | Every English word the app shows, and `speak()`, which sets the language. It imports nothing |
| `js/text-es.js` | The same texts in Spanish |
| `js/search.js` | The one search used by History and Spending, and the names of entry types |
| `js/money.js`, `js/dates.js` | Cents and calendar-date helpers |
| `js/seed.js` | Suggested envelopes, presets and `newBudget()`, all at $0.00 |
| `js/vault.js`, `js/words.js` | Passcode rules, encryption, wrong-passcode delays, staying unlocked, passphrase words |
| `js/store.js` | Saves the records in IndexedDB. Its comments list them. |
| `js/theme.js` | Themes and colors, and the math that keeps text readable |
| `js/photo.js` | Shrinks and cleans a chosen photo |
| `js/help.js` | The help guide: its list, search and topic pages. Its words are in `js/text.js` |
| `js/welcome.js` | The welcome story: its screens and pictures. Its words are in `js/text.js` |
| `js/in-out.js` | "Add or take out money": its two screens, the quick amounts in Settings, Undo all, and their buttons |
| `js/gate.js` | Setup and lock screens, feature names, schedule fields |
| `js/views.js`, `js/html.js` | Data to HTML. `h` escapes every value. `fill` puts HTML, such as a bold amount, into a blank of a text. |
| `js/app.js` | Taps, forms, locking, saving, payout catch-up on open |
| `sw.js`, `manifest.json` | Offline use and install |
| `tests/screens.mjs`, `tests/labels.mjs` | Every screen drawn for a test, and the names of buttons and fields in the app |
| `tools/access.mjs` | What `check-access.mjs` measures, and its walk through every page, form and screen |
| `tools/tours.mjs` | The taps that `check-off.mjs` and `check-language.mjs` share |

- Balances change only in `addEntry()` and `change()`, so each balance equals the sum of its history. `commit()` refuses to save if not.
- `editEntry`, `editMove`, `voidEntry` (delete) and `undoChange` all use `change()`, which records the earlier version in `edits`.
  Transfers and leftover moves are two entries with one `groupId` that always change together. Amounts in archived envelopes can't change.
- On screen this feature is called "Owed to me" (since 1.12.0). Never show "tab" or "Tabs and lending" for it; a test checks. The code still says tabs. "Loans" is kept for later.
- Tabs (since 1.9.0, `settings.features.lending`, off until turned on in Settings): `state.people` and `state.tabEntries`. The header of
  `js/tabs.js` describes the records. The tab entry is the original; `syncHistory()` keeps its `lend`, `repaid` or `gift` history entries
  equal to it (same `groupId`), so both sides always change together. Never change one side alone. What is owed and lent out is added up, never stored.
- `verifyTabs()` checks the raw tab records before every save and on every restore. Extend it, and its list of damages in `tests/tabs.test.mjs`, for every new kind of entry.
- Statements (since 1.10.0, `settings.features.statements`, off until turned on in Settings, and it turns on tabs too). What is ticked is never saved.
  The envelope starts unticked every time. Money left out of the lists is still added up in one line, so a statement can't mislead about the total.
  Every statement carries the note that it is a record, not legal or tax advice. Keep the person's name out of the file name and the PDF's own details.
- Agreed terms are `terms` on a person: text, date and optional due date. No amount depends on them. They keep earlier versions in `edits` and can be deleted and brought back, like entries.
- Interest (since 1.11.0, `settings.features.interest`, off until turned on in Settings, and it turns on tabs too). Rates are `interest` on a person, each from its own date,
  with `edits` and `voided` like entries. Unpaid interest is worked out from the dates every time and never saved, and never counts as lent out or available.
  Paid or written-off interest is the `interest` list on a payment or write-off, beside `parts`. Its history entries have the type `interest`, apart from `repaid`.
- Interest can't be covered before it was earned, so a change to a rate, date or payment that breaks this is refused. Interest can't be switched off while a rate counts or interest is owed.
- `RATE_CAP` and `SUGGESTED_RATE` are in `js/interest.js`. The cap is 10% a year with compounding counted, and holds for typed, edited, brought-back and restored rates and for the what-if tool.
  Raising it is safe. **Lowering it needs an `upgrade()` step first**, or saved rates above the new cap would make a budget refuse to save or restore.
- `tests/interest.test.mjs` has a second calculator, written on its own. Keep it apart from `js/interest.js`, and never make one use the other.
- "What could I have earned?" (`whatIf`) only reads. It must never save anything, and always says "not owed". It is a part of the interest screen that opens with a tap.
- The note about limits and no legal or tax advice is on the form for a rate, once. The interest screen and the what-if part link to it ("Limits and advice"). Keep both links.
- The PDF uses Helvetica, which is not stored in the file. Lines with other characters, such as emoji, become small pictures with the real text attached.
  Don't use the iPhone's Print command: old reports say it shows blank pages in Home Screen apps. Nothing may be awaited between the tap and `navigator.share`.
- An envelope with open loans can't be archived, tabs can't be switched off while someone owes money, and no undo may reopen a loan in an archived envelope.
- An error with `links` opens a sheet with buttons to where it can be fixed (`showLinks`).
- "Just record it" is a charge with `envelopeId: null`, for money owed from before the app. Write-offs and these charges have no history entry, so they show only on the tab.
- "I owe" (since 1.13.0, `settings.features.owing`, off until turned on in Settings): `state.debts`. The header of `js/debts.js` describes the records.
  A debt never changes an envelope or Left to spend by itself. Only payments (`debt`) and borrowed cash (`borrowed`) have history entries, written only by `sync()`.
  Total = paid + forgiven + left, always. What is left is added up, never stored. No interest is calculated: the person raises the total. Borrowed cash never follows the total.
- `verifyDebts()` checks the raw debts before every save and on every restore. Extend it, and its list of damages in `tests/debts.test.mjs`, for every new field.
- Payment dates are covered oldest first by anything paid or forgiven. The app never assumes a payment happened: a passed date only says "not marked paid".
- Keep "I owe" simple: two screens and three forms. Deleting a debt takes back its payments and borrowed cash; its entries keep their own state, so "Bring it back" restores everything.
- Payoff plans (since 1.14.0, `settings.features.payoff`, off until turned on in Settings): `state.plans`. The header of `js/plans.js` describes the records.
  They are separate from "I owe" on purpose: never link the two. A plan never changes an envelope or Left to spend by itself. Only payments (history type `plan`) do.
- A plan's payment dates always add up to exactly its total. `calculate()` rounds each payment up to a cent, and the last one is the exact remainder. `tests/plans.test.mjs` has a second
  calculator, written on its own. Never make one use the other. Nothing changes the schedule by itself: only "Change plan" (spreading again) and moving one date do, and what is paid stays.
- The target can't be after the deadline or before the first payment. No interest is calculated, and the note about deferred interest stays on the form and the plan's page.
- `verifyPlans()` checks the raw plans before every save and on every restore. Extend it, and its list of damages in `tests/plans.test.mjs`, for every new field.
- Cash and bank (since 1.15.0, `settings.features.cash`, `checklist` and `totals`, each off until turned on in Settings): `state.cash`. The header of `js/cash.js` describes the records.
  It only says where money is kept. It never changes a balance, and **Left to spend never looks at it**: only `countsTowardSpendable` and the main envelope decide. A test checks.
  The checklist turns on payday rules and Cash and bank, and Total money turns on Cash and bank. Turning Cash and bank off warns first and turns both off.
- History entries carry `place`, `hand` and `bank`, set only by `placeNew()` and `placeChanged()` from `addEntry()` and `change()`. Hand plus bank is the entry's amount. No parts means bank.
  `settle()` is the one rule for running short: a place never goes below zero while the other has money. What it did is a note (`notesOf`), which `okBelowZero()` shows before saving.
- A paycheck always lands in the bank. A tick moves its money to cash. Undoing a paycheck takes its ticks with it, and bringing it back restores them.
- New envelopes start on the quick start's answer (`newKept`), or bank if it was closed. Total money only reads, and never mentions what the person owes.
- `verifyCash()` works from the raw records and checks hand plus bank against every balance before each save and on every restore. Extend it, and its list of damages in `tests/cash.test.mjs`, for every new field.
  That file also has a second calculator, written on its own. Never make one use the other. A new way to move money needs a line in its `movements()`.
- Protected envelopes (since 1.16.0, `settings.features.protect`, off until turned on in Settings): `protected: true` on an envelope, and no field at all without the mark.
  `leavingProtected()` compares balances before and after, so every kind of movement counts. It is only a warning: it never refuses and never changes a result.
  Undo and Delete pass `{ fixing: true }`, because they correct a mistake. Recurring payouts never ask. Turning the switch off keeps the marks, and then everything works as in 1.15.0.
- `warningFor()` in `js/views.js` makes the one question before saving: below zero, cash running short, and protected. Add new warnings there, never as a second question.
- What's new (since 1.16.0) is at `settings/whats-new`, opened from the version line under the Settings menu. It only shows `whatsNew` in `js/text.js`: newest first, short bullets, no dates.
  **Every new version needs an entry there.** A test fails without it.
- Help (since 1.18.0) is at `help`, opened from Settings, and `help/<topic>`. It only shows `help` in `js/text.js` and never saves anything, not even the search.
  **Every new feature needs a topic** with its id in `feature`; a test fails without it. Put the exact names of buttons, fields and pages between `**`: a test looks for each in the app.
  When a screen or the order of its steps changes, read its topic again, because no test can check the order. The iPhone's own button names are kept general and not marked.
- Home Screen steps (since 1.22.0): the topic `home-screen` names the iPhone's own buttons between “ ”, never `**`, exactly as Apple's guides do. The Spanish one is "Agregar a Inicio".
  A small link on the lock choice opens the same steps, because Help can't be opened before setup and the icon may keep its own data. It shows only while `navigator.standalone` is false,
  which is a browser on an iPhone or iPad. Never show it from the icon, on the welcome screens, after opening a backup, or to anyone with a budget. It saves nothing.
- Legal and privacy (since 1.23.0): the last topic in Help, at `help/legal`. It has `sections` (a heading and short texts) instead of steps. It is only for reading: nothing to accept or tick, and no row in Settings.
  The last welcome screen says "as is" and points to it. The owner approved this wording in both languages: don't change it without asking. In Spanish the app's code is "programación", because "código" means passcode.
  **If the app ever stores, sends or requests anything new, read this page again first**, because it says that nothing is sent and who hosts the files.
- `LICENSE` keeps all rights and says "the author of this app". Never put a name in it.
- Add or take out money (since 1.19.0, `settings.features.inout`, off until turned on in Settings): one button on Home opens `add-or-take-out` (one envelope) and, from there, `several-at-once`.
  Both only make ordinary `deposit` and `withdrawal` entries. `moveSeveral()` checks everything before its first entry, and one save either adds or takes out. Two or more entries share a `groupId`; `batchOf()` finds them for Undo all.
  With Cash and bank on, several at once uses the place each envelope is normally kept in. While the switch is off, nothing of it shows, not even Undo all.
- Quick amounts are `settings.quickAmounts`: 1 to 6 different amounts in cents, smallest first, changed in Envelopes and buttons. They are fixed on purpose and never follow what was typed before.
- What is typed on these two screens stays in memory only, survives a redraw, and is cleared by `lock()`.
- Every visible word goes in `js/text.js` (since 1.20.0), never inside screens or rules. `tests/words.test.mjs` fails if one is written anywhere else. It lists the few exceptions, each with its reason.
  - A text is a whole sentence with blanks for names and amounts. Never join pieces of a sentence, and write "week" and "period" out as two texts (`weekOrPeriod()` in `js/views.js` picks one).
  - `notes` in `js/text.js` are saved with the data. Changing one changes what is saved from then on, so leave them alone.
  - `index.html` and `manifest.json` hold their own few words, because they show before any code runs.
- Spanish (since 1.21.0): **every new or changed text goes in both `js/text.js` and `js/text-es.js`.** `tests/language.test.mjs` fails if one is missing, or if English is left in the Spanish.
  - English is the default. **The app never picks or changes the language by itself**, and never looks at the phone's language. It is chosen in Settings, or with the small link on the first welcome screen and on the lock choice screen.
  - The choice is one record, `language`, outside the encrypted budget, because the lock screen needs it. Nobody has one until they choose. It is not in backups, and Restore and Start over keep it. Anything unreadable means English.
  - Choosing saves the record and opens the app again once. It never touches the budget. Names and notes already saved stay as they were written.
  - The language code is plain `es`. Never name a dialect or a place. Write to the person as "tú", never "usted". "Budget" and "Budget backup" stay the same in both languages.
  - The names of features and buttons were agreed with the owner and are listed in `tests/language.test.mjs`. Don't change one, or use a word it rules out, without asking.
  - "Sobre" means envelope, so avoid it for "about". Amounts look the same in both languages. A typed amount with three digits after a point is refused in Spanish, because it could mean thousands.
  - Spanish is longer. Shorten the text before changing the layout, and keep any style for it under `html:lang(es)`, so English never moves.
- Easy to see, tap and use (since 1.24.0). `tools/check-access.mjs` checks all of this in a real browser:
  - Text sizes are `calc(15 * var(--pt))`, never px. That is 15px at the normal size, follows the iPhone's text size, and stops at double. It never goes below today's size, or iPhones would zoom in on boxes. The bottom tabs and emoji in frames stay fixed.
  - Things side by side wrap only inside the `@container` rule at the end of `styles.css`, so nothing moves at the normal size.
  - Every button and box is at least 44×44. The edge of a box is `--edge`, which stands out 3 to 1; `--line` is only for dividers.
  - Two controls on one screen never have the same name. Repeated ones get `t.labelFor(button, name)` or their own text as `aria-label`. A link back is always `backLink()`, which hides its arrow from VoiceOver.
  - After a new screen or a save the keyboard's place goes to the title (`atTitle()`, `toTitle()`). When a screen is only drawn again, `rememberPlace()` puts it back where it was. Undo is one step back from the title and stays 20 seconds.
- Home (since 1.25.0) goes: messages, the summary card, the buttons, envelopes, "Debts and totals", the latest history, search. Everything is inside `.home`, and its styles start with that or with a class used only there, so no other screen changes.
  - The big amount has smaller cents. `bigMoney()` writes it twice: whole and unseen for VoiceOver, so it is read as one number, and in parts for the eyes only. `--long` keeps long amounts on one line.
  - The day bar is only a picture: the line under it says the same. A period of up to 16 days has a piece per day, a longer one is solid. On the last day the line says "today" (`lastDay`).
  - An optional feature that is off leaves no trace on Home. A new list or total goes in "Debts and totals".
- Spending (since 1.26.0) goes: the receipt (total, period menu, categories, main envelope), the buttons, the weekly leftover, then search, menus and purchases by day. Everything is inside `.spend`.
  - `spendingParts()` makes everything that follows a filter from one list of purchases, for the page and after each change of a filter. Never work out one of them somewhere else, or they could disagree.
  - Categories take five lines at most, and a long name counts as two. The rest fold into one line with their sum, so "Add purchase" stays on the first screen.
  - The day is only in its heading, so `entryRow()` leaves out the date there. A day is never cut short, also in a long list.
- Payday (since 1.27.0) is an open envelope with the paycheck as a slip, on every step: amount, how much (only if an envelope asks), who gets less (only if it is too small), check. Everything is inside `.pay`.
  - Every amount comes from `previewPayday()`, also "Left to split" and the bar after each letter typed (`paySoFar()`). Never work out a split on the screen, or it could disagree with what gets saved. Nothing is saved before "Save payday".
  - Next has to stay as high as it can while the keyboard is open, so "how much" uses a lower envelope (`.low`) on every phone. Anything new there goes below Next.
  - Four fixed amounts at most, or three and a line that opens. Envelopes that ask and the one that gets the rest are never folded.
  - Back and Save stay above the tabs (`.save-bar`), and lie under the list at its end. `scroll-padding` keeps what the keyboard or VoiceOver goes to clear of them. With large text, zoom or a low screen they don't stay. Warnings go in the envelope, at the top.
  - The next payday is worked out exactly as on Home.
- In `app.js`, wrap changes in `okBelowZero()` and `finish(change, message, undo)`. The third part adds the Undo button.
- Quick-add buttons are in `state.quickAdds`. Home and Spending show the first four; More opens the rest. "Left to spend" on Home adds up envelopes with `countsTowardSpendable`, or uses
  the main one if none are chosen. "Can I afford this?" (`canAfford`) only reads.
- Every change goes through `commit()` in `app.js`: change a copy, encrypt and save it, then show it.
- Data on disk and in backups is always encrypted (AES-256-GCM, PBKDF2-SHA-256 key from the passcode). The passcode is never stored.
- Lock levels (`level` in the saved box): `strong` (any characters), `short` (4 to 6 digits, longer waits) and `none` (the key is
  saved beside the data, so only the phone's lock protects it). No level means a digit passcode from before 1.5.
- "Lock again after": minutes keep a non-extractable key in the `open` record until that long after the last tap. `now` and `old`
  (how it worked before 1.5, kept for those who had it) keep nothing. `lock()` erases it. Changing the lock writes all its records at once.
- `short` and `none` use a separate backup password. Only an encrypt-only key made from it is kept. Backups never use a weak passcode.
- Settings (since 1.12.0) is a menu of five rows, with Help and the version line below them. `settingsPage()` draws the pages at `settings/envelopes`, `settings/features`, `settings/security` and `settings/start-over`; Look is at `appearance`.
  A new setting goes on one of these pages, never in the menu. A test lists what belongs on each.
  The one exception is "Language / Idioma" (since 1.21.0), a row between Help and the version line, so someone who can't read the current language still finds it. Its name is the same in both.
- An envelope's page has "Change", which opens the same form as Settings. A person's page shows Record a payment, Lend more, Make a statement and Interest. Write off and Change name are behind More, which names what is inside it.
- Welcome story: at most four screens, shown before setup only when there is no saved budget and no `welcomed` record. Settings can
  replay it. Its words live only in `welcome` in `js/text.js`. Existing users must never be shown it on their own.
  **Every new optional feature needs one short line in its `extras`** (since 1.17.0). A test compares it with `FEATURES` in `js/gate.js`, and names always come from there.
- First run: story, lock, then pick-and-mix setup. A strong passcode also needs an encrypted backup before anything is saved.
- Backup reminder: `backupDue()`. Lock and reminder settings belong to the device, so a restore keeps the device's own.
- Setup is one form: tick suggested envelopes or add your own, then turn on extras. At least one envelope is needed, but
  no particular one. The presets (empty, simple, full) only fill in the form. `syncSetup()` keeps its menus matched to the ticks.
- Each purchase has an envelope. `defaultPurchaseEnvelope()` picks the last one used, then the main one, then the first.
- `settings.spendingEnvelopeId` is the main spending envelope, where leftovers come from. It can be null, and every screen must cope with that.
- Features: `payday`, `payouts`, `weekly` and `reset` are flags in `settings.features`. `cushion` is on while an envelope marked
  `cushion` is active. Check them with `hasFeature()` and change them with `setFeature()`. Off keeps the settings for later.
- Pay schedules (weekly, biweekly, semimonthly, monthly) are in `js/dates.js`. A paycheck can be entered on
  any date. The schedule also sets the budget period, `periodOf()`: weekly and two-week periods start on the budget-week start
  day, the others on payday. With payday rules off, the same schedule is shown without mentioning pay.
- Recurring payouts have a name, amount, day (31 means the last day of short months) and envelope. They catch up after the
  app was closed, but never charge for time before they were added, changed or switched on.
- In forms, `data-when="field:value|value"` shows a part only while that field has one of those values.
- Leftover money (the `reset` feature): `pendingLeftover()` finds a finished period and `settleLeftover()` answers it. Nothing
  moves without a yes. `settings.reset.to` is an envelope id, `ask` or `leave`. Money that arrived after the period ended is not leftover. Both sides of a move share a `groupId`.
- Appearance: `settings.appearance` holds the choices and `lookColors()` turns them into CSS variables. The defaults in
  `styles.css` are the default look and the lock screen, and a test keeps them equal. Text never sits on a photo or a clashing
  color: the `backed` class puts solid panels behind it. New screens must follow this.
- Photos: redrawn on a canvas to drop location data, at most 1600 px and 600 KB, stored encrypted in their own record. The
  original is never stored. A photo goes into a backup only if the person ticks it. Never put photos in this repo or its tests.
- History rows never repeat a word, such as "Food · Food" (`entryRow`). Paychecks and money added have a plus icon.
- Envelopes are all the same type. Never write code that checks for a specific envelope's name or id. Differences are fields: `rule` (`fixed`, `ask`, `remainder` or null), `targetCents`, `withdrawalNeeds`, and so on.
- History is never deleted, except by Reset or Restore. Edits keep the old values; deleted entries stay at $0.00 and can be brought back.
- Saved data is opened only through `openSaved()`, which updates a copy, checks it, and throws `UpdateError` if anything is off.

## Decisions made in Stage 1
- Face ID is not built: no source confirms that passkeys can protect data in an iPhone Home Screen app. Try it on a real
  iPhone first, and always keep the passcode as a way in. Don't claim password autofill works there either.
- Spending Power, Gas, Food and Fun start as spendable. Each envelope can be switched in Settings.
- If a capped envelope needs less than its payday amount to reach its target, it takes that much and the rest goes to its overflow envelope.
- Leftover money is off by default and after an update. Only the Full example turns it on and picks Money Cushion;
  everyone else starts on "Ask me each time". History entries are always called "Weekly leftover". Several missed periods are asked about once. Closing the question leaves a reminder on Home.
- The cushion can't be switched off while it holds money, so no balance disappears from view.
- Purchases and withdrawals may go below zero only after a warning. Recurring payouts always post, with a shortfall warning.

## Stage plan
- **Stage 1 (built):** envelopes, optional features, payday split, recurring payouts, budget periods, leftover money, spending log, history, appearance, offline install,
  passcode lock, encrypted storage and backups.
- **Tabs and lending (built, 1.9.0):** lending, payments, gifts, write-offs, Owed to me (called Money out in 1.9.0) and the $10,000 warning.
- **Statements (built, 1.10.0):** a person's tab as a PDF or text message, with optional agreed terms.
- **Layout cleanup (built, 1.12.0):** no new features and no change to money, saved data or backups.
- **Interest (built, 1.11.0):** simple or compound rates on a tab with a cap, interest in payments and statements, and "What could I have earned?".
- **I owe (built, 1.13.0):** debts to others with payments, optional exact dates and forgiven amounts. No interest.
- **Payoff plans (built, 1.14.0):** a calculator and payment tracking for one purchase with a deadline. No interest.
- **Cash and bank (built, 1.15.0):** the split per envelope, the payday checklist and Total money.
- **Protected envelopes and What's new (built, 1.16.0):** a warning before money leaves a marked envelope, and a list of what each version changed.
- **Updated welcome (built, 1.17.0):** the welcome matches the current app. No change to saved data.
- **Help guide (built, 1.18.0):** step-by-step topics in Settings with a search. No change to saved data.
- **Add or take out money (built, 1.19.0):** one button on Home for one envelope or several at once, with quick amounts.
- **Texts in one place (built, 1.20.0):** all older words moved to `js/text.js`, with nothing visible changed. The first of two steps for optional Spanish.
- **Spanish (built, 1.21.0):** the whole app in Spanish, chosen by the person, with its own passphrase words (only words never written with an accent or ñ). No change to saved budgets or backups.
- **Home Screen guide (built, 1.22.0):** clearer steps in Help, and a small link to them before setup. No change to saved data.
- **Legal and privacy (built, 1.23.0):** one page in Help, a changed last welcome text, and a LICENSE file. No change to saved data.
- **Easier to see, tap and use (built, 1.24.0):** contrast, larger text, zoom, keyboard and VoiceOver. No new features and no change to money, saved data or backups.
- **Clearer Home (built, 1.25.0):** a new layout for Home only. No new features and no change to money, saved data or backups.
- **Clearer Spending (built, 1.26.0):** a new layout for Spending only. No new features and no change to money, saved data or backups.
- **Clearer Payday (built, 1.27.0):** a new layout for Payday only. No new features and no change to money, saved data or backups.
- What comes next is planned outside this repo. Start nothing new until the owner says so. New kinds of entries plug into `tabEntries` or the `type` and
  `source` of history entries, and new payday rules into `previewPayday`.
