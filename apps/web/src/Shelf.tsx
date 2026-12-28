import type { CSSProperties, ReactNode } from 'react';
import { Star } from 'lucide-react';
import { wordStage, type SavedWord } from '@gloss/core';
import { bookSize, clothFor, flatSize } from './books.ts';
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
    style: { height, width, '--type': type + 'px' } as CSSProperties,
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

// A book lying flat, so the word reads like any other line of text.
export function FlatBook({
  item,
  reviews,
  note,
  due = false,
  onOpen,
  disabled,
  part,
}: {
  item: SavedWord;
  reviews?: number;
  note?: string;
  due?: boolean;
  onOpen?: () => void;
  disabled?: boolean;
  // Overrides the length while a book grows after a round.
  part?: number;
}) {
  const size = flatSize(item, reviews);
  const props = {
    className: 'flat-book',
    'data-cloth': clothFor(item),
    'data-stage': wordStage(item),
    'data-due': due || undefined,
    style: { '--part': part ?? size.part, '--thick': size.thick + 'px' } as CSSProperties,
  };
  const face = (
    <>
      <span className="flat-word">{item.word}</span>
      {note && <span className="flat-note">{note}</span>}
      {wordStage(item) === 'mastered' && !due && <Star className="flat-star" aria-hidden="true" />}
    </>
  );
  return onOpen ? (
    <button {...props} type="button" disabled={disabled} onClick={onOpen} title={item.definition}>
      {face}
    </button>
  ) : (
    <span {...props}>{face}</span>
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
