/**
 * Laava Hybrid Math Router (Decision 3 & Item 8)
 * 
 * - Simple expressions (variables, single powers, simple equations):
 *   Routed to authentic cursive/print handwriting with Unicode conversion and stroke animation.
 * - Complex expressions (fractions, integrals, matrices, nested roots, summations):
 *   Routed to pure SVG vector paths (zero HTML, zero foreignObject) so it rasterizes reliably
 *   in canvas snapshots, Layer B vision analysis, and exports without headless security drops.
 */

import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const tex = new TeX({ packages: ['base', 'ams'] });
const svg = new SVG({ fontCache: 'local' });
const mathDoc = mathjax.document('', { InputJax: tex, OutputJax: svg });

export interface MathRenderResult {
  isComplex: boolean;
  htmlOrText: string;
  unicodeText: string;
  approxWidth: number;
  approxHeight: number;
  pureSvgSnippet?: string; // Pure SVG <g> with vector paths (zero foreignObject, zero HTML)
}

// Map common LaTeX sub/superscripts to Unicode characters
const UNICODE_SUBS_SUPS: Record<string, string> = {
  '^0': '⁰', '^1': '¹', '^2': '²', '^3': '³', '^4': '⁴', '^5': '⁵', '^6': '⁶', '^7': '⁷', '^8': '⁸', '^9': '⁹',
  '^T': 'ᵀ', '^+': '⁺', '^-': '⁻',
  '_0': '₀', '_1': '₁', '_2': '₂', '_3': '₃', '_4': '₄', '_5': '₅', '_6': '₆', '_7': '₇', '_8': '₈', '_9': '₉',
  '_k': 'ₖ', '_m': 'ₘ', '_n': 'ₙ', '_i': 'ᵢ', '_j': 'ⱼ',
  '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\Delta': 'Δ',
  '\\theta': 'θ', '\\lambda': 'λ', '\\pi': 'π', '\\sigma': 'σ', '\\Sigma': '∑',
  '\\int': '∫', '\\sqrt': '√', '\\leq': '≤', '\\geq': '≥', '\\neq': '≠',
  '\\times': '×', '\\cdot': '·', '\\pm': '±', '\\to': '→', '\\infty': '∞'
};

/**
 * Detects if a mathematical expression contains nested or 2D structural math
 * requiring full 2D typeset layout.
 */
export function isComplexMath(expr: string): boolean {
  if (!expr || typeof expr !== 'string') return false;
  
  const complexPatterns = [
    /\\frac\{/,
    /\\dfrac\{/,
    /\\int\b/,
    /\\sum\b/,
    /\\prod\b/,
    /\\sqrt\[/,
    /\\begin\{(?:pmatrix|matrix|bmatrix|cases)\}/,
    /\\left[([{]/,
    /\\over\b/
  ];

  return complexPatterns.some(pattern => pattern.test(expr));
}

/**
 * Converts LaTeX formula to pure SVG paths (no HTML, no foreignObject)
 */
export function renderLatexToPureSvg(latexExpr: string, x = 0, y = 0, fontSize = 14): {
  svgSnippet: string;
  w: number;
  h: number;
  containsForeignObject: boolean;
  containsHtml: boolean;
} {
  const node = mathDoc.convert(latexExpr, { display: false });
  const rawSvg = adaptor.innerHTML(node);

  const wMatch = rawSvg.match(/width="([0-9.]+)ex"/);
  const hMatch = rawSvg.match(/height="([0-9.]+)ex"/);
  const exToPx = fontSize * 0.45;
  const w = wMatch ? parseFloat(wMatch[1]) * exToPx : 40;
  const h = hMatch ? parseFloat(hMatch[1]) * exToPx : 20;

  const innerContent = rawSvg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const svgSnippet = `
    <g transform="translate(${x}, ${y - h * 0.7}) scale(${fontSize / 1000})">
      ${innerContent}
    </g>
  `.trim();

  return {
    svgSnippet,
    w,
    h,
    containsForeignObject: rawSvg.includes('foreignObject'),
    containsHtml: /<div|<span/i.test(rawSvg),
  };
}

/**
 * Converts a LaTeX formula into clean Unicode text for simple stroke handwriting
 */
export function latexToUnicode(expr: string): string {
  let res = expr;

  // Replace recognized LaTeX macros
  for (const [tex, uni] of Object.entries(UNICODE_SUBS_SUPS)) {
    res = res.split(tex).join(uni);
  }

  // Clean remaining braces and backslashes for simple cases: e.g. a^{2} -> a²
  res = res
    .replace(/\^\{([0-9T+-]+)\}/g, (_, p1) => p1.split('').map((c: string) => UNICODE_SUBS_SUPS['^' + c] || c).join(''))
    .replace(/_\{([0-9kmnij]+)\}/g, (_, p1) => p1.split('').map((c: string) => UNICODE_SUBS_SUPS['_' + c] || c).join(''))
    .replace(/\\mathrm\{([^}]+)\}/g, '$1')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/[{}]/g, '');

  return res.trim();
}

/**
 * Routes any mathematical label according to Decision 3 & Item 8
 */
export function routeMathExpression(expr: string, fontSize: number = 14): MathRenderResult {
  const complex = isComplexMath(expr);

  if (complex) {
    try {
      const pureSvg = renderLatexToPureSvg(expr, 0, 0, fontSize);

      return {
        isComplex: true,
        htmlOrText: pureSvg.svgSnippet,
        pureSvgSnippet: pureSvg.svgSnippet,
        unicodeText: latexToUnicode(expr),
        approxWidth: pureSvg.w,
        approxHeight: pureSvg.h,
      };
    } catch {
      // Fallback
    }
  }

  const unicode = latexToUnicode(expr);
  return {
    isComplex: false,
    htmlOrText: unicode,
    unicodeText: unicode,
    approxWidth: unicode.length * fontSize * 0.62,
    approxHeight: fontSize * 1.2,
  };
}
