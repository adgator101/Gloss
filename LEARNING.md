# Practicing one word in Gloss

The first job on Today is to answer a question about a word the learner saved. A due review comes first, then a new capture. The public website offers a short preview with *lucid*. Saving the example there affects only that demo.

## What guided the redesign

| Evidence | Decision for Gloss |
| --- | --- |
| [Duolingo’s home screen](https://blog.duolingo.com/new-duolingo-home-screen-design/?lang=en) puts review into a guided sequence to reduce the number of choices before starting. | Keep the current word and its example in place while the learner answers. Put separate practice modes under **More practice**. |
| [Duolingo’s streak experiment](https://blog.duolingo.com/improving-the-streak/) reported a 3.3% increase in day-14 retention after separating streaks from daily goals. Fewer learners reached their full daily goal. | Show streak, daily goal and level separately. One lookup or review keeps a streak alive. Show how many correct answers remain until the next level. |
| [Quizlet Progress](https://help.quizlet.com/hc/en-us/articles/360048803491-Using-Progress-for-targeted-studying) lets learners practice terms based on past performance. | Keep evidence for meaning, recall, use in context and later recall. Let a learner try the specific skill they missed. |
| [Karpicke and Roediger’s vocabulary study](https://pubmed.ncbi.nlm.nih.gov/18276894/) found that repeated retrieval improved later recall. | Hide the word during typed recall, give feedback after the attempt and show the next scheduled review. A successful retry earns XP. Independent recall on a later day has its own mark. |

## How to evaluate it

Use a fresh browser profile with the development extension and a sample sentence. Ask a learner to save a word and practice it without directions. Watch where they hesitate. After finishing, ask them to explain what they earned, what they can remember and when the word will return.

On the next study day, check whether they find the due review and recall the word before seeing the answer. Compare time to first answer, completed words, later first-try recall and voluntary return visits against the previous experience. Check goal completion separately so that an easier start does not conceal shorter practice.

These are proposed usability checks. The browser tests verify behavior with sample data. Gloss has no measured retention lift from this redesign, and it adds no analytics or tracking.
