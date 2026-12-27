import { useEffect, useState } from 'react';
import { Captions, Pause, Play } from 'lucide-react';
import { DICTIONARY } from '../data/dictionary';
import { useScene } from '../hooks/useScene';
import { FloatingCard, type Wordbook } from './FloatingCard';
import { Dialog } from './Info';

const captions = [
  'The glow of twilight was ephemeral.',
  'For a fleeting moment, the sky was luminous.',
  'Then it vanished before anyone spoke.',
  'By chance, the night was clear.',
];
const seconds = 6;
const duration = captions.length * seconds;
const time = (value: number) => '0:' + String(Math.floor(value)).padStart(2, '0');

export function Subtitles({ select, ...book }: Wordbook & { select: (id: string) => void }) {
  const scene = useScene();
  const [position, seek] = useState(0);
  const [playing, play] = useState(false);
  const [active, lookup] = useState<string | null>(null);
  const line = Math.min(captions.length - 1, Math.floor(position / seconds));

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) play(false);
    });
    observer.observe(scene.current!);
    return () => observer.disconnect();
  }, [scene]);

  useEffect(() => {
    if (!playing || active) return;
    const timer = window.setInterval(
      () => seek((t) => ((Math.round(t * 10) + 1) % (duration * 10)) / 10),
      100,
    );
    return () => window.clearInterval(timer);
  }, [playing, active]);

  return (
    <section className="watch" ref={scene} id="subtitles" aria-label="Subtitle lookup">
      <div className="stage film">
        <div className="screen">
          <h2>
            <Captions size={24} /> Subtitle mode
          </h2>
          <div className="caption">
            <p key={line}>
              {captions[line].split(' ').map((token, index) => {
                const id = token.toLowerCase().replace(/[.,]/g, '');
                return (
                  <span key={index}>
                    {index > 0 && ' '}
                    {DICTIONARY[id] ? (
                      <button
                        aria-pressed={active === id}
                        onClick={() => {
                          select(id);
                          lookup(id);
                        }}
                      >
                        {token}
                      </button>
                    ) : (
                      token
                    )}
                  </span>
                );
              })}
            </p>
            <div>Choose an underlined word to pause and look it up.</div>
          </div>
          <div className="controls">
            <button
              className="icon"
              aria-label={playing ? 'Pause captions' : 'Play captions'}
              onClick={() => {
                if (position === duration) seek(0);
                play(!playing);
              }}
            >
              {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
            </button>
            <span>{time(position)}</span>
            <input
              type="range"
              min="0"
              max={duration}
              step="0.1"
              value={position}
              aria-label="Caption timeline"
              aria-valuetext={time(position)}
              style={{ backgroundSize: `${(position / duration) * 100}% 4px, 100% 4px` }}
              onChange={(event) => seek(event.currentTarget.valueAsNumber)}
            />
            <span>{time(duration)}</span>
          </div>
        </div>
        {active && (
          <Dialog label="Subtitle lookup" close={() => lookup(null)}>
            <div className="paused">
              <Pause size={15} /> {playing ? 'Auto-paused' : 'Paused'} at {time(position)}
            </div>
            <FloatingCard wordKey={active} {...book} close={() => lookup(null)} />
          </Dialog>
        )}
      </div>
    </section>
  );
}
