import { ArrowRight } from 'lucide-react';
import { spellingChange } from './spelling.ts';

export function SpellingFeedback({ typed, expected }: { typed: string; expected: string }) {
  const change = spellingChange(typed, expected);
  if (!change)
    return (
      <p className="typed-attempt">
        You typed “{typed}”. The word is “{expected}”.
      </p>
    );
  const { typed: from, expected: to } = change;
  return (
    <div className="spelling-feedback">
      <span className="sr-only">
        You typed “{typed}”. The correct spelling is “{expected}”.
      </span>
      <div aria-hidden="true">
        <span>
          {from.before}
          {from.change && <del>{from.change}</del>}
          {from.after}
        </span>
        <ArrowRight />
        <span>
          {to.before}
          {to.change && <ins>{to.change}</ins>}
          {to.after}
        </span>
      </div>
    </div>
  );
}
