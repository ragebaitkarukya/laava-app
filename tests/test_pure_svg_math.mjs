import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

const tex = new TeX({ packages: ['base', 'ams'] });
const svg = new SVG({ fontCache: 'local' });
const html = mathjax.document('', { InputJax: tex, OutputJax: svg });

export function renderLatexToPureSvg(latexExpr, x = 0, y = 0, fontSize = 14) {
  const node = html.convert(latexExpr, { display: false });
  const svgOutput = adaptor.innerHTML(node);
  
  // Extract viewBox and dimensions
  const vbMatch = svgOutput.match(/viewBox="([0-9.-]+)\s+([0-9.-]+)\s+([0-9.-]+)\s+([0-9.-]+)"/);
  const wMatch = svgOutput.match(/width="([0-9.]+)ex"/);
  const hMatch = svgOutput.match(/height="([0-9.]+)ex"/);

  const exToPx = fontSize * 0.45;
  const w = wMatch ? parseFloat(wMatch[1]) * exToPx : 50;
  const h = hMatch ? parseFloat(hMatch[1]) * exToPx : 25;

  // Extract inner content without wrapper svg tag
  const innerContent = svgOutput.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');

  const gElement = `
    <g transform="translate(${x}, ${y - h * 0.7}) scale(${fontSize / 1000})">
      ${innerContent}
    </g>
  `.trim();

  return {
    svgSnippet: gElement,
    w,
    h,
    containsForeignObject: svgOutput.includes('foreignObject'),
    containsHtml: /<div|<span/i.test(svgOutput)
  };
}

const testExpr = '\\frac{1}{\\sqrt{2\\pi \\sigma^2}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}';
const res = renderLatexToPureSvg(testExpr, 100, 100, 16);
console.log('Testing Complex LaTeX to Pure SVG:', testExpr);
console.log('Contains foreignObject:', res.containsForeignObject);
console.log('Contains HTML:', res.containsHtml);
console.log('Snippet length:', res.svgSnippet.length);
