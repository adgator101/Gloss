import { useId } from 'react';
import { Pip } from './Recall.tsx';
import { Check, Flame, ChevronRight } from 'lucide-react';
import type { learningProgress } from '@gloss/core';

function Pine({ x, y, scale, fill }: { x: number; y: number; scale: number; fill: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} fill={fill}>
      <path d="M-3 1v-26h6V1zM0-102l-17 33 9-2-17 29 12-3-19 31q32 9 64 0L14-45l12 3L9-71l9 3Z" />
      <path d="M0-99v83l-28 1 18-31-11 2 16-28-10 2Z" fill="#ffe89c" opacity=".13" />
    </g>
  );
}

// The trail is a single scalable scene, with Pip kept separate for reactions.
export function Trail({ celebrate = false }: { celebrate?: boolean }) {
  const id = useId();
  return (
    <div className="trail" aria-hidden="true">
      <svg
        viewBox="0 0 680 320"
        preserveAspectRatio="xMaxYMax slice"
        className="valley"
        fill="none"
      >
        <defs>
          <linearGradient id={id + 'sky'} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#95d9d3" />
            <stop offset=".55" stopColor="#ffe8ac" />
          </linearGradient>
          <linearGradient id={id + 'slope'} x1="0" x2=".1" y1="0" y2="1">
            <stop stopColor="#b1d282" />
            <stop offset="1" stopColor="#3b9a76" />
          </linearGradient>
          <radialGradient id={id + 'sunlight'}>
            <stop stopColor="#fff9c1" />
            <stop offset="1" stopColor="#ffe6ab" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path fill={'url(#' + id + 'sky)'} d="M0 0h680v320H0z" />
        <circle cx="365" cy="100" r="170" fill={'url(#' + id + 'sunlight)'} />
        <circle cx="365" cy="103" r="54" fill="#fffbce" />
        <g fill="#fffef0" opacity=".85">
          <path d="M442 67q4-12 23-11c-1-17 20-24 36-16 10-33 66-27 70 6q25-6 33 15 24-1 30 6z" />
          <path d="M150 86q8-7 21-7 8-27 31-15 20-42 54 2 24-2 28 10 26 1 28 10zM292 100q8-4 17-4 10-10 22-1 11-1 18 5Z" />
        </g>
        <g stroke="#285e55" strokeWidth="2.4" strokeLinecap="round">
          <path d="M294 49q7-2 12 5 3-8 10-9m9 21q4-1 8 4 1-5 7-7m-71-1q5 0 8 4 3-6 8-6" />
        </g>
        <path
          fill="#9ac5ad"
          d="m32 177 180-76 35 12 36-17 52 40 40-13 33-19 21 9 102-45 89 56 60-32v133H0z"
        />
        <path
          fill="#74b1a1"
          d="m273 185 134-81-25 39 55-18 34 15 59-72-10 44-24 39 101-54 83 25v108H229z"
        />
        <path fill="#d2e1bc" d="m464 98 67-30 55 34-36-12-20 9-10-11-26 12 4-10z" />
        <path fill="#69a78d" d="M0 97q137 5 264 55t163-5q109-47 253-40v156H0Z" />
        <path fill="#418e79" d="M120 192q68-74 176-33l52 28q188-51 332-31v94H120Z" />
        {Array.from({ length: 20 }, (_, i) => (
          <Pine
            key={i}
            x={290 + i * 22}
            y={187 - i * 1.8}
            scale={0.15 + ((i * 7) % 13) * 0.018}
            fill="#458d73"
          />
        ))}
        <path fill="#ffedbc" d="M180 189q131-28 194-10l146-9v65H90z" />
        <path fill="#79bb80" d="M21 142q106-42 264 30c88 41 155 34 251 56v92H0z" />
        <path fill={'url(#' + id + 'slope)'} d="M680 169Q550 122 391 186T0 217v103h680z" />
        <path
          fill="#fff2bd"
          d="M414 180c-92 29 59 31-8 56-48 18-138 14-120 42 7 12 65 25 98 42H225c-81-117 294-67 165-110q-40-13 24-30Z"
        />
        <g fill="#1b6757">
          <path d="M0 161Q83 150 183 232t213 88H0z" />
          <path d="M680 164q-86-2-150 78t-202 78h352z" />
        </g>
        <Pine x={637} y={224} scale={1.73} fill="#267b64" />
        <Pine x={588} y={205} scale={1.08} fill="#36896a" />
        <Pine x={682} y={262} scale={2.3} fill="#105345" />
        <Pine x={220} y={224} scale={0.91} fill="#2c8062" />
        <Pine x={179} y={212} scale={1.36} fill="#236c5b" />
        <Pine x={260} y={216} scale={0.52} fill="#398761" />
        <path fill="#23775d" d="M328 320q49-93 165-87l100-14 87-17v118Z" />
        <path
          fill="#115943"
          d="M415 320q-7-30 34-31 2-27 25-21 14-32 51-13c7-45 52-52 69-38 22-39 63-15 66-4l20-10v117Z"
        />
        <path fill="#8cbb60" d="M349 320c36-76 113-91 197-72 32 7 85 0 134 38v34Z" />
        <path fill="#bdd775" d="M382 282q46-63 198-28-91 41-198 28" />
        <path d="M306 226v-57" stroke="#614f34" strokeWidth="5" strokeLinecap="round" />
        <path d="M307 167q15 9 40 2l-9 10 9 10q-21 8-40-1Z" fill="#f28144" />
        <path
          fill="#143f36"
          d="M680 251c-28 8-42 32-50 51q-21-36-53-29 5 20 25 34-58-18-72 13h150ZM0 259l163 4q36 17 50 45 23-19 44 12H0Z"
        />
        <g fill="#ffe499">
          {[
            [218, 241],
            [234, 244],
            [367, 252],
            [352, 257],
            [379, 291],
            [403, 278],
            [549, 289],
            [560, 281],
            [622, 245],
            [640, 238],
            [594, 267],
            [296, 199],
          ].map(([x, y], i) => (
            <path
              key={i}
              transform={`translate(${x} ${y}) scale(${i % 3 === 0 ? 1.2 : 0.8})`}
              d="M0-6Q1-1 6 0 1 1 0 6-1 1-6 0-1-1 0-6Z"
            />
          ))}
        </g>
      </svg>
      <Pip mood={celebrate ? 'happy' : 'ready'} />
    </div>
  );
}

export function WeekMarks({ progress }: { progress: ReturnType<typeof learningProgress> }) {
  return (
    <ol>
      {progress.week.map(({ day, today, active, reviews }, index) => {
        const label = new Date(day + 'T12:00:00').toLocaleDateString(undefined, {
          weekday: 'long',
        });
        return (
          <li
            key={day}
            aria-current={today ? 'date' : undefined}
            title={label + ' · ' + reviews + ' reviews'}
            aria-label={label + (active ? ', active' : '') + ', ' + reviews + ' reviews'}
          >
            <span className={active ? 'stamped' : ''}>
              {active ? <Check aria-hidden="true" /> : null}
            </span>
            {'MTWTFSS'[index]}
          </li>
        );
      })}
    </ol>
  );
}

export function Week({ progress }: { progress: ReturnType<typeof learningProgress> }) {
  const days = progress.week.filter((day) => day.active).length;
  return (
    <section className="week-strip" aria-label="This week">
      <div>
        <Flame aria-hidden="true" />
        <h2>
          <a href="#progress" title="Explore your streak and daily activity">
            This week <ChevronRight aria-hidden="true" />
          </a>
        </h2>
        <span>{days} / 7 days</span>
      </div>
      <WeekMarks progress={progress} />
      <p>
        {progress.week.some((d) => d.active && d.today)
          ? 'Come back tomorrow for day ' + (progress.streak + 1) + '.'
          : progress.streak
            ? 'Review a word to keep your streak.'
            : 'Review a word to start a streak.'}
      </p>
    </section>
  );
}
