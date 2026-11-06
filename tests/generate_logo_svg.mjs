import { createRequire } from 'module';
const require = createRequire(import.meta.url);
import fs from 'fs';

const { chromium } = require('C:/Users/GC/Desktop/idea building/node_modules/.pnpm/@playwright+test@1.64.1/node_modules/@playwright/test/index.js');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://localhost:1420');
  const svgOutput = await page.evaluate(async () => {
    const img = new Image();
    img.src = '/logo.png';
    await new Promise(r => img.onload = r);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { width: w, height: h } = canvas;
    const id = ctx.getImageData(0, 0, w, h);
    const d = id.data;

    const visited = new Uint8Array(w * h);
    const isSolid = (x, y) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return false;
      return d[(y * w + x) * 4 + 3] > 120;
    };

    const rawContours = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isSolid(x, y) && !visited[y * w + x]) {
          if (!isSolid(x - 1, y) || !isSolid(x + 1, y) || !isSolid(x, y - 1) || !isSolid(x, y + 1)) {
            const contour = [];
            let cx = x, cy = y;
            let dir = 0;
            const dirs = [[1,0], [1,1], [0,1], [-1,1], [-1,0], [-1,-1], [0,-1], [1,-1]];
            let startX = cx, startY = cy;
            let count = 0;
            do {
              contour.push([cx, cy]);
              visited[cy * w + cx] = 1;
              let found = false;
              for (let i = 0; i < 8; i++) {
                const nextDir = (dir + 5 + i) % 8;
                const nx = cx + dirs[nextDir][0];
                const ny = cy + dirs[nextDir][1];
                if (isSolid(nx, ny)) {
                  cx = nx;
                  cy = ny;
                  dir = nextDir;
                  found = true;
                  break;
                }
              }
              if (!found) break;
              count++;
            } while ((cx !== startX || cy !== startY) && count < 10000);

            if (contour.length > 50) {
              rawContours.push(contour);
            }
          }
        }
      }
    }

    function smoothContour(pts, windowSize = 4) {
      const smoothed = [];
      const N = pts.length;
      for (let i = 0; i < N; i++) {
        let sx = 0, sy = 0;
        for (let j = -windowSize; j <= windowSize; j++) {
          const idx = (i + j + N) % N;
          sx += pts[idx][0];
          sy += pts[idx][1];
        }
        smoothed.push([sx / (windowSize * 2 + 1), sy / (windowSize * 2 + 1)]);
      }
      return smoothed;
    }

    function catmullRomToCubic(p0, p1, p2, p3) {
      return [
        p1[0] + (p2[0] - p0[0]) / 6,
        p1[1] + (p2[1] - p0[1]) / 6,
        p2[0] - (p3[0] - p1[0]) / 6,
        p2[1] - (p3[1] - p1[1]) / 6,
        p2[0],
        p2[1],
      ];
    }

    const pathStrings = rawContours.map(c => {
      const step = Math.max(2, Math.floor(c.length / 50));
      const sub = [];
      for (let i = 0; i < c.length; i += step) sub.push(c[i]);
      const smoothed = smoothContour(sub, 2);
      const N = smoothed.length;
      let d = `M ${smoothed[0][0].toFixed(2)} ${smoothed[0][1].toFixed(2)}`;
      for (let i = 0; i < N; i++) {
        const p0 = smoothed[(i - 1 + N) % N];
        const p1 = smoothed[i];
        const p2 = smoothed[(i + 1) % N];
        const p3 = smoothed[(i + 2) % N];
        const [cp1x, cp1y, cp2x, cp2y, endx, endy] = catmullRomToCubic(p0, p1, p2, p3);
        d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${endx.toFixed(2)} ${endy.toFixed(2)}`;
      }
      d += ' Z';
      return d;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><path fill="currentColor" fill-rule="evenodd" d="${pathStrings.join(' ')}"/></svg>`;
    return svg;
  });

  fs.writeFileSync('C:/Users/GC/Desktop/laava-app/public/logo.svg', svgOutput, 'utf8');
  console.log('Successfully wrote public/logo.svg! Length:', svgOutput.length);
  await browser.close();
})();
