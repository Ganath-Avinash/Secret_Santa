import { useEffect, useRef } from 'react';
import { useWeather } from '../weather';
import { StageController } from './stage';

/**
 * Low-res (1/4 scale) pixel-art weather canvas behind page content.
 * The wrapper spans its parent; the canvas inside is viewport sized and
 * sticky, so the buffer stays small however tall the page is.
 */
export default function CanvasStage() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrlRef = useRef<StageController | null>(null);
  const { paused, current } = useWeather();
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const c = new StageController(canvas, wrap);
    c.setPaused(pausedRef.current);
    ctrlRef.current = c;
    if (import.meta.env.DEV) (window as unknown as { __stageStats?: unknown }).__stageStats = c.stats;
    return () => {
      c.destroy();
      ctrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    ctrlRef.current?.setPaused(paused);
  }, [paused]);

  const id = current.id;
  useEffect(() => {
    ctrlRef.current?.notifyWeather();
  }, [id]);

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className="absolute inset-0 -z-10 pointer-events-none"
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: 'sticky',
          top: 0,
          display: 'block',
          width: '100%',
          height: '100vh',
          imageRendering: 'pixelated',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
