# Budget app

A personal envelope-budgeting app: phone-first, installed on an iPhone from Safari (Add to Home Screen).
The owner is not a professional developer, so explain things in plain language.

## Hard rules
- **Zero cost.** No paid services, APIs, subscriptions or new accounts. Ask before anything that could cost money.
- **Legal and low-risk.** No bank logins, no scraping, no real personal data in code or in the repo.
- **Never write the owner's name, real amounts, pay dates or payees anywhere in this repo**: not in code, tests,
  docs, sample data, screenshots or commit messages. Real amounts are typed on the phone during setup.
  Commit with the repo's own anonymous git identity and `TZ=UTC`.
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
| `js/seed.js` | Starting envelopes, rules, categories and the made-up sample data |
| `js/vault.js` | Passcode rules, encryption, wrong-passcode delays |
| `js/store.js` | Saves the encrypted record in IndexedDB |
| `js/gate.js` | First-run setup and lock screens |
| `js/views.js`, `js/html.js` | Data to HTML. `h` escapes every value. |
| `js/app.js` | Taps, forms, locking, saving, rent catch-up on open |
| `sw.js`, `manifest.json` | Offline use and install |

- Balances change only through `addEntry`, `editEntry` and `voidEntry`, so each balance equals the sum of its history.
- Every change goes through `commit()` in `app.js`: change a copy, encrypt and save it, then show it.
- Data on disk and in backups is always encrypted (AES-256-GCM, PBKDF2-SHA-256 key from the passcode). The passcode is
  never stored. The key and the readable data exist only in memory while unlocked; `lock()` drops both.
- First run: passcode, setup amounts, encrypted backup, and only then is anything saved.
- Envelopes are all the same type. Never write code that checks for a specific envelope's name or id.
  Differences are fields: `rule` (`fixed`, `ask`, `remainder` or null), `targetCents`, `withdrawalNeeds`, and so on.
- History is never deleted, except by Reset or Restore. Edits keep the old values; canceled entries stay at $0.00.
- If the saved data's shape changes, raise `SCHEMA_VERSION` and convert old data in both `unlock()` and `readState()`.

## Decisions made in Stage 1
- Only Spending Power counts as spendable at first. Each envelope can be switched in Settings.
- If a capped envelope needs less than its payday amount to reach its target, it takes that much and the rest goes to its overflow envelope.
- Budget weeks run payday to payday. Both days can be changed in Settings.
- Rent due before the first launch or a reset is not charged. The first payout is the next 1st.
- Purchases and withdrawals may go below zero only after a warning. Rent always posts, with a shortfall warning.

## Stage plan
- **Stage 1 (built):** envelopes, payday split, rent payout, spending log, history, offline install,
  passcode lock, encrypted storage and backups.
- **Stage 2 (not started):** debts, Pay in 4 and installment plans, loans, bill pay-on rules, Google Calendar links.
  Where they plug in: `scheduledPayouts` (monthly payouts are a list), the `type` and `source` of history entries,
  and new rule types in `previewPayday`.
