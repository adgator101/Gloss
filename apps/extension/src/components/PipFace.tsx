// Pip without the book, for small places inside other people's pages. The page
// gets no stylesheet or font from Gloss, so this is plain SVG.
export function PipFace({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      fill="none"
      stroke="#1b1d3f"
      strokeWidth="3.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <path d="M11 58V30C11 14 20 6 32 6s21 8 21 24v28L32 47z" fill="#ff8465" />
      <ellipse cx="24" cy="28" rx="3" ry="4.4" fill="#1b1d3f" stroke="none" />
      <ellipse cx="40" cy="28" rx="3" ry="4.4" fill="#1b1d3f" stroke="none" />
      <path d="M27 36q5 5 10 0" />
    </svg>
  );
}
