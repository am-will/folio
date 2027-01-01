# Folio

A local-first personal finance workspace for desktop Chrome. Track spending, explore budgets and ask a local model about your transactions. Folio opens in a full browser tab. Closing it locks the workspace and stops scheduled work. CSV imports, calculations and graphs work offline.

**Preview build · 1.2.3** · [Download the unpacked extension](https://github.com/am-will/folio/archive/refs/tags/build-v1.2.3.zip) · [Build from source](#build-and-verify) · [Project history](docs/HISTORY.md)

Bank feeds can return partial history. Compare the month with your bank statement before relying on totals. Keep personal statements, access tokens, backups and screenshots of real accounts out of public issues.

![Folio dashboard with fictional records](docs/overview.png)

## Install the extension

1. Unzip the [1.2.3 extension archive](https://github.com/am-will/folio/archive/refs/tags/build-v1.2.3.zip) into a permanent folder. If you cloned the source, [build it first](#build-and-verify) and use the generated `dist` folder.
2. Open `chrome://extensions` in desktop Chrome, enable **Developer mode** and choose **Load unpacked**. Select the folder that directly contains `manifest.json`.
3. Open Folio from Chrome’s extensions menu. Explore the fictional demo, then select **Set up Folio**. You can create an offline workspace before connecting accounts or a model.
4. Store your recovery passphrase safely, or choose **Generate a recovery key instead** after enabling passkey setup. The generated key is shown only once. Enable **Set up a passkey** during onboarding, or go to **Settings → Security & backups → Add passkey**. A provider with WebAuthn PRF support is required for encrypted passkey unlock. Keep the passphrase or generated key to recover on another device.
   If your provider cannot save or verify a passkey, try **Preferred passkey method** with a different provider. Use the same provider for both prompts. A passkey entry in a password manager is only usable after Folio confirms verification.
5. Download an encrypted backup before removing, reinstalling, or switching profiles. Restore into a fresh profile using **Set up Folio → Restore backup**. A passkey by itself cannot restore a lost database. If you generated a key, paste it into the passphrase field.

The [getting started guide](public/start.html), [bank connector instructions](public/connector.html) and [privacy guide](public/privacy.html) are also included in the extension. The guide opens from Settings.

## Bank sync with SimpleFIN

Open **Accounts → Connect with SimpleFIN**. [Check institution support](https://beta-bridge.simplefin.org/search-institutions) and [SimpleFIN Bridge pricing](https://bridge.simplefin.org/). Link banks on SimpleFIN, add an app there and paste its one-time Setup Token into Folio. Approve the two optional Bridge hosts and choose which accounts to save. No helper or developer account is required. The feed may include all linked accounts, balances and holdings. Folio retains selected accounts in the workspace currency and posted transactions, discarding balances and holdings. Use only one source per account.

Folio reads the most recent 44 days while unlocked. Use **Load older transactions** for earlier windows. Historical coverage varies. A repeat sync updates matching IDs, preserves manual changes and keeps prior history when data disappears from the feed. Check corrections and missing entries against your bank. Disconnect locally to forget access, then revoke the token on SimpleFIN. Backups omit access credentials. [Bank sync guide](public/connector.html).

**Transactions → Sync full month** requests the selected calendar month for every selected SimpleFIN account. For the current month, it checks through now. With automatic sync enabled, Folio also makes a one-time check of the previous month if an account has activity but no saved rows in the first week and no month check has run. Expand the date range to inspect posted dates, debits and credits per account. Dates alone cannot prove completeness. Use **Compare CSV** with the bank’s posted transactions to see unmatched entries on either side. This check runs locally without adding or changing records.

Search for a signed or unsigned amount across all dates. **Manual entries** appears in both the category and account filters. It includes only entries you added yourself. A bank transaction you recategorized remains a bank transaction.

Folio treats recognized credit card payments as transfers and other positive card credits as reductions in spending. Check the detected account type in **Accounts** and override it there for custom card names. Open a transaction to see the reason, inspect a matched transfer or save an individual correction. Merchant rules and manual corrections take priority.

If the account list times out after setup, keep your saved connection. Use **Accounts → Choose accounts → Refresh account list** once and allow up to three minutes. SimpleFIN can count requests even if Folio times out. Use `node tests/slow-bridge.mjs` after building to verify this flow with a simulated 46-second response.

## Manual transactions and sharing your screen

- **Transactions → Add transaction** records income or an expense. Set a repeat frequency and optional end date. **Twice monthly** posts on the 15th and the last calendar day, starting on or after your start date. Enter the amount for one payment. **Every two weeks** follows a 14-day interval. Only payments due through today enter the ledger. Manual entries are independent of bank feeds. Avoid entering the same charge twice.
- **Recurring → Your scheduled entries** shows upcoming payments. Select a series to edit all its payments or stop future ones. Select an individual transaction to change just that payment.
- **Categories** includes Subscriptions, formerly Entertainment. Folio matches common subscriptions offline. Enable **Find subscriptions with my local model** to check additional merchants on a configured loopback model. Select a transaction to correct its category. For imported bank records you can also apply a merchant rule.
- **Settings → Streamer mode** replaces account numbers in account labels with fictional digits. It leaves amounts, merchants and dates visible. Free text, model conversations and exports may still include real details.

## What you can do

- Filter and search accounts, categories, merchants, dates and transaction types. Import signed amounts or debit/credit columns. Map date and decimal formats, invert signs and review duplicates before committing. Export selections for reconciliation.
- View spending, income, net cash flow, savings and budget progress. Open chart points, category slices and findings to inspect their records. Customize and pin charts, download high-resolution PNGs or export chart data.
- Group merchants with local rules. Review recurring payments, price changes, large purchases, possible duplicate charges, upcoming bills and potential savings. Suppress false positives. No bank records or subscriptions are changed.
- Try six budget methods, enter savings targets and simulate contributions. Create cash flow, spending, subscription or alert reports. Schedules run while unlocked and catch up with the latest complete period.
- Ask built-in questions even without a model. For open-ended chat choose Ollama, LM Studio, llama.cpp, MLX, an OpenAI-compatible endpoint or explicitly enabled OpenAI. Choose independent conversation, planning and categorization model IDs on one server. Use Basic mode without tool calling. There is no automatic fallback to a cloud endpoint.
- Optional [agent setup](docs/AGENTS.md) supports a local MCP client, CLI and reviewed JSON settings. Read, edit and sync grants are separate. No grants are enabled by default.

## Data flow and scope

One personal workspace per Chrome profile, one currency per workspace. Data does not automatically sync between devices. All money calculations use integer minor units. Posted income minus spending after refunds gives net cash flow. Pending entries and internal transfers are excluded. Ambiguous transfers, category hints, forecasts and recurring matches need human review. This is a transaction dashboard, not an account balance, investment valuation or financial advice service.

The browser stores AES-GCM encrypted records in IndexedDB. A random data key is wrapped with a recovery key derived using PBKDF2-SHA256 and a random salt. The optional passkey wraps the same data key via a separate WebAuthn PRF operation. Folio verifies the new credential before registering it. The passphrase stays usable. Removing the passkey rotates the data key. Encrypted backups omit passkey data, pairing keys and model API keys. Plain CSV, PNG and report exports are sensitive. See the [privacy guide](public/privacy.html) for limitations.

For optional advanced Plaid sync use **Folio-Connector.zip**. Each owner runs a separate connector either on loopback or as a private Cloudflare Worker. Bank passwords are entered only with the institution or [Plaid Hosted Link](https://plaid.com/docs/link/hosted-link/). The connector requests Transactions only and strips balances and raw identifiers. It holds provider tokens server-side. Follow the [setup guide](public/connector.html). Eligible [Plaid Trial](https://support.plaid.com/hc/en-us/articles/39994173227159-What-is-the-Plaid-Trial-plan) projects support up to ten production Items in total, including duplicate and removed connections. A shared project cannot provide ten free connections per person. Availability and pricing are controlled by Plaid.

Chat computes a query over matching ledger data in the tab. It may send the question, recent chat, scoped results and up to 50 examples to the configured model. The context setting guides an approximate input budget. Ollama also receives its native context parameter. No model has bank-write tools. An inference server, including one on localhost, may forward requests. Verify its deployment independently.

## Build and verify

Use Node 24.10 or newer. All extension code, fonts, icons and imagery are bundled locally. No browser content scripts, analytics or externally hosted JavaScript are used.

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run verify
```

`npm run release` runs the build and tests, then emits **Folio.zip**, **Folio-Connector.zip**, **Folio-Agent.zip**, **Folio-Source.zip** and `out/SHA256SUMS`. The connector and MCP CLI use Node’s built-in APIs and bundled dependencies. `npm run dev` is a UI development preview. Use the actual extension to test permissions, storage and passkeys. Avoid real data in the development preview.

Browser tests launch disposable profiles using the unpacked extension. They use virtual WebAuthn authenticators, a loopback model fixture and a simulated Plaid API. The loopback integration fixture adds a single 127.0.0.1 grant to its disposable copy because headless Chrome cannot approve native permission prompts. The SimpleFIN fixture uses two Bridge hosts in an isolated test build. Run `node tests/simplefin.mjs --demo` to check the public demo using fictional data, or `node tests/upgrade.mjs /path/to/previous/build` to verify an in-place update in an isolated test profile. A separate test verifies the shipping manifest and denial of an optional host permission. Tests do not use your real browser profile, Plaid account, model or banking credentials.

## Distribution status

This preview is distributed as an unpacked extension for desktop Chrome. Read the [release checklist](docs/RELEASE.md) for testing and distribution considerations. The source is public for inspection. No open-source license has been selected. The extension build includes third-party notices in `NOTICES.txt`. See the [artwork notes](docs/ART.md).

