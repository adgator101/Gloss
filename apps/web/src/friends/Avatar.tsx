export function Avatar({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const initial = (part: string) => Array.from(part)[0] ?? '';
  const letters = (
    initial(parts[0]) + (parts.length > 1 ? initial(parts.at(-1)!) : '')
  ).toUpperCase();
  const hue = Array.from(name).reduce((n, ch) => (n * 31 + ch.codePointAt(0)!) % 6, 0);
  return (
    <span className="friend-avatar" data-hue={hue} aria-hidden>
      {letters}
    </span>
  );
}
