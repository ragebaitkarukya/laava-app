/**
 * Laava Hybrid Math Router (Decision 3)
 * 
 * - Simple expressions (variables, single powers, simple equations):
 *   Routed to authentic cursive/print handwriting with Unicode conversion and stroke animation.
 * - Complex expressions (fractions, integrals, matrices, nested roots, summations):
 *   Routed to KaTeX HTML/SVG math rendering with clean fade-in reveal.
 */

import katex from 'katex';

export interface MathRenderResult {
  isComplex: boolean;
  htmlOrText: string;
  unicodeText: string;
  approxWidth: number;
  approxHeight: number;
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
 * requiring full KaTeX typeset layout.
 */
export function isComplexMath(expr: string): boolean {
  if (!expr || typeof expr !== 'string') return false;
  
  // Patterns requiring full 2D KaTeX typography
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
 * Routes any mathematical label according to Decision 3
 */
export function routeMathExpression(expr: string, fontSize: number = 14): MathRenderResult {
  const complex = isComplexMath(expr);

  if (complex) {
    try {
      const renderedHtml = katex.renderToString(expr, {
        displayMode: false,
        throwOnError: false,
        output: 'html'
      });

      // Approximate dimensions for complex math block
      const charCount = expr.replace(/\\[a-zA-Z]+/g, 'X').length;
      const approxWidth = Math.max(40, charCount * fontSize * 0.75);
      const approxHeight = fontSize * 2.2; // Fractions and sums are taller

      return {
        isComplex: true,
        htmlOrText: renderedHtml,
        unicodeText: latexToUnicode(expr),
        approxWidth,
        approxHeight
      };
    } catch {
      // Fallback to unicode
    }
  }

  const unicode = latexToUnicode(expr);
  return {
    isComplex: false,
    htmlOrText: unicode,
    unicodeText: unicode,
    approxWidth: unicode.length * fontSize * 0.62,
    approxHeight: fontSize * 1.2
  };
}
