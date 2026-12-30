# Deploy Gloss and link the browser extensions

The app on the web and its copy inside the extension use the same Gloss account and encrypted wordbook. Deployment tells the extension which Gloss server to use. Linking gives an installed extension its own session for the learner’s existing account. The current account-enabled build supports manual linking with a two-minute, single-use code. The released beta predates this account flow.

## What the learner does

1. Install the account-enabled Gloss extension. Open its toolbar popup and choose the link to get a code. It opens the hosted site at `/link`.
2. Sign in with Google on the hosted site. Create a wordbook or unlock the existing one. In **Account**, choose **Link extension** and copy the code.
3. Return to the extension’s popup, paste the code within two minutes, and unlock the wordbook there. When the extension redeems the code, the API issues a separate session for that account. The learner’s passphrase or recovery key unlocks the same library in the extension.
4. Save a word from an article or caption. Open the hosted Wordbook and refresh it if it was already open. The saved word and its captured context should appear. Complete a review and check that the extension sees the updated progress.

Each browser profile links separately. The current build uses browser-session storage for the extension session, so the learner links and unlocks again after restarting the browser. After upgrading from the beta and linking, confirm the import from the original extension profile through **Account → Import previous browser data**. [Account screen](../apps/web/src/Account.tsx) · [Account protocol](../apps/api/README.md#account-protocol)

## Prepare staging and production

Use a stable HTTPS hostname for each environment. The examples below use `https://studio.example.com` for production. Use a separate hostname, database, Google OAuth client, and session key for staging. The landing site can stay on its own host and link to the app and the released extension listings.

1. **Provision the API and database.** Use PostgreSQL 15 or later. Back up an existing database before applying the schema as its migration owner. Give the Node API its own restricted runtime login and verified database TLS. Start it with `NODE_ENV=production npm run start:api` behind the reverse proxy. [Database setup](../apps/api/README.md#postgresql-setup)
2. **Put the app and the API on the same public origin.** Serve `apps/web/dist` at `/` and proxy `/v1/*` to the Node API before any static route fallback. Pages have real addresses such as `/wordbook`, so answer every other path that is not a file with `index.html`. `apps/web/vercel.json` already does this on Vercel. Preserve the request’s `Origin`, `Cookie`, and `Authorization` headers and the API’s `Set-Cookie` responses. Apply the app’s security headers. Keep API responses out of caches and request bodies and credentials out of proxy logs. Verify `/v1/health` and a real sign-in. [App hosting configuration](../apps/web/vercel.json) · [API setup](../apps/api/README.md#postgresql-setup)
3. **Configure Google sign-in for the hosted app.** Register `https://studio.example.com/v1/auth/google/callback` as an authorized redirect URI on a Google OAuth Web application client. Keep `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GLOSS_SESSION_KEY`, and `DATABASE_URL` in the API environment. The extension uses the Gloss pairing code, so this flow needs one web OAuth client per environment. [API environment](../apps/api/.env.example) · [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server?hl=en)
4. **Align the client and server origins.** Set `GLOSS_WEB_ORIGIN` and `GLOSS_API_ORIGIN` on the server and `GLOSS_STUDIO_ORIGIN` at build time to the same exact HTTPS origin, without a path or trailing slash. Set `GLOSS_EXTENSION_ORIGINS` on the API to the comma-separated, exact origins for the installed builds in that environment. [Build settings](../scripts/account-build.ts) · [API origin configuration](../apps/api/src/config.ts)

Build each environment’s artifacts after setting its origin. Use the production build command for the HTTPS staging candidate as well as for production, with the corresponding hostname each time.

```sh
GLOSS_STUDIO_ORIGIN=https://studio.example.com npm run build:production
```

Deploy `apps/web/dist` and package `apps/extension/dist` for Chrome and `apps/extension/dist-firefox` for Firefox. The build also produces `apps/landing/dist`. Use release artifacts from a fresh build after running tests because the browser and account tests can overwrite the same output directories. [Build and test instructions](../README.md#browser-and-database-tests)

## Register Chrome and pilot Firefox

| Browser | How to configure the link                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome  | Use the item ID from the intended Chrome Web Store listing. If the listing is new, upload the archive as a draft to obtain its item ID. Add `chrome-extension://<item-id>` to the API’s allowlist. Test the installed store build, or start staging with an unpacked build carrying the store item’s public manifest key. Upgrade under the same listing so the browser keeps its extension identity and can see existing browser data. [Chrome extension identity](https://developer.chrome.com/docs/extensions/reference/manifest/key)                  |
| Firefox | Keep the existing Gecko add-on ID for Mozilla Add-ons signing and updates. In each pilot profile, find the extension’s **Internal UUID** in `about:debugging` and add `moz-extension://<internal-uuid>` to the staging API’s allowlist. Verify that staging receives the expected origin during code redemption, then repeat with a second clean profile. Firefox assigns a different internal UUID per installation. [Firefox add-on ID and internal UUID](https://extensionworkshop.com/documentation/develop/testing-persistent-and-restart-features/) |

## Resolve public Firefox linking before rollout

The current API requires an allowlisted extension origin when it redeems a pairing code. A Firefox pilot can use this path if staging receives the allowlisted origin. Public Firefox account linking needs a flow that can authorize an installation without an operator adding its internal UUID. [Current redemption handler](../apps/api/src/server.ts) · [Firefox extension URLs](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/web_accessible_resources)

Prototype an installation-initiated approval flow on staging. The Firefox extension starts a short-lived pairing request from a trusted extension page and opens the the hosted approval screen. The learner signs in and approves the request there. The extension completes the exchange using a one-time credential it kept in the extension, then uses its own revocable session to read and write the wordbook. Keep website cookie checks restricted to the app’s origin. Verify that the extension’s host permission, the pairing API, and authenticated library reads and writes work in fresh profiles without a server allowlist edit. [Firefox host permissions](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions)

Recommended rollout is a Chrome account pilot using the current code flow and a Firefox pilot using exact test origins. Publish Firefox account linking once the clean-profile tests pass. The Chrome manual flow can ship independently. A later onboarding improvement could let Chrome learners approve the installation from the app too.

## Release checks

- Run `npm run test:account` for the existing Chromium and PostgreSQL account path, plus the repository’s local release checks. Build fresh artifacts and test the installed packages against staging with live Google sign-in. [Release checklist](../SECURITY.md#before-release)
- Exercise the full flow in clean profiles. Link an existing account, save from a webpage and a YouTube caption, see the word and captured context in the hosted app, and confirm that review progress is visible in both clients. Repeat after a browser restart and with a different account.
- Confirm rejection of expired or reused codes and incorrect wordbook credentials. Check that a beta upgrade imports the intended wordbook when the learner confirms. Test a database restore and keep the prior working app and API builds available during rollout.
- Once an account-enabled store build is live and verified, update the landing page install link and instructions for that browser. Check that the install link opens the correct store listing and **Open Gloss** in the popup opens the app.
