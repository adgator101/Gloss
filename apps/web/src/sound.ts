// Small synthesized sounds, so there is nothing to download. Browsers only
// allow audio after a click or key press, which is when these are played.
export type Sound = 'tap' | 'flip' | 'right' | 'wrong' | 'finish' | 'level';

let context: AudioContext | undefined;
let muted = false;
export function setMuted(value: boolean) {
  muted = value;
}

// A major pentatonic scale: every step of a run sounds right after the last.
const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];

function note(at: number, pitch: number, length: number, volume: number, type: OscillatorType) {
  const ctx = context!;
  const tone = ctx.createOscillator();
  const gain = ctx.createGain();
  tone.type = type;
  tone.frequency.setValueAtTime(pitch, ctx.currentTime + at);
  gain.gain.setValueAtTime(0, ctx.currentTime + at);
  gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + length);
  tone.connect(gain).connect(ctx.destination);
  tone.start(ctx.currentTime + at);
  tone.stop(ctx.currentTime + at + length + 0.02);
}

export function play(sound: Sound, run = 1) {
  if (muted || typeof AudioContext === 'undefined') return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    if (sound === 'tap') note(0, 320, 0.05, 0.05, 'triangle');
    if (sound === 'flip') {
      note(0, 240, 0.07, 0.05, 'triangle');
      note(0.05, 360, 0.08, 0.05, 'triangle');
    }
    if (sound === 'right') {
      const step = Math.min(run - 1, scale.length - 3);
      note(0, scale[Math.max(0, step)], 0.16, 0.1, 'sine');
      note(0.09, scale[Math.max(0, step) + 2], 0.32, 0.1, 'sine');
    }
    if (sound === 'wrong') note(0, 175, 0.22, 0.09, 'triangle');
    if (sound === 'finish' || sound === 'level')
      (sound === 'level' ? [0, 2, 3, 5, 7] : [0, 2, 3, 5]).forEach((step, i) =>
        note(i * 0.1, scale[step], 0.4, 0.09, 'sine'),
      );
  } catch {
    // A device without audio output still has the written feedback.
  }
}
