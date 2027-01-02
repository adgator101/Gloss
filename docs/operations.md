# Running the Gloss beta without a VPS

For a zero-budget trial, start with `npm run dev` on the existing computer. It runs both Studio and a private PostgreSQL cluster. Keep the workstation launcher private. A public beta needs HTTPS, real OAuth credentials and a separate database.

## Free hosted trial

The [Render blueprint](../render.yaml) defines one free Node service. It serves the built Studio and API on the same origin. The [Render free tier](https://render.com/docs/free) sleeps after 15 minutes without traffic, has shared monthly limits and is intended for testing. Expect a slow first request after sleep. Use a managed PostgreSQL database such as a project on [Neon Free](https://neon.com/pricing). Review current quotas and disable paid overages. Start with staging only. Use a separate project, hostname, session key and OAuth client for any production installation.

1. Create the database, restricted `gloss_runtime` login and migration owner following the [database setup](../apps/api/README.md). Use direct PostgreSQL URLs with only `sslmode=verify-full` in the query string. The application checks row security at startup. Keep the owner URL out of the web service. Verify a backup of any existing database before running `NODE_ENV=production npm run db:migrate` with `GLOSS_MIGRATION_URL` in a protected shell.
2. Select a service name and configure the three origins in the blueprint to the exact assigned HTTPS origin. Configure the runtime `DATABASE_URL`, independent persistent 32-byte base64url values for `GLOSS_SESSION_KEY` and `GLOSS_LIBRARY_KEY`, Google credentials, and allowed extension origins in Render's environment settings. Register the Google callback and extension IDs using the [deployment guide](studio-deployment.md). No credentials belong in YAML. The blueprint limits each pool to four clients. Idle maintenance skips empty sweeps when the only requests are health checks.
3. Confirm the application and `/v1/health` on the same hostname. Run a real test of Google login, device approval, recovery and sign-out with disposable data before inviting anyone. A positive health flag confirms configuration only. The landing site and store submission are separate.
4. For subsequent deploys create protected GitHub environments named `staging` and `production`. Set the variable `GLOSS_STUDIO_ORIGIN`, and secrets `GLOSS_MIGRATION_URL` and `RENDER_DEPLOY_HOOK` on each. Restrict access to trusted main revisions. Keep automatic service deploys off. After a green push run on main, manually dispatch **Deploy verified Studio release** for staging. It builds the clients, migrates, [deploys the checked commit](https://render.com/docs/deploy-hooks) and verifies the release header, HTML, security headers and API flags. Repeat for production only after staging validation and backup verification.
5. If deployment fails, check the release header and migration journal before retrying. Revert application code only when it can read the installed schema and encrypted format. For incompatible changes stop writes and restore into a separate database for verification before switching over.

## Release checks

The hosted blueprint runs `npm run ops:preflight` before starting the combined web service. This offline check uses the runtime environment. It checks matching origins, the Google configuration, database URL, optional Sentry configuration and separation from privileged credentials. It prints fixed labels only. Run this command in the protected runtime environment to diagnose missing settings. The local development server uses its own settings.

The release workflow runs `npm run ops:preflight -- deploy` before migrations. This checks the shape of the revision, origin and deploy hook. The hook and migration URL belong in separate workflow steps. A syntactically valid hook can still be expired or point at the wrong service. Verify the target in the provider dashboard before deploying.

After the service publishes the expected revision, the workflow starts one Google sign-in flow and inspects the destination, callback, PKCE parameters and secure login cookie. It discards the cookie and never contacts Google. Complete a real sign-in on staging to verify provider registration, consent, callback and account creation.

## Encrypted backups

The scheduled workflow is inactive until the repository variable `GLOSS_ENABLE_BACKUPS` is `true`. In the protected `production-backup` environment supply `PGHOST`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` and the ASCII-armored public encryption key `BACKUP_PUBLIC_KEY`. Keep its private key offline. A dedicated backup identity must be able to dump every tenant despite forced row security. If the provider cannot grant that capability, use its managed backups and leave the workflow off. Never give the application this access.

Use a PostgreSQL client at least as recent as the server, with system CA support. [The backup script](../ops/backup.sh) pipes a custom PostgreSQL dump directly to GnuPG and refuses to overwrite an existing archive. The workflow retains ciphertext for seven days. Check storage and Actions quotas, monitor failures and keep a separate protected copy for disaster recovery. The archive contains sensitive account metadata even though the learning data is already encrypted.

Rehearse on an isolated, empty target with matching roles. Configure trusted local connection settings for the target, then run the following from a recovery workstation.

```bash
set -o pipefail
gpg --decrypt gloss.dump.gpg | pg_restore --exit-on-error --single-transaction --dbname=gloss_restore
```

Keep the matching library key in a separate protected recovery store. Check the migration journal, runtime role, counts and a disposable user's recovery before relying on the backup. No restore job writes to production.

## Monitoring

The API emits minute windows with request count, 5xx count, requests over one second, average latency, pool usage and dropped events. Alert on sustained errors, waiting connections and dropped events. Client reports and Sentry export are off by default.

- Set `GLOSS_SENTRY_DSN` on the server only to enable sanitized 5xx envelopes. Use a dedicated hosted Sentry project with PII and replay disabled. Confirm processing terms, IP controls and retention before rollout. Credentials, library records, page URLs, raw exceptions and stack traces are excluded.
- Only after consent and disclosure review, build with `GLOSS_DIAGNOSTICS=1` for coarse error and unhandled rejection counts from Studio, the popup and the worker. The content script never subscribes to general page errors. Clients send only a surface and category through the authenticated API. Client and server limits bound volume. A 20-character API reference maps to the [Sentry event](https://docs.sentry.io/api/events/retrieve-an-event-for-a-project/) by appending twelve zeros. Missing events can indicate filtering, limits or delivery failure.
- To disable, clear the server DSN and rebuild clients without the flag. Verify retention settings at the provider.
