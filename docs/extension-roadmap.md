# Extension gaps and future features

The goal of this backlog is to make it easy to save the exact usage a learner encountered, find it again, and review it while browsing. It covers the in-page card, subtitle controls, and browser popup.

## Status, 28 December 2026

| Item | Status in the development build |
| --- | --- |
| 1. Exact occurrence and meaning | Built. The second _bat_ keeps its own sentence and the chosen meaning. |
| 2. Interrupted save | Built. **Link to save** and **Unlock to save** resume on return. Retrying a lost save reply keeps the existing word. |
| 3. Reopen the source | Built in the app: articles open at the sentence and YouTube at the time. The popup has no **Open original** link, because word details moved to the app. |
| 4. Subtitle phrases and replay | Built. Hold Alt or Option to interact with captions, or use the lookup shortcut to open a line. Replay works on YouTube and standard caption tracks. |
| 5. Review while browsing | Built for words you look up. Optional highlights for due words are not started. |

Still to check by hand: captions and replay on live YouTube, including automatic captions and fullscreen, and the right-click menu. YouTube sends no caption text to automated browsers, so the tests use a page with the same caption markup. None of this is in the released beta.

The **Gap** notes below describe the extension before this work and are kept for the reasoning.

## Account and capture today

The hosted app and the configured Chrome or Firefox extension use the same account and encrypted wordbook. In the hosted app, the learner unlocks their wordbook and chooses **Account → Link extension**, then pastes the single-use code and unlocks in the extension’s popup. A local Chrome build links itself and asks only for the passphrase. The extension’s authorization is session-scoped. After a browser restart it currently asks the learner to link and unlock again. That reconnects the browser to their existing wordbook. The released beta predates this account flow. [Account setup and beta status](../README.md#use-captured-words-in-studio) · [Account client](../packages/account/src/account.ts)

The existing word record already supports a context sentence, source title, and source URL. Page and subtitle bookmarks can populate these fields when **Save context sentence** is enabled. The gaps are identifying the exact occurrence, keeping the intended definition, making capture consistent across entry points, and saving enough source information to return to that occurrence. [Word record](../packages/core/src/schema.ts) · [Extension capture](../apps/extension/src/FloatingToolTip.tsx)

## 1. Save the exact occurrence and meaning

**Gap.** Page capture finds the first matching text in the surrounding block. In a fixture with “She watched the bat take flight. He swung the bat and hit the ball,” selecting the second _bat_ returned the first sentence. Supplying the correct sentence to the bookmark converter still saved the first dictionary definition, “A flying mammal.” The right-click **Save** path in the current checkout sends the title and URL without the sentence. VocTap uses the surrounding sentence to explain the intended meaning. [Sentence extraction](../apps/extension/src/services/subtitleService.ts) · [Bookmark conversion](../packages/core/src/dictionary.ts) · [Right-click handler](../apps/extension/src/services/background.ts) · [VocTap walkthrough](https://www.voctap.com/how-voctap-works)

**Proposal.** Use the selected DOM range to locate the occurrence, including selections across inline markup. Let the learner inspect the captured sentence and choose **Save this meaning** beside the definition that fits. Keep the normal dictionary lookup quick and make the other meanings easy to reach. Share the capture path between tooltip bookmarks, right-click Save, and subtitles so each entry point preserves the available context and gives clear feedback. Consider automatic sense suggestions after explicit meaning selection works reliably.

**Verify.** Save the second _bat_ using the baseball definition. Check that the wordbook and review use that definition and sentence. Repeat with inline markup, right-click Save, and context capture disabled.

## 2. Recover an interrupted save

**Gap.** Lookup can succeed while the extension is signed out or locked. Today the learner can reach the bookmark button before discovering that linking or unlocking is required. [Tooltip save handler](../apps/extension/src/FloatingToolTip.tsx) · [Account authorization](../packages/account/src/account.ts)

**Proposal.** Show **Link to save** or **Unlock to save** on the card when it needs authorization. Keep the attempted capture in memory in the original tab while the learner completes that action. Resume the save against the linked account, confirm it after the API accepts it, and make repeats safe. If the connection drops or the library version changes, keep the capture available for a retry while the tab is open.

**Verify.** Attempt the first save after a browser restart. Reconnect to the existing wordbook and confirm that the original word, meaning, and context appear once. Check the status when linking is canceled or saving fails.

## 3. Reopen the source sentence or video moment

**Gap.** Saved word metadata can carry a page URL and title. The capture path strips query strings and fragments, so a standard YouTube watch URL loses its video ID. The extension also has no saved caption timestamp. VocTap links back to captured YouTube moments, and Word Quest can reopen an article with the sentence highlighted. [Gloss source handling](../apps/extension/src/services/wordService.ts) · [VocTap listing](https://chromewebstore.google.com/detail/voctap-learn-english-with/aejiapnekihpehnfgnjimpalnknplmbl) · [Word Quest listing](https://chromewebstore.google.com/detail/word-quest/hdbidjkegpnphlffblkialimmnahhmib)

**Proposal.** Treat capture context as optional data attached to the saved word in the shared encrypted library. For an article, preserve the selected wording, sentence, source title, sanitized URL, and enough information to locate the occurrence when the page still matches. For a caption, preserve the selected wording, caption text, video title, supported video identifier, and playback time. Prefer the cue start when the player exposes it. Validate the YouTube video ID and build the time link from that ID and a numeric timestamp. Keep the current policy for arbitrary URL parameters. Respect the capture setting for the new source fields and keep earlier word records usable with their existing context.

Add **Open original** in the extension Wordbook. Highlight the original occurrence when it can be located confidently and open the article normally when it has changed. For YouTube, show a direct action such as **Open at 4:32**. The stored sentence or caption is still useful when the source becomes unavailable.

**Verify.** Reopen a video at the captured moment and an article at the correct repeated occurrence. Check that arbitrary URL parameters are excluded, older bookmarks still open where possible, and the linked app can read the same saved context.

## 4. Select and replay subtitle phrases

**Built.** Hold Alt or Option to show native caption controls or click a drawn caption word. Releasing the key or switching windows hides the selector. The card shows the caption line as words. Choosing a second word selects the phrase between them, up to six words. Changed forms such as “broke the ice” lead to “break the ice”. YouTube exposes no text track, so Gloss notes when each line appears during playback. A line met halfway after a seek cannot be replayed until it has been heard from its start. The lookup shortcut opens the current caption when nothing is selected. [Caption timing](../apps/extension/src/services/captionService.ts) · [Phrase controls](../apps/extension/src/components/CaptionStrip.tsx)

**Gap.** The current subtitle controls look up one token per click. VocTap supports selecting a whole expression, and Migaku has line-by-line playback controls. [Gloss subtitle handling](../apps/extension/src/FloatingToolTip.tsx) · [VocTap caption support](https://www.voctap.com/supported-platforms) · [Migaku video features](https://migaku.com/faq/features)

**Proposal.** Start on YouTube with a selectable copy of the current caption in the tooltip. Let learners look up and save an idiom or phrasal verb as a unit, with the full caption as context. Add **Replay line** where the cue start can be determined. Keep the existing single-word click and pause controls accessible by keyboard.

**Verify.** Look up and save “break the ice” and “put up with” from captions. Replay the right line and confirm single-word lookup and pause/resume still work.

## 5. Review a saved word while browsing

**Built.** Looking up a saved word that is due asks for its meaning first. The answer joins the same schedule, history and XP as a flashcard, and a retry after a lost connection counts once. Words saved today are left alone. A popup setting turns it off. [Recall card](../apps/extension/src/components/RecallCard.tsx)

**Next.** Highlights for due words need their own decision. They would give a page’s content script more of the wordbook than the one word a learner looked up, so they should be off by default and enabled per site.

**Gap.** The popup has flashcards and contextual quizzes. Rememberry can also turn a saved word encountered on a webpage into a short review without interrupting the visit. [Rememberry in-page review](https://www.rememberry.in/features/in-page-highlights)

**Proposal.** Add **Review this word** when a lookup matches a saved word. Offer a short recall exercise in the tooltip or popup and apply the existing review schedule. Keep the answer hidden until the learner attempts or reveals it. Once that flow works, try optional highlights for due words on sites the learner chooses.

**Verify.** Start and finish one review from the extension, confirm that the shared review history records it once, and return to the same place on the page.

## Release order

Items 1–5 are built. Before release, start with exact capture, save recovery, and opening the source. Check the full flow on Chrome and Firefox, from selecting the second _bat_ in an article to reopening it with the baseball meaning intact. Repeat with a YouTube caption and a save after a browser restart. Then check phrase replay and in-page review. The gaps above come from source inspection, the focused capture fixture, and competitor documentation. Run live player and fullscreen checks before counting subtitle behavior as verified.
