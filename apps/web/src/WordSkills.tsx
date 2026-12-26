import { ArrowRight, Check, RotateCcw, X } from 'lucide-react';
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
      <h2>Word progress</h2>
      <ol>
        {wordSkills.map((skill, i) => {
          const active = current === skill;
          const state = skills[skill];
          return (
            <li key={skill} data-result={state} aria-current={active ? 'step' : undefined}>
              <i aria-hidden="true">
                <SkillIcon result={active ? undefined : state} index={i} />
              </i>
              <div>
                <strong>{labels[skill][1]}</strong>
                <span aria-hidden="true">{labels[skill][0]}</span>
                <small>{active ? labels[skill][2] : description(skill, state)}</small>
              </div>
            </li>
          );
        })}
      </ol>
      <a className="link-btn" href="#wordbook">
        All words <ArrowRight />
      </a>
    </aside>
  );
}

export function SkillDots({ skills }: { skills: WordProgress }) {
  return (
    <span className="skill-dots">
      {wordSkills.map((skill) => {
        const result = skills[skill];
        const text =
          labels[skill][0] + ' · ' + (result ? description(skill, result) : 'Not practiced');
        return (
          <i key={skill} data-result={result} title={text}>
            <SkillIcon result={result} />
            <span className="sr-only">{text}</span>
          </i>
        );
      })}
    </span>
  );
}
