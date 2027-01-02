# Studio and extension architecture

## Boundaries

| Area | Where to make a change | What to preserve |
| --- | --- | --- |
| Sign-in and recovery | [useAccountAccess](../apps/web/src/useAccountAccess.ts) owns transitions. [AccountGate](../apps/web/src/AccountGate.tsx) renders the current form. | Only legacy wordbooks require a one-time update on the website. An account change invalidates the current view. |
| Account management | [Account](../apps/web/src/Account.tsx) owns profile edits and legacy import. [ExtensionPairing](../apps/web/src/ExtensionPairing.tsx) owns the code and countdown. | Require explicit approval before linking an extension. |
| Library refresh | [useLibraryRefresh](../apps/web/src/useLibraryRefresh.ts) subscribes to the browser and storage events. | Check owner and revision again when applying an asynchronous read. A newer save may have finished while the read was pending. |
| Navigation and practice | [useStudyNavigation](../apps/web/src/useStudyNavigation.ts) tracks the route and focus set. [practiceActions](../apps/web/src/practiceActions.ts) starts rounds. [StudioPanel](../apps/web/src/StudioPanel.tsx) renders one dialog by kind. | Resolve focus slots against the latest library by word and save time. Never keep an answer in a URL. |
| Page interaction | [pageSelection](../apps/extension/src/services/pageSelection.ts) reads the page. [usePageSelection](../apps/extension/src/services/usePageSelection.ts) handles pointer and viewport events. | Check trusted events and editable fields before acting. Keep event registration and cleanup together. |
| Captions and preferences | [SubtitleOverlay](../apps/extension/src/components/SubtitleOverlay.tsx) owns caption timing and interaction. [useTooltipPreferences](../apps/extension/src/services/useTooltipPreferences.ts) reads preferences and local bookmarks. | Release timers and video observers on unmount. Account builds request display settings from the background worker. |

## Save ordering and session history

- [Tooltip saves](../apps/extension/src/services/useTooltipSave.ts) bind pending writes to the original link when a linked device is locked. Changing account or selection invalidates the request. A pending removal refreshes status and requires a fresh click.
- [Studio writes](../apps/web/src/writeGate.ts) reject overlapping actions. The same completion path applies a confirmed revision for edits, single-word answers and daily guesses. An error releases the gate without replaying the write.
- [Device history](../apps/api/src/connections.ts) uses 25-row pages and one lookahead. The optional `before` UUID resolves to an owner-scoped PostgreSQL timestamp and ID, including when revoked between requests. Migration 007 adds the corresponding partial index.

## Instance sizing

Set `GLOSS_DB_POOL_SIZE` to a whole number from 1 to 50 per instance. The default is 10. Reserve connections for migrations, maintenance, monitoring and overlap during rollout before dividing the remaining database budget across replicas. The integration test uses 16 accounts, four connections and 192 database write/read pairs. Its p95 includes pool waits, transactions and row checks on synthetic records. It excludes authentication, network latency and client encryption. A separate HTTP test exercises a 10,000-word account.

## Verification

Run `npm run lint`, `npm run typecheck` and `npm test`. For browser changes follow the [browser and database test sequence](../README.md#browser-and-database-tests). Run the Studio and embedded builds sequentially. The extension and account test builds share output directories. Finish with `npm run build:local` for local development.
