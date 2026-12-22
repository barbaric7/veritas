import { useEffect, useRef } from "react";

interface LiveWaveformCanvasProps {
  bars?: number;
  mode?: "centered" | "bottom";
  className?: string;
}

export function LiveWaveformCanvas({
  bars = 64,
  mode = "centered",
  className = "",
}: LiveWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let t = 0;

    function resize() {
      if (!canvas || !ctx) return;
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, r.width * dpr);
      canvas.height = Math.max(1, r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener("resize", resize);

    function draw() {
      if (!canvas || !ctx) return;
      const r = canvas.getBoundingClientRect();
      const w = r.width;
      const h = r.height;
      ctx.clearRect(0, 0, w, h);

      const gap = w / bars;
      const bw = Math.max(2, gap * (mode === "bottom" ? 0.4 : 0.42));

      for (let i = 0; i < bars; i++) {
        if (mode === "centered") {
          const env = Math.exp(-Math.pow((i - bars / 2) / (bars * 0.32), 2));
          const v = Math.abs(Math.sin(t * 1.3 + i * 0.37) * 0.6 + Math.sin(t * 0.6 + i * 0.11) * 0.4);
          const hh = Math.max(4, (0.12 + v * 0.8) * env * h * 0.55 + 6);
          const hit = i === Math.round(bars / 2 + Math.sin(t * 0.35) * 6);
          ctx.fillStyle = hit ? "#FF4F1F" : `rgba(242,239,234,${0.14 + 0.5 * env})`;
          ctx.beginPath();
          ctx.roundRect(i * gap + (gap - bw) / 2, h * 0.5 - hh / 2, bw, hh, bw / 2);
          ctx.fill();
        } else {
          const v = Math.abs(Math.sin(t * 1.1 + i * 0.31) * 0.6 + Math.sin(t * 0.5 + i * 0.17) * 0.4);
          const hh = 8 + v * h * 0.72;
          const hit = i === Math.round(bars * 0.62 + Math.sin(t * 0.3) * 4);
          ctx.fillStyle = hit ? "#FF4F1F" : `rgba(242,239,234,${0.1 + 0.22 * v})`;
          ctx.beginPath();
          ctx.roundRect(i * gap + (gap - bw) / 2, h - hh, bw, hh, bw / 2);
          ctx.fill();
        }
      }
      t += 0.02;
      rafId = requestAnimationFrame(draw);
    }

    draw();
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [bars, mode]);

  return <canvas ref={canvasRef} className={className} />;
}
