/**
 * Text helpers for diagram layout: science formatting (H2O -> H₂O, x^2 -> x²),
 * width estimates for the card's handwriting font, and word wrapping. Widths
 * are estimates calibrated against the real font; layouts add padding so a
 * few percent of error never causes overlap.
 */

import { plainMath } from '../../components/chat/plainMath';

export const FONT = {
  title: 26,
  heading: 21,
  label: 18,
  note: 15,
  lineHeight: 1.3,
} as const;

const SUB: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉' };
const SUB_LETTER: Record<string, string> = { a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' };
const SUP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '−': '⁻', n: 'ⁿ', i: 'ⁱ', x: 'ˣ', '(': '⁽', ')': '⁾',
};

/** A token that is plausibly a chemical formula: element symbols, digits, brackets, optional charge. */
const FORMULA = /^(?:\(?[A-Z][a-z]?\d*\)?\d*)+[+−-]?$/;

/**
 * Formats a label for display:
 *   - `^` superscripts: x^2 -> x², e^-x -> e⁻ˣ, x^(n+1) -> x⁽ⁿ⁺¹⁾ (only characters with superscript forms)
 *   - digits inside chemical formulas become subscripts: H2O -> H₂O, (CH3CO)2O -> (CH₃CO)₂O
 *   - a trailing + or - on a formula becomes a charge: H3O+ -> H₃O⁺
 */
export function formatScience(raw: string): string {
  // Models write LaTeX in spite of being asked not to (\le, \in W \times W, \text{...}): it becomes the signs themselves.
  const input = plainMath(raw);
  // A one- or two-letter symbol with a short subscript: v_x -> vₓ, a_0 -> a₀; where Unicode has no
  // subscript form (y, g) the underscore is dropped, as it would be in handwriting: v_y -> vy.
  const withSub = input.replace(/(?<![A-Za-z])([A-Za-z]{1,2})_(\{[^}]*\}|[0-9a-z]{1,3})(?![A-Za-z0-9_])/g, (_whole, base: string, sub: string) => {
    const mapped = [...sub.replace(/[{}]/g, '')].map((c) => SUB_LETTER[c] ?? SUB[c]);
    return base + (mapped.length && mapped.every(Boolean) ? mapped.join('') : sub.replace(/[{}]/g, ''));
  });
  const withSup = withSub.replace(/\^(\([^)]*\)|[-−+]?[0-9a-z]+)/g, (whole, exp: string) => {
    const mapped = [...exp].map((c) => SUP[c]);
    return mapped.every(Boolean) ? mapped.join('') : whole;
  });
  // Multiplication between operands reads as a dot: 2*x -> 2·x, n * x -> n · x.
  const withDot = withSup.replace(/([\w)²³⁾])\s*\*\s*(?=[\w(])/g, '$1·');
  return withDot
    .split(/(\s+|[·,;:→=])/)
    .map((token) => {
      if (!/\d/.test(token) || !FORMULA.test(token) || !/[A-Z]/.test(token)) return token;
      const charge = /[+−-]$/.test(token) && /[A-Za-z)\d]/.test(token.slice(-2, -1)) ? token.slice(-1) : '';
      const body = charge ? token.slice(0, -1) : token;
      return body.replace(/\d/g, (d) => SUB[d]) + (charge ? SUP[charge] : '');
    })
    .join('');
}

/** Width of one character in em for the card font (Patrick Hand), measured in the browser. */
function charEm(c: string): number {
  if (/[ilj.,:;'|!·]/.test(c)) return 0.24;
  if (c === ' ') return 0.26;
  if (/[mwMW]/.test(c)) return 0.72;
  if (/[A-Z]/.test(c)) return 0.56;
  if (/[0-9]/.test(c)) return 0.48;
  if (/[₀-₉⁰-⁹⁺⁻ⁿⁱˣₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ]/.test(c)) return 0.34;
  if (/[→⇌≈±×÷∑∫√∞≤≥]/.test(c)) return 0.7;
  return 0.46;
}

/**
 * Calibrated against canvas measureText for 16px Patrick Hand in Edge: the
 * per-character table alone ran 5-25% wide; this factor leaves it 0-10% wide,
 * so estimates still never undershoot.
 */
const CALIBRATION = 0.9;

export function textWidth(text: string, px: number, bold = false): number {
  let em = 0;
  for (const c of text) em += charEm(c);
  return em * px * CALIBRATION * (bold ? 1.06 : 1);
}

/** Greedy word wrap to a maximum width; a single over-long word is kept on its own line. */
export function wrap(text: string, px: number, maxWidth: number, maxLines = 3): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, px) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/[.,;:]?$/, '')}…`;
    return kept;
  }
  return lines;
}

export const lineHeight = (px: number) => Math.round(px * FONT.lineHeight);
