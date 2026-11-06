import React, { useEffect, useRef } from 'react';

interface AsciiPortraitCanvasProps {
  className?: string;
  sourceImage?: string;
  cellSize?: number;
}

export const AsciiPortraitCanvas: React.FC<AsciiPortraitCanvasProps> = ({
  className = '',
  sourceImage = '/auth0pic.jpg', // Reverted to previous image
  cellSize = 7, // Kept to 7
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

    const contrast = 1.58;
    const animIntensity = 0.6;

    // Fixed uniform cell size: ALL cells are the EXACT same size
    const dotSize = 5.75; // Uniform square size across the entire grid
    const dotOffset = (cellSize - dotSize) / 2;

    // 4x4 Bayer Dither Matrix
    const bayer4x4 = [
      [ 0,  8,  2, 10],
      [12,  4, 14,  6],
      [ 3, 11,  1,  9],
      [15,  7, 13,  5]
    ].map(row => row.map(v => v / 16));

    let offscreenData: Uint8ClampedArray | null = null;
    let cols = 0;
    let rows = 0;

    const computeSampling = (width: number, height: number) => {
      cols = Math.ceil(width / cellSize);
      rows = Math.ceil(height / cellSize);

      if (cols <= 0 || rows <= 0) return;

      const offscreen = document.createElement('canvas');
      offscreen.width = cols;
      offscreen.height = rows;
      const offCtx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!offCtx) return;

      // Cover crop calculation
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

      offCtx.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows);
      const imgData = offCtx.getImageData(0, 0, cols, rows);
      offscreenData = imgData.data;
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (isLoaded) {
        computeSampling(rect.width, rect.height);
      }
    };

    img.onload = () => {
      isLoaded = true;
      resize();
    };

    window.addEventListener('resize', resize);
    resize();

    const render = () => {
      if (!isLoaded || !offscreenData) {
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

      // Clean paper background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // Deep ink fill for uniform dither cells
      ctx.fillStyle = '#1D1D1D';

      const data = offscreenData;

      for (let y = 0; y < rows; y++) {
        const rowOffset = y * cols;
        const bayerRow = bayer4x4[y % 4];
        const posY = y * cellSize;

        for (let x = 0; x < cols; x++) {
          const idx = (rowOffset + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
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
          const bayerValue = bayerRow[x % 4];
          const isDitherOn = adjustedLum > bayerValue;

          if (isDitherOn) {
            const posX = x * cellSize;
            // Uniform size: every single active cell has the EXACT same dimensions
            ctx.fillRect(posX + dotOffset, posY + dotOffset, dotSize, dotSize);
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
  }, [sourceImage, cellSize]);

  return (
    <div className={`w-full h-full overflow-hidden bg-white ${className}`}>
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};

export default AsciiPortraitCanvas;
