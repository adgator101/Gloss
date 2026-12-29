import type { Poster } from '@gloss/core/social';
import { dateRange, describeCard, recapHeadline } from './recap.ts';
import { metals } from '../trophies.ts';

const palettes = {
  today: ['#ffcb47', '#1b1d3f', '#fff2bd', '#ef7348', '#b83228'],
  week: ['#1d40be', '#fff8dd', '#5879fb', '#ffad3b', '#e74a31'],
  month: ['#211840', '#fff0de', '#6143ad', '#dc6cad', '#8635a0'],
  trophies: ['#004c42', '#fff5cf', '#087c62', '#fba944', '#14a884'],
};

// Draw in a 432 × 540 coordinate system and export the same frame at 1080 × 1350.
export function paint(canvas: HTMLCanvasElement, card: Poster) {
  const c = canvas.getContext('2d')!;
  const [paper, ink, halo, accent, shade] = palettes[card.period];
  const dark = '#1b1d3f',
    gold = '#ffcb47';
  const factor = canvas.width / 432;
  c.setTransform(factor, 0, 0, factor, 0, 0);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  function fill(color: string) {
    c.fillStyle = color;
    c.fill();
  }
  function path(d: string, color: string, stroke?: string, width = 2) {
    const p = new Path2D(d);
    c.fillStyle = color;
    c.fill(p);
    if (stroke) {
      c.lineWidth = width;
      c.strokeStyle = stroke;
      c.stroke(p);
    }
  }
  function circle(x: number, y: number, r: number, color: string) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    fill(color);
  }
  function text(
    label: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    weight = 750,
    align: CanvasTextAlign = 'center',
    max = 380,
  ) {
    c.textAlign = align;
    c.fillStyle = color;
    c.font = weight + ' ' + size + 'px Figtree, sans-serif';
    c.fillText(label, x, y, max);
  }
  function spark(x: number, y: number, r: number, color: string) {
    c.save();
    c.translate(x, y);
    c.scale(r / 10, r / 10);
    path('M0 -13 Q1 -1 10 0 Q1 1 0 13 Q-1 1 -10 0 Q-1 -1 0 -13', color);
    c.restore();
  }
  c.fillStyle = paper;
  c.fillRect(0, 0, 432, 540);
  circle(216, 363, 167, halo);
  circle(216, 363, 143, paper);
  circle(216, 363, 136, halo);
  for (let i = 0; i < 34; i++) {
    const x = (i * 139 + 13) % 432,
      y = ((i * 113 + 83) % 325) + 26;
    if (y < 72 || (x > 77 && x < 355 && y < 245)) continue;
    if (i % 4 === 0) spark(x, y, 6, ink);
    else circle(x, y, 1.6, ink);
  }
  text('gloss', 24, 42, 26, ink, 850, 'left');
  text(dateRange(card), 407, 39, 14, ink, 680, 'right');
  path('M24 59H408', 'transparent', ink, 1);
  text(
    {
      today: 'DAILY RECAP',
      week: 'WEEKLY RECAP',
      month: 'MONTHLY RECAP',
      trophies: 'MY COLLECTION',
    }[card.period],
    216,
    91,
    15,
  );
  const trophy = card.period === 'trophies';
  const headline = recapHeadline(card);
  text(headline.value, 216, 196, 120, ink, 900, 'center', 275);
  text(headline.label, 216, 232, 32, card.period === 'today' ? dark : ink, 800);
  path('M-8 391Q62 291 204 377T442 316V540H-8Z', accent);
  path('M-8 348Q55 331 163 394T445 370V540H-8Z', shade);
  spark(80, 306, 15, ink);
  spark(369, 286, 12, ink);
  spark(103, 269, 7, ink);
  if (trophy) {
    for (let i = 0; i < 3; i++) {
      const x = 95 + i * 121,
        y = i === 1 ? 311 : 333;
      const tier = card.tiers[i];
      const metal = ['#d2e5d9', '#f49b62', '#d5e8ff', '#ffcd38', '#77f3d5'][tier];
      c.save();
      c.translate(x, y);
      path('M-30 20L-47 84L-18 72L-4 92L4 26M0 25L17 92L30 71L48 84L29 17', '#f64d35', dark);
      circle(0, 0, 48, dark);
      circle(0, 0, 45, metal);
      circle(0, 0, 37, dark);
      circle(0, 0, 35, metal);
      path(
        'M0 -26 L7 -9 L26 -7 L12 6 L16 25 L0 15 L-16 25 L-12 6 L-26 -7 L-7 -9Z',
        tier ? dark : '#92ada2',
      );
      c.restore();
    }
  } else {
    if (card.period === 'month') {
      circle(328, 303, 35, '#fff4be');
      circle(313, 288, 33, halo);
    } else {
      c.save();
      c.translate(329, 320);
      for (let i = 0; i < 12; i++) {
        c.rotate(Math.PI / 6);
        c.fillStyle = gold;
        c.fillRect(-2, 38, 4, 12);
      }
      circle(0, 0, 31, gold);
      c.restore();
    }
    // Pip, the Gloss bookmark, riding an open book.
    c.save();
    c.translate(214, 341);
    c.rotate(-0.12);
    path('M-57 56V-57Q-57 -78 -37 -78H37Q57 -78 57 -57V56L0 31Z', '#ff7653', dark, 4);
    path('M-35 -29q9 -16 18 0M17 -29q9 -16 18 0', 'transparent', dark, 5);
    circle(-37, -15, 5, '#de4222');
    circle(37, -15, 5, '#de4222');
    path('M-12 -16Q0 13 12 -16Z', dark, dark);
    path('M-120 -1Q-48 -3 0 25Q48 -3 120 -1L107 73Q48 68 0 90Q-48 68 -107 73Z', '#2856eb', dark, 4);
    path(
      'M-108 -15Q-55 -15 0 18Q55 -15 108 -15L108 0Q49 -1 0 27Q-49 -1 -108 0Z',
      '#fffce3',
      dark,
      3,
    );
    path('M0 25V87M-10 28V76M10 28V76', 'transparent', dark, 3);
    path('M-94 49Q-57 49 -30 63M30 63Q57 49 94 49', 'transparent', gold, 4);
    circle(-92, 16, 12, dark);
    circle(-92, 16, 9, '#ff7653');
    circle(92, 16, 12, dark);
    circle(92, 16, 9, '#ff7653');
    c.restore();
  }
  c.fillStyle = dark;
  c.fillRect(0, 451, 432, 89);
  if (trophy) {
    card.tiers.forEach((tier, i) => {
      text(['On fire', 'Page turner', 'Sharp eye'][i], 77 + i * 139, 486, 16, 'white');
      text(metals[tier - 1] ?? 'Locked', 77 + i * 139, 512, 16, gold);
    });
  } else {
    const reviewsFirst = headline.kind === 'reviews';
    if (reviewsFirst) {
      spark(92, 497, 10, gold);
      spark(340, 497, 10, gold);
    } else {
      text(card.reviews.toLocaleString('en-US'), 108, 496, 30, 'white', 750, 'center', 172);
      text(card.reviews === 1 ? 'REVIEW' : 'REVIEWS', 108, 520, 13, gold);
      spark(216, 497, 10, gold);
    }
    const x = reviewsFirst ? 216 : 324;
    text(card.xp.toLocaleString('en-US'), x, 496, 30, 'white', 750, 'center', 172);
    text(card.xp ? 'XP EARNED' : 'XP RECORDED', x, 520, 13, gold);
  }
  canvas.setAttribute('aria-label', dateRange(card) + ' · ' + describeCard(card));
}

export function fileName(card: Poster) {
  return 'gloss-' + card.period + ('through' in card ? '-' + card.through : '') + '.png';
}

export function toFile(canvas: HTMLCanvasElement, filename: string, signal: AbortSignal) {
  return new Promise<File>((resolve, reject) => {
    let finished = false;
    function finish(blob: Blob | null) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (signal.aborted) return reject(signal.reason);
      try {
        // Some engines defer toBlob until idle. Only use a synchronous read if
        // that encoder stalls on this fixed-size canvas.
        const data =
          blob ??
          Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (c) =>
            c.charCodeAt(0),
          );
        resolve(new File([data], filename, { type: 'image/png' }));
      } catch (error) {
        reject(error);
      }
    }
    const cancel = () => finish(null);
    const timer = setTimeout(() => finish(null), 650);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) return cancel();
    try {
      canvas.toBlob(finish, 'image/png');
    } catch {
      finish(null);
    }
  });
}
