# Release checklist

Folio 1.1 is an unpacked desktop Chrome test build. Distribution, signing and service deployment are separate owner decisions. No files in this repository contain a live Plaid or model credential.

## Local verification

- Run `npm ci`, `npx playwright install chromium` and `npm run release`. Inspect `out/SHA256SUMS`. Package builds use a fixed ZIP timestamp and check the bytes of every compressed entry. The SHA-256 list supports integrity checks, not publisher authentication.
- `Folio.zip` has `manifest.json` at its root. Only this ZIP is an extension. The other ZIPs contain optional tools or source. Never place environment files, bank exports, encrypted user databases or backups in any package.
- Use a clean Chrome profile and load the unpacked folder. Test toolbar launch, keyboard navigation, model-offline use, manual lock, recovery, real passkey provider compatibility and denied permissions. Back up the personal workspace before any reinstall or ID change.
- Test real Chrome permission prompts and origin restrictions on each supported OS, with and without a local model. Verify that remote inference and agent access require intentional opt-in. Use dummy data during testing.
- The browser fixtures verify WebAuthn encryption with a virtual authenticator. A physical device or a particular third-party passkey provider may lack PRF support. Always test passphrase recovery.
- Test SimpleFIN with its public demo and an authorized live account before public release. Check the setup flow, revocation, currency handling and coverage against bank statements.
- Run an authorized Plaid Sandbox session end to end against the private connector. Exercise institution OAuth, pending and posted changes, reauthentication, history availability, disconnection and retry behavior before enabling production. Check current [Plaid Trial eligibility](https://support.plaid.com/hc/en-us/articles/39994173227159-What-is-the-Plaid-Trial-plan). Do not share one connector or project key across users.
- Validate the Worker on your own testing account before offering a hosted deployment. The optional Worker is single-owner. A managed multi-user service needs per-user authentication, authorization, isolation, token lifecycle management, rate limits, monitoring, recovery and a privacy review.
- Test large statements and duplicates against known totals. Review dependency advisories and arrange an independent security review before entrusting a production release with financial records.

## Public distribution

1. Decide on the name, ownership, open-source license and support contact. Review the bundled third-party notices, merchant marks and [artwork notes](ART.md).
2. The included manifest key is public test identity material, never a private signing key. Follow the [Chrome manifest key guide](https://developer.chrome.com/docs/extensions/reference/manifest/key) to align a production ID with your actual store listing. Changing IDs affects both storage and passkeys. Migrate using a passphrase backup and enroll a new passkey.
3. Review [Chrome Web Store policies](https://developer.chrome.com/docs/webstore/program-policies/) and [privacy disclosures](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy/). Prepare a public privacy policy that accurately reflects the chosen architecture and providers. The included local privacy guide describes this build. It is not a hosted policy or legal sign-off.
4. Explain optional host access for SimpleFIN Bridge, user-specified inference servers, the owner's private bank connector and loopback agent bridge. Confirm the store build has no mandatory host grants, content scripts, remote scripts or bank credentials. Support currently targets desktop Chrome with Manifest V3. Mobile compatibility is not assumed.
5. Prepare store screenshots with fictional records only. Never upload real statements, secret files, connector bundles or private user information. Publication requires explicit owner authorization.

