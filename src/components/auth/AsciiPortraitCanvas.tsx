import React, { useEffect, useRef } from 'react';

interface AsciiPortraitCanvasProps {
  className?: string;
  sourceImage?: string;
}

export const AsciiPortraitCanvas: React.FC<AsciiPortraitCanvasProps> = ({
  className = '',
  sourceImage = '/auth0pic.jpg',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = sourceImage;

    let isLoaded = false;
    let time = 0;

    img.onload = () => {
      isLoaded = true;
      resize();
    };

    const cellSize = 9;
    const contrast = 1.58; // 158 normalized
    const animIntensity = 0.6; // 60 normalized

    // 4x4 Bayer Dither Matrix
    const bayer4x4 = [
      [ 0,  8,  2, 10],
      [12,  4, 14,  6],
      [ 3, 11,  1,  9],
      [15,  7, 13,  5]
    ].map(row => row.map(v => v / 16));

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.scale(dpr, dpr);
    };

    window.addEventListener('resize', resize);

    const render = () => {
      if (!isLoaded) {
        animFrameRef.current = requestAnimationFrame(render);
        return;
      }

      const width = canvas.width / (window.devicePixelRatio || 1);
      const height = canvas.height / (window.devicePixelRatio || 1);

      if (width <= 0 || height <= 0) {
        animFrameRef.current = requestAnimationFrame(render);
        return;
      }

      time += 0.03;

      // Create off-screen canvas to sample the image at cell resolution
      const offscreen = document.createElement('canvas');
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) return;

      offscreen.width = Math.ceil(width / cellSize);
      offscreen.height = Math.ceil(height / cellSize);

      // Cover crop image calculation
      const imgRatio = img.width / img.height;
      const targetRatio = width / height;
      let sx = 0, sy = 0, sw = img.width, sh = img.height;

      if (imgRatio > targetRatio) {
        sw = img.height * targetRatio;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / targetRatio;
        sy = (img.height - sh) / 2;
      }

      offCtx.drawImage(img, sx, sy, sw, sh, 0, 0, offscreen.width, offscreen.height);
      const imgData = offCtx.getImageData(0, 0, offscreen.width, offscreen.height);
      const data = imgData.data;

      // Clear main canvas with deep slate background matching Claude style
      ctx.fillStyle = '#141413';
      ctx.fillRect(0, 0, width, height);

      const cols = offscreen.width;
      const rows = offscreen.height;

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const idx = (y * cols + x) * 4;
          let r = data[idx];
          let g = data[idx + 1];
          let b = data[idx + 2];
          const a = data[idx + 3];

          if (a < 10) continue;

          // Luminance calculation
          let lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

          // Apply contrast adjustment (contrast: 158)
          lum = (lum - 0.5) * contrast + 0.5;
          lum = Math.max(0, Math.min(1, lum));

          // Shimmer animation wave perturbation
          const shimmer = Math.sin(x * 0.15 + y * 0.1 + time * 2.5) * animIntensity * 0.08;
          const adjustedLum = Math.max(0, Math.min(1, lum + shimmer));

          // Bayer matrix comparison
          const bayerValue = bayer4x4[y % 4][x % 4];
          const isDitherOn = adjustedLum > bayerValue;

          if (isDitherOn) {
            const posX = x * cellSize;
            const posY = y * cellSize;

            // Warm amber-paper highlight or subtle tinted monochrome
            const dotSize = Math.max(1, (adjustedLum * cellSize * 0.85));
            const offset = (cellSize - dotSize) / 2;

            // Tint with subtle warm parchment hue
            ctx.fillStyle = `rgba(235, 235, 230, ${0.45 + adjustedLum * 0.55})`;
            ctx.fillRect(posX + offset, posY + offset, dotSize, dotSize);
          }
        }
      }

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', resize);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [sourceImage]);

  return (
    <div className={`relative w-full h-full overflow-hidden rounded-2xl bg-[#141413] ${className}`}>
      <canvas ref={canvasRef} className="w-full h-full block" />
      {/* Subtle vignette overlay */}
      <div className="absolute inset-0 pointer-events-none rounded-2xl shadow-[inset_0_0_60px_rgba(0,0,0,0.6)]" />
    </div>
  );
};

export default AsciiPortraitCanvas;
