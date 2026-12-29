import { useId } from 'react';
import { Pip } from '../../../packages/mascot/src/Pip.tsx';

export function ReadingNook({ now, happy }: { now: number; happy: boolean }) {
  const glass = useId();
  const hour = new Date(now).getHours();
  const night = hour < 6 || hour >= 19;
  const sunset = hour >= 16 && !night;
  const sky = night ? '#354589' : sunset ? '#ffb681' : '#a9ddf7';
  return (
    <div className="reading-nook" aria-hidden="true">
      <svg
        viewBox="0 0 320 280"
        stroke="#1b1d3f"
        fill="none"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <defs>
          <clipPath id={glass}>
            <path d="M65 173V112a95 95 0 0 1 190 0v61Z" />
          </clipPath>
        </defs>
        <path
          d="M55 179v-67a105 105 0 0 1 210 0v67Z"
          fill="#fff8e5"
          stroke="#d9a94e"
          strokeWidth="2.2"
        />
        <g clipPath={`url(#${glass})`} stroke="none">
          <path d="M60 10h200v170H60z" fill={sky} />
          {night ? (
            <g fill="#fff3ba">
              <path d="M121 42a20 20 0 1 0 18 29 22 22 0 0 1-18-29Z" />
              <path d="m180 34 2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM220 65l1 5 5 1-5 2-1 5-2-5-5-2 5-1Z" />
              <circle cx="92" cy="89" r="2.5" />
              <circle cx="201" cy="61" r="2" />
              <circle cx="152" cy="55" r="1.6" />
            </g>
          ) : (
            <>
              <circle cx="122" cy={sunset ? 94 : 64} r="23" fill="#ffda59" />
              <circle cx="122" cy={sunset ? 94 : 64} r="18" fill="#fff19c" />
              <path
                fill="#fffef5"
                d="M48 111q1-17 17-17c3-23 36-25 42-3q17-3 19 12h18q10 0 11 8ZM178 86a9 9 0 0 1 13-8q5-24 26-14 7 4 9 12 14-9 24 10Z"
              />
              <path
                d="M166 54q6-1 9 5 2-7 9-8m-37-9q4 0 7 4 1-5 6-6"
                stroke="#4a6793"
                strokeWidth="2.2"
              />
            </>
          )}
          <path d="M46 153q56-47 110-22 37-45 111-28v88H46Z" fill={night ? '#6475ae' : '#77b9ad'} />
          <path d="M50 126q39-21 104 27 51-29 119-20v45H50Z" fill={night ? '#2c4875' : '#318e77'} />
          <path
            d="m227 162 12-41 13 41zm-17 3 12-31 10 31zM62 161l12-39 10 39Z"
            fill={night ? '#152e52' : '#126553'}
          />
          <path d="M66 121h187M160 17v74" stroke="#fffbe9" strokeWidth="6" />
        </g>
        <path d="M65 173V112a95 95 0 0 1 190 0v61" stroke="#927544" strokeWidth="2" />
        <rect
          x="44"
          y="172"
          width="232"
          height="10"
          rx="4"
          fill="#fff6da"
          stroke="#d9a94e"
          strokeWidth="2"
        />
        <ellipse cx="164" cy="258" rx="150" ry="14" stroke="none" fill="#c7862d" opacity=".24" />
        <g>
          <path d="M44 216l-17-60 3-14 9 11 15 58Z" fill="#ff835c" />
          <path d="m27 156 12-3-9-11Z" fill="#fff6de" />
          <path d="m50 210 7-69 8-14 5 16-10 69Z" fill="#477de8" />
          <path d="m57 141 13 2-5-16Z" fill="#fff6de" />
          <path d="M21 190h56l-7 63H28Z" fill="#1b896a" />
          <rect x="18" y="181" width="61" height="12" rx="4" fill="#56c698" />
          <path d="M32 207l4 36" stroke="#75d6a5" strokeWidth="5" />
        </g>
        <g>
          <path d="M274 211q2-41 7-67m-7 47-18-28m19 19 20-22" />
          <path d="M279 157c-12-14-4-32 14-41 3 19 1 33-14 41Z" fill="#1b997d" />
          <path d="M265 173q-22 3-28-28 25 4 28 28Z" fill="#5fbd80" />
          <path d="M283 176q-3-22 26-30-1 26-26 30Z" fill="#219879" />
          <path d="M280 196q6-20 29-12-9 18-29 12Z" fill="#6bc88d" />
          <path d="M270 195q-5-16-29-16 7 19 29 16Z" fill="#168366" />
          <path d="M247 209h54l-6 38q-1 6-8 6h-25q-7 0-8-6Z" fill="#ee7149" />
          <rect x="243" y="201" width="61" height="13" rx="4" fill="#ffab69" />
          <path d="M265 223l3 21" stroke="#ffb77c" strokeWidth="5" />
        </g>
        <g>
          <rect x="57" y="230" width="202" height="29" rx="6" fill="#176c5c" />
          <path
            d="M81 231v27m6-27v27m150-27v27m-6-27v27M128 245h60"
            stroke="#ffda6b"
            strokeWidth="2.2"
          />
          <path d="M63 207H250q-10 11 0 23H63q-12 0-12-12 0-11 12-11Z" fill="#fff7dd" />
          <path d="M73 216h154m-98 7h106" stroke="#dcb677" strokeWidth="2" />
          <path d="M248 205H62q-13 0-13 13.5T62 232h186" stroke="#1b1d3f" strokeWidth="7" />
          <path d="M248 205H62q-13 0-13 13.5T62 232h186" stroke="#fc835b" strokeWidth="3.4" />
          <path d="M102 218h16v27l-8-6-8 6Z" fill="#ea4d30" strokeWidth="2" />
          <rect x="75" y="181" width="183" height="24" rx="5" fill="#315ae1" />
          <path d="M92 182v22m5-22v22m139-22v22m5-22v22" stroke="#a6c6ff" strokeWidth="2.3" />
        </g>
        <g fill="#fffdf4" stroke="none">
          <path d="m33 68 4 12 12 4-12 4-4 12-4-12-12-4 12-4Zm248-22 3 10 10 3-10 3-3 10-3-10-10-3 10-3Zm16 37 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" />
        </g>
      </svg>
      <Pip mood={happy ? 'happy' : 'ready'} />
    </div>
  );
}
