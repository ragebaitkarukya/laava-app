/**
 * Converts the LaTeX that chat models emit despite being asked not to
 * ($\frac{a}{b}$, \lim_{h \to 0}, x^{2}) into readable Unicode text, since the
 * chat renders plain text. Unknown commands lose their backslash rather than
 * leaking markup.
 */

const SYMBOLS: Record<string, string> = {
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', implies: '⇒',
  leftrightarrow: '↔', iff: '⇔', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼', propto: '∝',
  infty: '∞', int: '∫', iint: '∬', oint: '∮', sum: '∑', prod: '∏', partial: '∂', nabla: '∇', in: '∈', notin: '∉', subset: '⊂',
  cup: '∪', cap: '∩', forall: '∀', exists: '∃', degree: '°', circ: '°', ldots: '…', cdots: '⋯', dots: '…', quad: '  ', qquad: '   ',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', lambda: 'λ', mu: 'μ',
  nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};
const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ', x: 'ˣ', T: 'ᵀ' };
const SUB: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', i: 'ᵢ', j: 'ⱼ', n: 'ₙ', x: 'ₓ' };

const script = (text: string, map: Record<string, string>, marker: string) => {
  const chars = [...text];
  return chars.every((c) => map[c]) ? chars.map((c) => map[c]).join('') : `${marker}(${text})`;
};
const group = (s: string) => (s.length > 1 && /[\s+\-*/=]/.test(s) ? `(${s})` : s);
/** Innermost {...} group: no braces inside. */
const ARG = '\\{([^{}]*)\\}';

export function plainMath(input: string): string {
  if (!/[\\$]/.test(input)) return input;
  let s = input
    .replace(/\$\$([\s\S]+?)\$\$/g, '$1')
    .replace(/\\\[([\s\S]+?)\\\]/g, '$1')
    .replace(/\\\(([\s\S]+?)\\\)/g, '$1')
    .replace(/\$([^$\n]+?)\$/g, '$1');

  // Resolve from the innermost groups outward.
  for (let pass = 0; pass < 6; pass++) {
    const before = s;
    s = s
      .replace(new RegExp(`\\\\[dt]?frac\\s*${ARG}\\s*${ARG}`, 'g'), (_m, a: string, b: string) => `${group(a)}/${group(b)}`)
      .replace(new RegExp(`\\\\sqrt\\s*\\[([^\\]]+)\\]\\s*${ARG}`, 'g'), (_m, n: string, a: string) => `${script(n, SUP, '^')}√${group(a)}`)
      .replace(new RegExp(`\\\\sqrt\\s*${ARG}`, 'g'), (_m, a: string) => `√${group(a)}`)
      .replace(new RegExp(`\\\\(?:text|mathrm|mathbf|mathit|operatorname|textbf|boldsymbol)\\s*${ARG}`, 'g'), '$1')
      .replace(new RegExp(`\\^\\s*${ARG}`, 'g'), (_m, a: string) => script(a, SUP, '^'))
      .replace(new RegExp(`_\\s*${ARG}`, 'g'), (_m, a: string) => script(a, SUB, '_'));
    if (s === before) break;
  }

  return s
    .replace(/\\left|\\right|\\big|\\Big|\\displaystyle/g, '')
    .replace(/\\lim\b/g, 'lim')
    .replace(/\\(?:sin|cos|tan|log|ln|exp|max|min)\b/g, (m) => m.slice(1))
    .replace(/\\([a-zA-Z]+)/g, (_m, name: string) => SYMBOLS[name] ?? name)
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\^([0-9a-z+\-])/g, (_m, c: string) => SUP[c] ?? `^${c}`)
    .replace(/_([0-9])/g, (_m, c: string) => SUB[c])
    .replace(/[ \t]{2,}/g, ' ');
}
