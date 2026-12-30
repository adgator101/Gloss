# Practicing one word in Gloss

Today answers four questions: what to do now, where you stand, one word to recall, and what to play. **Start practice** opens a single exercise, starting with a due review or the newest unstudied capture. Due words appear only as books with their pages turned outward. When practice is complete, Today shows when to return. Earlier versions put more on this page and felt overstimulating in review. Add something here only by taking something away.

## What guided the redesign

| Evidence | Decision for Gloss |
| --- | --- |
| [Duolingo’s home screen](https://blog.duolingo.com/new-duolingo-home-screen-design/?lang=en) puts review into a guided sequence to reduce the number of choices before starting. | Keep the current word and its example in place while the learner answers. List the four games beside the daily clue in plain rows. Keep the full mixed session in **More practice**. |
| [Duolingo’s streak experiment](https://blog.duolingo.com/improving-the-streak/) reported a 3.3% increase in day-14 retention after separating streaks from daily goals. Fewer learners reached their full daily goal. | Show streak, daily goal and level separately. One lookup or review keeps a streak alive. Show how many correct answers remain until the next level. |
| [Quizlet Progress](https://help.quizlet.com/hc/en-us/articles/360048803491-Using-Progress-for-targeted-studying) lets learners practice terms based on past performance. | Keep evidence for meaning, recall, use in context and later recall. Let a learner try the specific skill they missed. |
| [Karpicke and Roediger’s vocabulary study](https://pubmed.ncbi.nlm.nih.gov/18276894/) found that repeated retrieval improved later recall. | Hide the word during typed recall, give feedback after the attempt and show the next scheduled review. A successful retry earns XP. Independent recall on a later day has its own mark. |

## Books, XP and personal data

| Reference | Decision for Gloss |
| --- | --- |
| [Anki’s statistics](https://docs.ankiweb.net/stats.html) include a future due forecast, a calendar and true retention. | Show reviews due in the next two weeks, a year of study days and which words are fading. Lead with a sentence, then the chart. |
| [Spotify Wrapped](https://theconversation.com/the-marketing-genius-of-spotify-wrapped-270135) turns a person’s own history into something they want to look at and share. | Turn the week into one sentence, personal bests and a picture made on the device. Compare learners only with their own past. |
| The [spacing and retrieval evidence](https://pubmed.ncbi.nlm.nih.gov/18276894/) favours recalling after a delay. | Pay more XP for recall than recognition and more after a longer gap. Pay little for repeating an exercise before it is due. |

A word is a book. Its length shows the current review interval and its thickness shows how often it was practiced, so progress is visible without reading a chart. Words are always set horizontally by default. The standing shelf is optional.

XP must never reward a dishonest answer. Every flashcard rating earns the same, and a slower week is described without a penalty. A rank gives Pip something to wear and unlocks no features.

The memory estimate assumes nine in ten words are remembered when a review interval ends. It has not been calibrated against Gloss learners. Treat it as a guide to what to review, not as a score.

## Daily recall

The aim is for a learner to return for a short challenge and remember their own words with less help over time.

| Reference | Decision for Gloss |
| --- | --- |
| [Chess.com’s Daily Puzzle](https://support.chess.com/en/articles/8708990-how-does-the-daily-puzzle-work) offers coaching and chances to recover after a mistake. | A learner can ask for a first letter, correct an individual tile and try a missed word once more in the round. No timer or lives limit. |
| [Quizlet Spell](https://help.quizlet.com/hc/en-us/articles/360030645752-Studying-with-Spell-mode) highlights spelling errors. | Compare a close miss with the correct spelling after submission. Keep input in one native field for keyboards, dictation and assistive technology. Longer words, phrases and accented text use the regular text field. |
| [Duolingo’s streak celebrations](https://blog.duolingo.com/streak-milestone-design-animation/) use character reactions to mark progress. | Pip, a bookmark in a dictionary, celebrates a correct guess. Completed stars, XP and text carry the same result without animation. Respect reduced-motion preferences. |

The board counts distinct successful typing and context attempts among current saved words from the last 250 sessions, grouped by the local day each session started. Up to three count each day. Resuming reads the encrypted history and selects remaining words by review date. Repeated guesses at one word cannot fill the board. Using a hint still counts toward a star. A star records participation and successful completion, including a retry. Check later first-try recall separately when evaluating learning.

## While reading and watching

| Reference | Decision for Gloss |
| --- | --- |
| [Language Reactor](https://languagereactor.com/help/basic) repeats the current subtitle with one key, and [asbplayer](https://github.com/killergerbah/asbplayer) seeks to its start. | **Replay line** plays the caption from its start and stops at its end, so a learner can hear the word in use before deciding on a meaning. |
| [VocTap](https://www.voctap.com/supported-platforms) lets a learner pick a whole expression from a caption. | Two taps select everything between two words, so “break the ice” is saved as one item with its line. |
| [Rememberry](https://www.rememberry.in/features/in-page-highlights) reviews saved words on the page where they turn up. | Ask only when a word is due and the learner has already looked it up. Never interrupt reading, never mark words on the page, and always offer the definition. |

Looking a word up again is a sign that it was needed, which makes it a natural moment to recall. The prompt is self-rated because the word is already visible, so typing it would test nothing. It pays the same as a flashcard, whichever answer is chosen. We found no study that measures recall prompts during browsing, so treat the benefit as untested.

## How to evaluate it

Use a fresh browser profile with the development extension and a sample sentence. Ask a learner to save a word and practice it without directions. Watch where they hesitate. After finishing, ask them to explain what they earned, what they can remember and when the word will return.

On the next study day, check whether they find the due review and recall the word before seeing the answer. Compare time to first answer, completed words, later first-try recall and voluntary return visits against the previous experience. Check goal completion separately so that an easier start does not conceal shorter practice.

These are proposed usability checks. The browser tests verify behavior with sample data. Gloss has no measured retention lift from this redesign, and it adds no analytics or tracking.
