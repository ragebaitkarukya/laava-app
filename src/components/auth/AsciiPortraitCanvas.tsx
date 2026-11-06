import React, { useEffect, useRef } from 'react';

interface AsciiPortraitCanvasProps {
  className?: string;
  sourceImage?: string;
  cellSize?: number;
}

// 8x8 Bayer Matrix for 64-level smooth photographic dither gradation
const BAYER_8X8 = [
  [ 0, 32,  8, 40,  2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44,  4, 36, 14, 46,  6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [ 3, 35, 11, 43,  1, 33,  9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47,  7, 39, 13, 45,  5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21]
].map(row => row.map(v => (v + 0.5) / 64));

export const AsciiPortraitCanvas: React.FC<AsciiPortraitCanvasProps> = ({
  className = '',
  sourceImage = '/auth0pic.jpg',
  cellSize = 3.5, // High definition: over 5x more pixels than 9px cells
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: false });
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = sourceImage;

    let isLoaded = false;
    let time = 0;
    let gridCols = 0;
    let gridRows = 0;
    let lumMap: Float32Array | null = null;

    const contrast = 1.58;
    const animIntensity = 0.6;

    const computeLuminanceGrid = (width: number, height: number) => {
      gridCols = Math.ceil(width / cellSize);
      gridRows = Math.ceil(height / cellSize);

      if (gridCols <= 0 || gridRows <= 0) return;

      const offscreen = document.createElement('canvas');
      offscreen.width = gridCols;
      offscreen.height = gridRows;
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

      offCtx.drawImage(img, sx, sy, sw, sh, 0, 0, gridCols, gridRows);
      const imgData = offCtx.getImageData(0, 0, gridCols, gridRows);
      const data = imgData.data;

      lumMap = new Float32Array(gridCols * gridRows);

      for (let i = 0; i < gridCols * gridRows; i++) {
        const idx = i * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];

        if (a < 10) {
          lumMap[i] = -1; // transparent/empty
          continue;
        }

        // Standard luminance
        let lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        // Invert for light theme paper: dark subject areas -> higher ink density
        let ink = 1 - lum;
        // Contrast 158
        ink = (ink - 0.5) * contrast + 0.5;
        lumMap[i] = Math.max(0, Math.min(1, ink));
      }
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (isLoaded) {
        computeLuminanceGrid(rect.width, rect.height);
      }
    };

    img.onload = () => {
      isLoaded = true;
      resize();
    };

    window.addEventListener('resize', resize);
    resize();

    const render = () => {
      if (!isLoaded || !lumMap) {
        animFrameRef.current = requestAnimationFrame(render);
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;

      if (width <= 0 || height <= 0) {
        animFrameRef.current = requestAnimationFrame(render);
        return;
      }

      time += 0.025;

      // Clean paper background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // Ink color
      ctx.fillStyle = '#1D1D1D';

      for (let y = 0; y < gridRows; y++) {
        const bayerRow = BAYER_8X8[y % 8];
        const rowOffset = y * gridCols;
        const posY = y * cellSize;

        for (let x = 0; x < gridCols; x++) {
          const ink = lumMap[rowOffset + x];
          if (ink < 0) continue;

          // Shimmer wave perturbation
          const shimmer = Math.sin(x * 0.07 + y * 0.05 + time * 2.2) * animIntensity * 0.06;
          const adjustedInk = Math.max(0, Math.min(1, ink + shimmer));

          const bayerThreshold = bayerRow[x % 8];

          if (adjustedInk > bayerThreshold) {
            const posX = x * cellSize;
            // Draw fine micro-pixel dot with definition proportional to ink density
            const dotSize = Math.max(1, adjustedInk * cellSize * 0.95);
            const offset = (cellSize - dotSize) / 2;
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
  }, [sourceImage, cellSize]);

  return (
    <div className={`w-full h-full overflow-hidden bg-white ${className}`}>
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};

export default AsciiPortraitCanvas;
