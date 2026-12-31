# Studio and extension architecture

## Boundaries

| Area | Where to make a change | What to preserve |
| --- | --- | --- |
| Sign-in and recovery | [useAccountAccess](../apps/web/src/useAccountAccess.ts) owns transitions. [AccountGate](../apps/web/src/AccountGate.tsx) renders the current form. | Only the confirmation stage retains the pending setup. An account change invalidates the current view. |
| Account management | [Account](../apps/web/src/Account.tsx) owns profile edits and legacy import. [ExtensionPairing](../apps/web/src/ExtensionPairing.tsx) owns the code and countdown. | Keep sign-in, device approval and wordbook unlock separate. |
| Library refresh | [useLibraryRefresh](../apps/web/src/useLibraryRefresh.ts) subscribes to the browser and storage events. | Check owner and revision again when applying an asynchronous read. A newer save may have finished while the read was pending. |
| Navigation and practice | [useStudyNavigation](../apps/web/src/useStudyNavigation.ts) tracks the route and focus set. [practiceActions](../apps/web/src/practiceActions.ts) starts rounds. [StudioPanel](../apps/web/src/StudioPanel.tsx) renders one dialog by kind. | Resolve focus slots against the latest library by word and save time. Never keep an answer in a URL. |
| Page interaction | [pageSelection](../apps/extension/src/services/pageSelection.ts) reads the page. [usePageSelection](../apps/extension/src/services/usePageSelection.ts) handles pointer and viewport events. | Check trusted events and editable fields before acting. Keep event registration and cleanup together. |
| Captions and preferences | [SubtitleOverlay](../apps/extension/src/components/SubtitleOverlay.tsx) owns caption timing and interaction. [useTooltipPreferences](../apps/extension/src/services/useTooltipPreferences.ts) reads preferences and local bookmarks. | Release timers and video observers on unmount. Account builds request display settings from the background worker. |

## Remaining work in priority order

1. **Tooltip save and unlock.** Move pending saves and bookmark confirmation into one hook. First add a browser test that switches accounts while a save is waiting for unlock. Verify that a pending removal always requires another click and that an older reply cannot update a different word.
2. **Studio writes.** Consolidate busy state, error handling and the refresh after a successful write across practice and general edits. Test a failed save, retry, and simultaneous edit from another tab. Preserve the existing conflict message and never retry a write automatically.
3. **Device history.** Add cursor pagination to the device query and account view together. Test more than 100 sessions, identical timestamps, and revoking a session on a later page.

## Verification

Run `npm run lint`, `npm run typecheck` and `npm test`. For browser changes follow the [browser and database test sequence](../README.md#browser-and-database-tests). Run the Studio and embedded builds sequentially. The extension and account test builds share output directories. Finish with `npm run build:local` for local development.
