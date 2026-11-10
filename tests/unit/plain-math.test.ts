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

  it('leaves ordinary text and prices alone', () => {
    expect(plainMath('It costs 5 dollars, not $5.')).toBe('It costs 5 dollars, not $5.');
    expect(plainMath('No maths here.')).toBe('No maths here.');
  });
});
