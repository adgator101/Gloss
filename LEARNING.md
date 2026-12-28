# Practicing one word in Gloss

Today shows the learner’s own words and one primary action. **Start practice** opens a single exercise, starting with a due review or the newest unstudied capture. The list hides due words to protect recall. When practice is complete, Today shows when to return. The empty screen offers **Add word** and **Import**. Examples live under **More practice**.

## What guided the redesign

| Evidence | Decision for Gloss |
| --- | --- |
| [Duolingo’s home screen](https://blog.duolingo.com/new-duolingo-home-screen-design/?lang=en) puts review into a guided sequence to reduce the number of choices before starting. | Keep the current word and its example in place while the learner answers. Offer a direct choice of Flashcards or Sentence builder below the daily game. Keep the full mixed session and longer typing rounds in **More practice**. |
| [Duolingo’s streak experiment](https://blog.duolingo.com/improving-the-streak/) reported a 3.3% increase in day-14 retention after separating streaks from daily goals. Fewer learners reached their full daily goal. | Show streak, daily goal and level separately. One lookup or review keeps a streak alive. Show how many correct answers remain until the next level. |
| [Quizlet Progress](https://help.quizlet.com/hc/en-us/articles/360048803491-Using-Progress-for-targeted-studying) lets learners practice terms based on past performance. | Keep evidence for meaning, recall, use in context and later recall. Let a learner try the specific skill they missed. |
| [Karpicke and Roediger’s vocabulary study](https://pubmed.ncbi.nlm.nih.gov/18276894/) found that repeated retrieval improved later recall. | Hide the word during typed recall, give feedback after the attempt and show the next scheduled review. A successful retry earns XP. Independent recall on a later day has its own mark. |

## Daily recall

The aim is for a learner to return for a short challenge and remember their own words with less help over time.

| Reference | Decision for Gloss |
| --- | --- |
| [Chess.com’s Daily Puzzle](https://support.chess.com/en/articles/8708990-how-does-the-daily-puzzle-work) offers coaching and chances to recover after a mistake. | A learner can ask for a first letter, correct an individual tile and try a missed word once more in the round. No timer or lives limit. |
| [Quizlet Spell](https://help.quizlet.com/hc/en-us/articles/360030645752-Studying-with-Spell-mode) highlights spelling errors. | Compare a close miss with the correct spelling after submission. Keep input in one native field for keyboards, dictation and assistive technology. Longer words, phrases and accented text use the regular text field. |
| [Duolingo’s streak celebrations](https://blog.duolingo.com/streak-milestone-design-animation/) use character reactions to mark progress. | Pip, a bookmark in a dictionary, celebrates a correct guess. Completed stars, XP and text carry the same result without animation. Respect reduced-motion preferences. |

The board counts distinct successful typing and context attempts among current saved words from the last 100 sessions, grouped by the local day each session started. Up to three count each day. Resuming reads the encrypted history and selects remaining words by review date. Repeated guesses at one word cannot fill the board. Using a hint still counts toward a star. A star records participation and successful completion, including a retry. Check later first-try recall separately when evaluating learning.

## How to evaluate it

Use a fresh browser profile with the development extension and a sample sentence. Ask a learner to save a word and practice it without directions. Watch where they hesitate. After finishing, ask them to explain what they earned, what they can remember and when the word will return.

On the next study day, check whether they find the due review and recall the word before seeing the answer. Compare time to first answer, completed words, later first-try recall and voluntary return visits against the previous experience. Check goal completion separately so that an easier start does not conceal shorter practice.

These are proposed usability checks. The browser tests verify behavior with sample data. Gloss has no measured retention lift from this redesign, and it adds no analytics or tracking.
