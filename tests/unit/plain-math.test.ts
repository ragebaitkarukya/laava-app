import { describe, it, expect } from 'vitest';
import { plainMath } from '../../src/components/chat/plainMath.ts';

describe('plainMath', () => {
  it.each([
    ['The derivative of $x^2$ is $2x$.', 'The derivative of x² is 2x.'],
    ["$f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}$", "f'(x) = lim_(h → 0) (f(x+h) - f(x))/h"],
    ['$2 \\cdot x^{2-1} = 2x$', '2 · x²⁻¹ = 2x'],
    ['\\(a^2 + b^2 = c^2\\)', 'a² + b² = c²'],
    ['$\\sqrt{x}$ and $\\sqrt{a + b}$', '√x and √(a + b)'],
    ['$\\Delta E = mc^2$', 'Δ E = mc²'],
    ['$v_0 + a t$', 'v₀ + a t'],
    ['$\\text{speed} = \\frac{d}{t}$', 'speed = d/t'],
    ['$x \\leq 3$, $y \\neq 0$, $\\pi \\approx 3.14$', 'x ≤ 3, y ≠ 0, π ≈ 3.14'],
  ])('%s', (input, output) => {
    expect(plainMath(input)).toBe(output);
  });

  // The lines of a proof the slip pad showed as raw LaTeX (owner, 2026-11-13).
  it.each([
    ['R = \\{(x,y) \\in W \\times W \\mid x \\le y^2\\}', 'R = {(x,y) ∈ W × W | x ≤ y²}'],
    ['x \\le x^2 \\quad \\forall x \\in W', 'x ≤ x² ∀ x ∈ W'],
    ['1 R 3 \\implies 1 \\le 3^2 \\text{ (True)}, \\text{ but } 3 \\not\\le 1^2 \\implies 3 \\not R 1', '1 R 3 ⇒ 1 ≤ 3² (True), but 3 ≰ 1² ⇒ 3 R̸ 1'],
    ['5 R 3 \\text{ and } 3 R 2, \\text{ but } 5 \\not\\le 2^2 \\implies 5 \\not R 2', '5 R 3 and 3 R 2, but 5 ≰ 2² ⇒ 5 R̸ 2'],
    ['x \\in \\mathbb{R}, \\; y \\notin \\mathbb{N}', 'x ∈ ℝ, y ∉ ℕ'],
  ])('a proof line: %s', (input, output) => {
    expect(plainMath(input)).toBe(output);
  });

  it('leaves ordinary text and prices alone', () => {
    expect(plainMath('It costs 5 dollars, not $5.')).toBe('It costs 5 dollars, not $5.');
    expect(plainMath('No maths here.')).toBe('No maths here.');
  });
});
