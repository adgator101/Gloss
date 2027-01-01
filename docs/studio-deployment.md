# Deploy Gloss and link the browser extensions

The app on the web and its copy inside the extension use the same Gloss account and encrypted wordbook. Deployment tells the extension which Gloss server to use. Linking gives an installed extension its own session for the learner’s existing account. The released beta predates this account flow.

## What the learner does

1. Open the installed extension and choose **Connect with Gloss**. The hosted site opens at `/link`.
2. Sign in with Google and choose **Connect extension** on that site. A trusted click approves this browser. The extension handles the short-lived exchange automatically. Chrome also offers a fallback code that expires after two minutes.
3. Return to the popup. Save a word from an article or caption. Confirm the word, context and review progress in both clients.
4. Restart the browser. The extension should reconnect automatically and retain its authorization for up to 30 days. Check individual session revocation and sign-out everywhere from **Account → Devices & security** on the website.

Each browser profile connects separately. After upgrading from beta, import from the original profile using **Account → Import previous browser data**. [Account screen](../apps/web/src/Account.tsx) · [Account protocol](../apps/api/README.md#account-protocol)

## Prepare staging and production

The [operations guide](operations.md) includes a free beta configuration for a single service and separate managed database. A production deployment requires separate capacity planning and recovery checks.

Use a stable HTTPS hostname for each environment. The examples below use `https://studio.example.com` for production. Use a separate hostname, database, Google OAuth client, and session key for staging. The landing site can stay on its own host and link to the app and the released extension listings.

1. **Provision the API and database.** Use PostgreSQL 15 or later. Back up an existing database before running `NODE_ENV=production npm run db:migrate` as the migration owner. Supply `GLOSS_MIGRATION_URL` only to that job after creating the restricted runtime role. Give the Node API its own restricted runtime login and verified database TLS. Start it with `NODE_ENV=production npm run start:api` behind the reverse proxy. [Database setup](../apps/api/README.md#postgresql-setup)
2. **Put the app and the API on the same public origin.** Serve `apps/web/dist` at `/` and proxy `/v1/*` to the Node API before any static route fallback. Pages have real addresses such as `/wordbook`, so answer every other path that is not a file with `index.html`. `apps/web/vercel.json` already does this on Vercel. Preserve the request’s `Origin`, `Cookie`, and `Authorization` headers and the API’s `Set-Cookie` responses. Apply the app’s security headers. Keep API responses out of caches and request bodies and credentials out of proxy logs. Verify `/v1/health` and a real sign-in. [App hosting configuration](../apps/web/vercel.json) · [API setup](../apps/api/README.md#postgresql-setup)
3. **Configure Google sign-in for the hosted app.** Register `https://studio.example.com/v1/auth/google/callback` as an authorized redirect URI on a Google OAuth Web application client. Keep `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GLOSS_SESSION_KEY`, `GLOSS_LIBRARY_KEY`, and `DATABASE_URL` in the API environment. The extension uses the Gloss pairing code, so this flow needs one web OAuth client per environment. [API environment](../apps/api/.env.example) · [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server?hl=en)
4. **Align the client and server origins.** Set `GLOSS_WEB_ORIGIN` and `GLOSS_API_ORIGIN` on the server and `GLOSS_STUDIO_ORIGIN` at build time to the same exact HTTPS origin, without a path or trailing slash. Set `GLOSS_EXTENSION_ORIGINS` on the API for exact store origins. Set `GLOSS_FIREFOX_APPROVAL=1` for installation-specific Firefox approval. [Build settings](../scripts/account-build.ts) · [API origin configuration](../apps/api/src/config.ts)

Build each environment’s artifacts after setting its origin. Use the production build command for the HTTPS staging candidate as well as for production, with the corresponding hostname each time.

```sh
GLOSS_STUDIO_ORIGIN=https://studio.example.com npm run build:production
```

Deploy `apps/web/dist` and package `apps/extension/dist` for Chrome and `apps/extension/dist-firefox` for Firefox. The build also produces `apps/landing/dist`. Use release artifacts from a fresh build after running tests because the browser and account tests can overwrite the same output directories. [Build and test instructions](../README.md#browser-and-database-tests)

## Register Chrome

Use the Chrome Web Store item ID for the listing. Add `chrome-extension://<item-id>` to `GLOSS_EXTENSION_ORIGINS`. Test the installed store build or an unpacked staging build with the store item’s public manifest key. Updating under the same listing preserves access to earlier browser data. See [extension identity](https://developer.chrome.com/docs/extensions/reference/manifest/key).

## Approve a Firefox installation

Keep the [Gecko add-on ID](https://extensionworkshop.com/documentation/develop/testing-persistent-and-restart-features/) stable for signing and updates. The internal UUID varies with each installation. With `GLOSS_FIREFOX_APPROVAL=1`, each installed copy can request approval from a signed-in learner on the configured website. The extension must have [host permission](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions) for the app.

- The background page creates a one-use verifier for the tab. The authenticated approval includes a SHA-256 challenge and the exact installation origin. The API checks both again when exchanging the short-lived code. A different installation or a manual code cannot complete this exchange.
- Forward `Authorization`, `Origin` and `X-Gloss-Installation` to the API. Firefox can omit Origin on a GET. The extension supplies the installation header on these reads. On writes the API requires the browser’s own matching Origin. Exclude these headers from logs. Extension requests carry no cookies. The dynamic approval path grants no CORS access.
- Setting the flag to `0` limits installation approval to statically registered origins. An administrator can register an exact pilot origin such as `moz-extension://<internal-uuid>`. Keep wildcards disabled.
- Run `npm run test:account` and then `npm run test:firefox-account` with a recent `firefox` executable on PATH. The second suite uses two separate temporary profiles, no preconfigured extension IDs, fixture sign-in and a disposable database. Repeat against the signed add-on and live staging sign-in before release. Review the [Firefox consent declaration](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/) for each release.

## Release checks

- Verify `/v1/health` advertises `features.accountInvites`, `features.friends`, `features.libraryRecords` and `features.libraryPages` on every API instance before deploying clients. Test a library upgrade and a second-device sync on staging. Check that email discovery starts disabled and that resetting an invite link invalidates the old one. Use two staging accounts to send a fresh invite link, accept a request, exchange a recap, withdraw it and remove the connection. Confirm another account cannot access these cards.
- Verify one-time migration with both kinds of old credentials, revocation of other devices and deletion on a disposable account. Confirm a recent web sign-in is required for deletion.
- Run `npm run test:account` for the existing Chromium and PostgreSQL account path, plus the repository’s local release checks. Build fresh artifacts and test the installed packages against staging with live Google sign-in. [Release checklist](../SECURITY.md#before-release)
- Exercise the full flow in clean profiles. Link an existing account, save from a webpage and a YouTube caption, see the word and captured context in the hosted app, and confirm that review progress is visible in both clients. Repeat after a browser restart and with a different account.
- Confirm rejection of expired or reused codes and incorrect wordbook credentials. Check that a beta upgrade imports the intended wordbook when the learner confirms. Test a database restore and keep the prior working app and API builds available during rollout.
- Once an account-enabled store build is live and verified, update the landing page install link and instructions for that browser. Check that the install link opens the correct store listing and **Open Gloss** in the popup opens the app.
