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
  mid: '|', vert: '|', neg: '¬', lnot: '¬', land: '∧', wedge: '∧', lor: '∨', vee: '∨', Leftrightarrow: '⇔', Leftarrow: '⇐', impliedby: '⇐',
  gets: '←', mapsto: '↦', ni: '∋', subseteq: '⊆', supset: '⊃', supseteq: '⊇', setminus: '∖', emptyset: '∅', varnothing: '∅',
  therefore: '∴', because: '∵', perp: '⊥', parallel: '∥', angle: '∠', triangle: '△', leqslant: '≤', geqslant: '≥', ll: '≪', gg: '≫',
  cong: '≅', simeq: '≃', ast: '∗', star: '⋆', bullet: '•', prime: '′', hbar: 'ℏ', ell: 'ℓ', aleph: 'ℵ',
};
/** Blackboard letters (\mathbb{R} -> ℝ); any other letter stays as it is. */
const DOUBLE: Record<string, string> = { N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ', P: 'ℙ' };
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
      .replace(new RegExp(`\\\\mathbb\\s*${ARG}`, 'g'), (_m, a: string) => [...a].map((c) => DOUBLE[c] ?? c).join(''))
      .replace(new RegExp(`\\\\(?:text|mathrm|mathbf|mathit|mathsf|mathcal|operatorname|textbf|textit|boldsymbol)\\s*${ARG}`, 'g'), '$1')
      .replace(new RegExp(`\\^\\s*${ARG}`, 'g'), (_m, a: string) => script(a, SUP, '^'))
      .replace(new RegExp(`_\\s*${ARG}`, 'g'), (_m, a: string) => script(a, SUB, '_'));
    if (s === before) break;
  }

  return s
    .replace(/\\left|\\right|\\big|\\Big|\\displaystyle/g, '')
    // \not before a relation strikes it through: \not\le -> ≰, \not\in -> ∉, \not R -> R̸ (one sign where Unicode has one).
    .replace(/\\not(?![a-zA-Z])\s*(\\[a-zA-Z]+|[^\s\\])/g, (_m, what: string) => `${what.startsWith('\\') ? (SYMBOLS[what.slice(1)] ?? what.slice(1)) : what}̸`)
    .replace(/\\([{}|%&#_$])/g, '$1')
    .replace(/\\lim\b/g, 'lim')
    .replace(/\\(?:sin|cos|tan|log|ln|exp|max|min)\b/g, (m) => m.slice(1))
    .replace(/\\([a-zA-Z]+)/g, (_m, name: string) => SYMBOLS[name] ?? name)
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\^([0-9a-z+\-])/g, (_m, c: string) => SUP[c] ?? `^${c}`)
    .replace(/_([0-9])/g, (_m, c: string) => SUB[c])
    .replace(/[ \t]{2,}/g, ' ')
    .normalize('NFC');
}
