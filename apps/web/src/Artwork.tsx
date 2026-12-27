import { Award, Flame, Keyboard, Layers, Puzzle, Target, Zap } from 'lucide-react';

export function Fire() {
  return <Flame aria-hidden="true" className="fire-art" />;
}
export function Bolt() {
  return <Zap aria-hidden="true" className="bolt-art" />;
}
export function Medal() {
  return <Award aria-hidden="true" className="medal-art" />;
}
export function TargetArt() {
  return <Target aria-hidden="true" />;
}
export function CardsArt() {
  return <Layers aria-hidden="true" className="mode-art" />;
}
export function KeysArt() {
  return <Keyboard aria-hidden="true" className="mode-art" />;
}
export function PuzzleArt() {
  return <Puzzle aria-hidden="true" className="mode-art" />;
}
