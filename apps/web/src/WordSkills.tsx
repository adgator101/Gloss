import { Check, Clock3, RotateCcw, X } from 'lucide-react';
import { wordSkills, type WordProgress, type WordSkill, type SkillResult } from '@gloss/core';

const labels = {
  meaning: ['Meaning', 'Know the meaning', 'Match a definition', 'Matched on the first try'],
  recall: ['Recall', 'Recall the word', 'Type the missing word', 'Typed on the first try'],
  usage: ['In context', 'Use it in context', 'Practice a sentence', 'Completed on the first try'],
  later: ['Later', 'Remember it later', 'Recall on another day', 'Recalled on a later day'],
};

function description(skill: WordSkill, state?: SkillResult) {
  if (state === 'miss') return 'Needs another try';
  if (state === 'retry') return 'Correct on a retry';
  return labels[skill][state === 'first' ? 3 : 2];
}

function SkillIcon({ result, index }: { result?: SkillResult; index?: number }) {
  if (result === 'first') return <Check aria-hidden="true" />;
  if (result === 'retry') return <RotateCcw aria-hidden="true" />;
  if (result === 'miss') return <X aria-hidden="true" />;
  return index === undefined ? null : index + 1;
}

export function WordSteps({ skills, current }: { skills: WordProgress; current?: WordSkill }) {
  return (
    <aside className="word-steps" aria-label="Word progress">
      <ol>
        {wordSkills.map((skill, i) => {
          const active = current === skill;
          const state = skills[skill];
          return (
            <li
              title={active ? labels[skill][2] : description(skill, state)}
              key={skill}
              data-result={state}
              aria-current={active ? 'step' : undefined}
            >
              <i aria-hidden="true">
                {skill === 'later' && !state && !active ? (
                  <Clock3 />
                ) : (
                  <SkillIcon result={active ? undefined : state} index={i} />
                )}
              </i>
              <div>
                <strong className="sr-only">{labels[skill][1]}</strong>
                <span aria-hidden="true">{labels[skill][0]}</span>
                <small className="sr-only">
                  {active ? labels[skill][2] : description(skill, state)}
                </small>
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

export function SkillResults({ skills }: { skills?: WordProgress }) {
  if (!skills || !wordSkills.some((skill) => skills[skill])) return null;
  return (
    <span className="skill-results">
      {wordSkills.map((skill) => {
        const result = skills[skill];
        if (!result) return null;
        const text = description(skill, result);
        return (
          <span key={skill} data-result={result} title={text}>
            <SkillIcon result={result} />
            {labels[skill][0]}
            <span className="sr-only"> · {text}</span>
          </span>
        );
      })}
    </span>
  );
}
