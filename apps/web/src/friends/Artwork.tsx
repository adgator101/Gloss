import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Poster } from '@gloss/core/social';
import { paint } from './poster.ts';

export function Artwork({
  card,
  mini = false,
  canvasRef,
}: {
  card: Poster;
  mini?: boolean;
  canvasRef?: RefObject<HTMLCanvasElement | null>;
}) {
  const own = useRef<HTMLCanvasElement>(null);
  const ref = canvasRef ?? own;
  useLayoutEffect(() => {
    const canvas = ref.current!;
    let active = true;
    paint(canvas, card);
    if (!document.fonts.check('900 32px Figtree'))
      void document.fonts
        .load('900 32px Figtree')
        .then(() => {
          if (active) paint(canvas, card);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [card, ref]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-hidden={mini || undefined}
      width={mini ? 304 : 1080}
      height={mini ? 380 : 1350}
    />
  );
}
