import type { ReactNode } from 'react';
import { wordStage, type SavedWord } from '@gloss/core';
import { bookSize, clothFor } from './books.ts';
import './shelf.css';

export function Book({
  item,
  reviews,
  onOpen,
  disabled,
  label,
  hidden = false,
  size,
}: {
  item: SavedWord;
  reviews?: number;
  onOpen?: () => void;
  disabled?: boolean;
  label?: string;
  // Turned to the wall. The word must not reach the page in any form.
  hidden?: boolean;
  size?: { height: number; width: number };
}) {
  const { height, width } = size ?? bookSize(item, reviews);
  const stage = wordStage(item);
  const length = Array.from(item.word).length;
  // Long entries get smaller lettering before they are cut off.
  const type = Math.max(
    11,
    Math.min(21, Math.floor((height - (stage === 'new' ? 70 : 48)) / (length * 0.68))),
  );
  const face = hidden ? (
    <span className="pages" aria-hidden="true" />
  ) : (
    <>
      <span className="spine-word">{item.word}</span>
      {stage === 'new' && <span className="obi" aria-hidden="true" />}
      {stage === 'mastered' && <span className="gilt" aria-hidden="true" />}
    </>
  );
  const props = {
    className: 'book' + (hidden ? ' turned' : ''),
    'data-cloth': hidden ? undefined : clothFor(item),
    'data-stage': hidden ? undefined : stage,
    style: { height, width, '--type': type + 'px' } as React.CSSProperties,
  };
  if (!onOpen) return <span {...props}>{face}</span>;
  return (
    <button
      {...props}
      type="button"
      disabled={disabled}
      onClick={onOpen}
      aria-label={label ?? item.word}
      title={hidden ? 'Recall this word to turn it around' : item.word + ' · ' + item.partOfSpeech}
    >
      {face}
    </button>
  );
}

export function Shelf({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="shelf">
      <div className="shelf-books" role="group" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
