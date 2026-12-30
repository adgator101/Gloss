// Small, local illustrations for the learning controls. All labels live in HTML.
export function Fire() {
  return (
    <svg viewBox="0 0 32 36" aria-hidden="true" className="fire-art">
      <path
        fill="#f15227"
        d="M9 14C13 10 15 5 14 1c6 2 11 9 10 16 2-1 3-4 3-5 3 4 4 7 4 11 0 8-7 13-15 13C5 36-1 27 2 18c1-4 4-7 6-10z"
      />
      <path
        fill="#ff8929"
        d="M7 19C12 15 16 11 17 6c1 2 4 7 2 15 3-1 5-2 8-5 3 12-4 18-12 18S1 25 6 13Z"
      />
      <path fill="#ffda51" d="M13 25c3-3 4-6 3-9 6 4 9 13 3 17-7 5-14-4-9-11l1 5z" />
    </svg>
  );
}

export function Bolt() {
  return (
    <svg viewBox="0 0 30 35" aria-hidden="true" className="bolt-art">
      <path d="m18 2-16 17q-2 3 2 3h8L9 32q-1 4 3 2l16-19q2-4-2-4h-8l4-8q1-4-4-1" fill="#ee8d09" />
      <path d="M18 1 2 18q-2 2 2 2h10l-4 12 17-19h-12l6-11q0-3-3-1" fill="#ffc832" />
      <path d="m15 6-12 13h6z" fill="#ffe98f" />
    </svg>
  );
}

export function Medal() {
  return (
    <svg className="medal-art" viewBox="0 0 100 96" aria-hidden="true">
      <path d="m32 52-12 36 13-6 9 11 9-33 8 33 9-11 13 6-14-37z" fill="#5937bb" />
      <path d="M33 58 22 85l11-6 8 9 6-25m19-4 11 25-10-5-8 10-7-27" fill="#8364f5" />
      <path fill="#d47a15" d="m44 6 7-2 7 2 23 12 5 8v27l-5 9-25 14H45L20 61l-4-8V26l5-9z" />
      <path fill="#ffbd32" d="M45 3 51 1l6 2 24 13 5 9v25l-5 9-25 13H45L20 58l-4-8V25l5-9z" />
      <path fill="#ffe791" d="M51 1v12L27 26 16 25l5-9L45 3zm11 55 18-8 6 2-5 9-25 13-5-9z" />
      <path fill="#6940cd" d="M51 9 78 24v27L51 65 24 50V24z" />
      <path fill="#8a63f1" d="M51 13 75 26v10L26 49V26z" />
      <path fill="#e99714" d="m51 20 6 12 13 2-10 10 3 13-12-6-12 6 3-13-10-10 13-2z" />
      <path fill="#ffdd52" d="m51 18 6 12 13 2-10 10 3 12-12-6-12 6 3-12-10-10 13-2z" />
      <path fill="#fff6bd" d="m51 18-6 12-13 2 19 5z" />
      <path
        fill="#ffd04a"
        d="M9 5q0 9 7 9-7 0-7 10-1-10-8-10 7-1 8-9m82 49q1 10 8 11-7 0-8 9 0-9-7-9 7-1 7-11"
      />
    </svg>
  );
}

export function TargetArt() {
  return (
    <svg viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="26" cy="30" r="22" fill="#db4968" />
      <circle cx="26" cy="28" r="22" fill="#ff7082" />
      <circle cx="26" cy="28" r="16" fill="#fff2ed" />
      <circle cx="26" cy="28" r="10" fill="#ff637b" />
      <circle cx="26" cy="28" r="4" fill="#fff2ed" />
      <path d="m26 28 19-19" stroke="#5748bc" strokeWidth="3.5" strokeLinecap="round" />
      <path d="m39 15 1-7 9-7-1 7 7-1-8 9z" fill="#2dac99" />
      <path d="m39 15 9-7 7-1-8 9z" fill="#5cd5bc" />
    </svg>
  );
}

export function CardsArt() {
  return (
    <svg className="mode-art" viewBox="0 0 100 86" aria-hidden="true">
      <ellipse cx="50" cy="76" rx="34" ry="5" fill="#dbcfff" />
      <g transform="rotate(-19 37 42)">
        <rect x="15" y="12" width="46" height="59" rx="9" fill="#6340cb" />
        <rect x="15" y="8" width="46" height="59" rx="9" fill="#a087ff" />
        <rect
          x="20"
          y="13"
          width="36"
          height="49"
          rx="5"
          stroke="#cfbeff"
          strokeWidth="2"
          fill="none"
        />
      </g>
      <g transform="rotate(12 58 43)">
        <rect x="34" y="16" width="48" height="60" rx="9" fill="#5934c1" />
        <rect x="34" y="12" width="48" height="60" rx="9" fill="#8057ee" />
        <path d="M43 12h30q9 0 9 9v4L34 52V21q0-9 9-9" fill="#946eff" />
        <rect
          x="38"
          y="16"
          width="40"
          height="52"
          rx="6"
          stroke="#b8a0ff"
          strokeWidth="2"
          fill="none"
        />
        <path d="m58 25 5 10 11 2-8 8 2 12-10-6-10 6 2-12-8-8 11-2z" fill="#fff7d8" />
        <path d="m58 25 5 10 11 2-16 5-10 15 10-6 10 6-2-12 8-8" fill="#ffda65" />
      </g>
      <path
        d="M83 0q1 9 8 10-7 0-8 9-1-9-8-9 7-1 8-10M11 53q1 6 6 6-5 0-6 7 0-7-6-7 6 0 6-6"
        fill="#fdbb36"
      />
    </svg>
  );
}

export function KeysArt() {
  return (
    <svg className="mode-art" viewBox="0 0 100 86" aria-hidden="true">
      <ellipse cx="50" cy="76" rx="38" ry="5" fill="#b6eae5" />
      <g transform="rotate(-10 48 49) skewX(6)">
        <rect x="3" y="30" width="82" height="41" rx="8" fill="#158b91" />
        <rect x="3" y="24" width="82" height="41" rx="8" fill="#2fc3b1" />
        <path d="M11 24h66q8 0 8 8v2L3 55V32q0-8 8-8" fill="#4cd7bd" />
        {[0, 1, 2].map((row) => (
          <g key={row}>
            {Array.from({ length: row === 2 ? 3 : 7 }, (_, i) => {
              const x = 10 + (row === 2 && i === 2 ? 60 : i * 10);
              const w = row === 2 && i === 1 ? 48 : 8;
              return (
                <g key={i} transform={`translate(${x} ${30 + row * 10.5})`}>
                  <rect width={w} height="9" rx="2" fill="#198e9a" y="1.4" />
                  <rect width={w} height="7.5" rx="2" fill="#f7fff9" />
                </g>
              );
            })}
          </g>
        ))}
      </g>
      <g transform="rotate(10 63 18)">
        <rect fill="#146e86" x="50" y="6" width="27" height="28" rx="6" />
        <rect fill="#168da1" x="50" y="3" width="27" height="27" rx="6" />
        <path
          d="m57 23 6-13h1l6 13m-11-4h9"
          stroke="white"
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      </g>
      <path
        d="m28 20-6-6m14 4-1-8m-15 15-6-1"
        stroke="#18b4a0"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PuzzleArt() {
  return (
    <svg className="mode-art" viewBox="0 0 100 86" aria-hidden="true">
      <ellipse cx="49" cy="76" rx="35" ry="5" fill="#f9dbb0" />
      <g transform="rotate(-12 39 44)">
        <path
          d="M11 33h10c6 0 1-5 3-10 4-9 18-5 15 5l-1 5h12v14q-13-6-14 5t14 6v15H18q-7 0-7-6z"
          fill="#e37826"
        />
        <path
          d="M11 29h9c7 0 2-5 4-10 4-9 18-5 15 5l-1 5h12v14q-13-6-14 5t14 6v15H18q-7 0-7-6z"
          fill="#ffb52e"
        />
        <path
          d="M14 32h9m6-10q-1-5 5-5"
          fill="none"
          stroke="#ffe495"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
      <g transform="translate(4 -7) rotate(11 70 43)">
        <path
          d="M52 26h29q5 0 5 6v6q0 3-5 2c-12-3-12 20 0 16q5-2 5 3v8q0 5-5 5H52V57q-14 5-13-6t13-6z"
          fill="#cc5527"
        />
        <path
          d="M52 22h29q5 0 5 6v6q0 3-5 2c-12-3-12 20 0 16q5-2 5 3v8q0 5-5 5H52V53q-14 5-13-6t13-6z"
          fill="#ff8951"
        />
        <path
          d="M57 26h20m-19 0v6"
          fill="none"
          stroke="#ffbf8a"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </g>
      <path d="m56 12-2-6m8 5 4-7m2 9 6-2" stroke="#f2a523" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
