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
    const contrast = 1.58;
    const animIntensity = 0.6;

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
    resize();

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

      const offscreen = document.createElement('canvas');
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) return;

      offscreen.width = Math.ceil(width / cellSize);
      offscreen.height = Math.ceil(height / cellSize);

      // Cover crop image calculation to fill canvas edge-to-edge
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

      // Clean paper background
      ctx.fillStyle = '#FFFFFF';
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

          // Invert for light theme: darker areas on photo draw darker ink dots
          lum = 1 - lum;

          // Apply contrast adjustment (contrast: 158)
          lum = (lum - 0.5) * contrast + 0.5;
          lum = Math.max(0, Math.min(1, lum));

          // Shimmer animation wave perturbation
          const shimmer = Math.sin(x * 0.15 + y * 0.1 + time * 2.5) * animIntensity * 0.07;
          const adjustedLum = Math.max(0, Math.min(1, lum + shimmer));

          // Bayer matrix comparison
          const bayerValue = bayer4x4[y % 4][x % 4];
          const isDitherOn = adjustedLum > bayerValue;

          if (isDitherOn) {
            const posX = x * cellSize;
            const posY = y * cellSize;

            const dotSize = Math.max(1, (adjustedLum * cellSize * 0.85));
            const offset = (cellSize - dotSize) / 2;

            // Deep ink dots on white canvas
            ctx.fillStyle = `rgba(29, 29, 29, ${0.35 + adjustedLum * 0.65})`;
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
    <div className={`w-full h-full overflow-hidden bg-white ${className}`}>
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};

export default AsciiPortraitCanvas;
