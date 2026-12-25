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
- **Never assume one person's setup.** Everything beyond envelopes is optional. If a feature is off, don't ask for it or show it.
- **Never push without the owner's approval for that specific change.** Scan files and history for personal data first.
- **No analytics, trackers, or third-party scripts or fonts.** Search engines are told to stay out.
- **All user data stays on the device.** The app makes no network requests except for its own files.
- **Money is stored as integer cents, never floats.** Turn text into cents only with `parseMoney`.
- Do as much as possible without asking. Stop only when the owner must act, and give exact steps.

## Run and test (nothing to install; needs Node 22+)
- Run: `node tools/serve.mjs`, then open http://localhost:8080. Encryption needs https or localhost, so a phone
  can't use the app over plain Wi-Fi.
- Test: `node --test tests/*.test.mjs`
- **After changing any app file: `node tools/stamp.mjs`.** Installed phones only update when the stamp in `sw.js`
  changes. A test fails if you forget. New app files must be added to `FILES` in `sw.js`.

## How it is built
Plain HTML, CSS and JavaScript modules. No frameworks, packages or build step.

| File | Job |
|---|---|
| `js/engine.js` | Every money rule. No screen or storage code. |
| `js/money.js`, `js/dates.js` | Cents and calendar-date helpers |
| `js/seed.js` | Suggested envelopes, presets and `newBudget()`, all at $0.00 |
| `js/vault.js` | Passcode rules, encryption, wrong-passcode delays |
| `js/store.js` | Saves the encrypted records in IndexedDB: the budget and the background photo |
| `js/theme.js` | Themes and colors, and the math that keeps text readable |
| `js/photo.js` | Shrinks and cleans a chosen photo |
| `js/gate.js` | Setup and lock screens, feature names, schedule fields |
| `js/views.js`, `js/html.js` | Data to HTML. `h` escapes every value. |
| `js/app.js` | Taps, forms, locking, saving, payout catch-up on open |
| `sw.js`, `manifest.json` | Offline use and install |

- Balances change only through `addEntry`, `editEntry` and `voidEntry`, so each balance equals the sum of its history.
- Every change goes through `commit()` in `app.js`: change a copy, encrypt and save it, then show it.
- Data on disk and in backups is always encrypted (AES-256-GCM, PBKDF2-SHA-256 key from the passcode). The passcode is
  never stored. The key and the readable data exist only in memory while unlocked; `lock()` drops both.
- First run: passcode, pick-and-mix setup, encrypted backup, and only then is anything saved.
- Setup is one form: tick suggested envelopes or add your own, then turn on extras. At least one envelope is needed, but
  no particular one. The presets (empty, simple, full) only fill in the form. `syncSetup()` keeps its menus matched to the ticks.
- Each purchase has its own envelope. `defaultPurchaseEnvelope()` picks the last one used, then the main one, then the first.
- `settings.spendingEnvelopeId` is the main spending envelope: shown first on Home, and where leftovers come from. It can be
  null, and every screen must cope with that.
- Features: `payday`, `payouts`, `weekly` and `reset` are flags in `settings.features`. `cushion` is on while an envelope marked
  `cushion` is active. Check them with `hasFeature()` and change them with `setFeature()`. Off keeps the settings for later.
- Pay schedules (weekly, biweekly, semimonthly, monthly) are in `js/dates.js`. A paycheck can be entered on
  any date. The schedule also sets the budget period, `periodOf()`: weekly and two-week periods start on the budget-week start
  day, the others on payday. With payday rules off, the same schedule is shown without mentioning pay.
- Recurring payouts have a name, amount, day (31 means the last day of short months) and envelope. They catch up after the
  app was closed, but never charge for time before they were added, changed or switched on.
- In forms, `data-when="field:value|value"` shows a part only while that field has one of those values.
- Leftover money (the `reset` feature): `pendingLeftover()` finds a finished period and `settleLeftover()` answers it. Nothing
  moves without a yes. `settings.reset.to` is an envelope id, `ask` or `leave`. Money that arrived after the period ended is not leftover. Both sides of a move share a `groupId` and are canceled together.
- Appearance: `settings.appearance` holds the choices and `lookColors()` turns them into CSS variables. The defaults in
  `styles.css` are the default look and the lock screen, and a test keeps them equal. Text never sits on a photo or a clashing
  color: the `backed` class puts solid panels behind it. New screens must follow this.
- Photos: redrawn on a canvas to drop location data, at most 1600 px and 600 KB, stored encrypted in their own record. The
  original is never stored. A photo goes into a backup only if the person ticks it. Never put photos in this repo or its tests.
- Envelopes are all the same type. Never write code that checks for a specific envelope's name or id.
  Differences are fields: `rule` (`fixed`, `ask`, `remainder` or null), `targetCents`, `withdrawalNeeds`, and so on.
- History is never deleted, except by Reset or Restore. Edits keep the old values; canceled entries stay at $0.00.
- If the saved data's shape changes, raise `SCHEMA_VERSION` and add a step to `upgrade()`, which runs on unlock
  and on restore. Phones in use hold older data, so keep every old step and test it.

## Decisions made in Stage 1
- Spending Power, Gas, Food and Fun start as spendable. Each envelope can be switched in Settings.
- If a capped envelope needs less than its payday amount to reach its target, it takes that much and the rest goes to its overflow envelope.
- Leftover money is off by default and after an update. Only the Full example turns it on and picks Money Cushion;
  everyone else starts on "Ask me each time". History entries are always called "Weekly leftover".
- Several missed periods are asked about once. Closing the question leaves a reminder on Home.
- The cushion can't be switched off while it holds money, so no balance disappears from view.
- Purchases and withdrawals may go below zero only after a warning. Recurring payouts always post, with a shortfall warning.

## Stage plan
- **Stage 1 (built):** envelopes, optional features, payday split, recurring payouts, budget periods, leftover money, spending log, history, appearance, offline install,
  passcode lock, encrypted storage and backups.
- **Stage 2 (not started):** debts, Pay in 4 and installment plans, loans, bill pay-on rules, Google Calendar links.
  Where they plug in: `scheduledPayouts` (a list of recurring payouts), the `type` and `source` of history entries,
  and new rule types in `previewPayday`.
