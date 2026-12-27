// Inline so the on-page lookup can display the mark without loading an extension URL.
export function GlossLogo({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <rect width="64" height="64" rx="19" fill="#5845e6" />
      <path d="M10 18q8 0 18 7l4 26q-9-8-21-9Z" fill="#bcbaff" />
      <path d="M32 51q6-10 21-13l1-24q-13 1-22 12Z" fill="white" />
      <path d="m23 7 2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" fill="#ffdc69" />
    </svg>
  );
}
