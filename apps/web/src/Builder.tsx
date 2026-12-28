import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { RotateCcw, Undo2 } from 'lucide-react';
import { tilesInOrder } from '@gloss/core';
import { calm } from './feel.ts';
import { play } from './sound.ts';

const plain = (token: string) => token.replace(/[^\p{L}\p{N}\p{M}]/gu, '').toLowerCase();

interface Drag {
  tile: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  // Where the tile would land. Undefined while it is outside the line.
  at?: number;
}

export function Builder({
  tiles,
  picked,
  setPicked,
  disabled,
  decoys = 0,
  answer,
}: {
  tiles: string[];
  picked: number[];
  setPicked: (picked: number[]) => void;
  disabled: boolean;
  decoys?: number;
  // Set once the sentence is checked, to mark every tile.
  answer?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const places = useRef(new Map<number, DOMRect>());
  const pressed = useRef<{ tile: number; x: number; y: number } | undefined>(undefined);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<Drag>();
  const size = tiles.length - decoys;
  const kept =
    answer === undefined
      ? undefined
      : tilesInOrder(
          picked.map((i) => tiles[i]),
          answer,
        );

  // Slide every tile from where it was to where it is now.
  useLayoutEffect(() => {
    if (drag) return;
    const next = new Map<number, DOMRect>();
    for (const el of root.current!.querySelectorAll<HTMLElement>('[data-tile]:not(.used)')) {
      const tile = Number(el.dataset.tile);
      const now = el.getBoundingClientRect();
      const before = places.current.get(tile);
      next.set(tile, now);
      if (!before || calm()) continue;
      const [x, y] = [before.x - now.x, before.y - now.y];
      if (Math.abs(x) + Math.abs(y) > 2)
        el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
          duration: 220,
          easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.1)',
        });
    }
    places.current = next;
  }, [picked, drag]);

  function change(next: number[]) {
    play('tap');
    setPicked(next);
  }
  const place = (tile: number, at = picked.length) => {
    const rest = picked.filter((n) => n !== tile);
    const index = picked.includes(tile) && picked.indexOf(tile) < at ? at - 1 : at;
    if (rest.length >= size) return;
    change([...rest.slice(0, index), tile, ...rest.slice(index)]);
  };

  function landing(x: number, y: number) {
    const box = line.current!.getBoundingClientRect();
    if (y < box.top - 30 || y > box.bottom + 24 || x < box.left - 40 || x > box.right + 40) return;
    const placed = [...line.current!.querySelectorAll<HTMLElement>('[data-tile]')];
    for (const [i, el] of placed.entries()) {
      const rect = el.getBoundingClientRect();
      if (Number(el.dataset.tile) === pressed.current?.tile) continue;
      if (y < rect.top || (y <= rect.bottom && x < rect.left + rect.width / 2)) return i;
    }
    return placed.length;
  }

  const handlers = (tile: number, used = false) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (disabled || used || e.button) return;
      dragged.current = false;
      pressed.current = { tile, x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const start = pressed.current;
      if (!start || start.tile !== tile) return;
      const [dx, dy] = [e.clientX - start.x, e.clientY - start.y];
      if (!dragged.current && Math.hypot(dx, dy) < 8) return;
      dragged.current = true;
      setDrag({ tile, x: start.x, y: start.y, dx, dy, at: landing(e.clientX, e.clientY) });
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const at = drag?.at;
      if (dragged.current) {
        places.current.set(tile, e.currentTarget.getBoundingClientRect());
        if (at !== undefined) place(tile, at);
        else if (picked.includes(tile)) change(picked.filter((n) => n !== tile));
      }
      pressed.current = undefined;
      setDrag(undefined);
    },
    onPointerCancel: () => {
      pressed.current = undefined;
      setDrag(undefined);
    },
  });
  const moving = (tile: number) =>
    drag?.tile === tile
      ? { className: 'dragging', style: { transform: `translate(${drag.dx}px, ${drag.dy}px)` } }
      : {};

  function type(event: KeyboardEvent) {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Backspace' && picked.length) {
      event.preventDefault();
      change(picked.slice(0, -1));
      return;
    }
    if (!/^\p{L}$/u.test(event.key)) return;
    const key = event.key.toLowerCase();
    const tile = tiles.findIndex((t, i) => !picked.includes(i) && plain(t).startsWith(key));
    if (tile >= 0) {
      event.preventDefault();
      place(tile);
    }
  }

  return (
    <div className="builder" ref={root} tabIndex={-1} onKeyDown={type}>
      <div
        className={'sentence-line' + (drag?.at !== undefined ? ' target' : '')}
        ref={line}
        role="group"
        aria-label="Your sentence"
      >
        {!picked.length && !drag && (
          <p>{disabled ? 'No sentence yet' : 'Tap or drag tiles here, or type a first letter'}</p>
        )}
        {picked.map((i, position) => {
          const { className = '', ...style } = moving(i);
          return (
            <button
              type="button"
              key={i}
              data-tile={i}
              data-caret={drag?.at === position || undefined}
              data-judge={kept && (kept[position] ? 'right' : 'wrong')}
              className={'tile ' + className}
              disabled={disabled}
              title={disabled ? undefined : 'Take this tile back. Arrow keys move it.'}
              {...style}
              {...handlers(i)}
              onClick={() => {
                if (!dragged.current) change(picked.filter((n) => n !== i));
              }}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                const to = position + step;
                if (!step || to < 0 || to >= picked.length) return;
                e.preventDefault();
                const next = [...picked];
                [next[position], next[to]] = [next[to], next[position]];
                change(next);
              }}
            >
              {tiles[i]}
            </button>
          );
        })}
      </div>
      <div className="tile-controls">
        <span aria-live="polite">
          {picked.length} / {size} placed
          {decoys > 0 &&
            ', ' + decoys + (decoys === 1 ? ' tile doesn’t' : ' tiles don’t') + ' belong'}
        </span>
        <button
          type="button"
          disabled={disabled || !picked.length}
          onClick={() => change(picked.slice(0, -1))}
        >
          <Undo2 />
          Undo
        </button>
        <button type="button" onClick={() => change([])} disabled={disabled || !picked.length}>
          <RotateCcw />
          Start over
        </button>
      </div>
      <div className="tile-bank" role="group" aria-label="Word bank">
        {tiles.map((word, i) => {
          const used = picked.includes(i);
          const { className = '', ...style } = used ? {} : moving(i);
          return (
            <button
              type="button"
              key={i}
              data-tile={i}
              disabled={disabled}
              // Stay focusable, so the keyboard keeps its place in the bank.
              aria-disabled={used || undefined}
              className={'tile ' + (used ? 'used' : className)}
              {...style}
              {...handlers(i, used)}
              onClick={() => {
                if (!dragged.current && !used) place(i);
              }}
            >
              {word}
            </button>
          );
        })}
      </div>
    </div>
  );
}
