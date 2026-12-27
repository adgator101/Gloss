import { useLayoutEffect, useRef } from 'react';

// Static layouts have no sticky travel and show the fully revealed controls.
export function useScene() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const scene = ref.current!;
    const stage = scene.querySelector<HTMLElement>('.stage')!;
    let frame = 0;
    function update() {
      frame = 0;
      const { top, height } = scene.getBoundingClientRect();
      const travel = height - stage.offsetHeight;
      const arrival = travel > 1 ? Math.min(1, Math.max(0, 1 - top / stage.offsetHeight)) : 1;
      scene.style.setProperty('--arrival', String(arrival));
      const progress = travel > 1 ? Math.min(1, Math.max(0, -top / travel)) : 1;
      scene.style.setProperty('--progress', String(progress));
      scene.toggleAttribute('data-receded', progress >= 0.3 && travel > 1);
      scene.toggleAttribute('data-revealed', progress > 0.35);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(scene);
    observer.observe(stage);
    window.addEventListener('scroll', schedule, { passive: true });
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
    };
  }, []);
  return ref;
}
