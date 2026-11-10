import { describe, it, expect } from 'vitest';
import { formatTeachingNumber, formatTeachingLabel } from '../../src/lib/drawing-engine/format.ts';

describe('SlipPad 2D: Geometry & Teaching Number Formatter', () => {
  it('formats exact integers as clean integers without decimals', () => {
    const resA = formatTeachingLabel('a', 3);
    const resB = formatTeachingLabel('b', 4);
    const resC = formatTeachingLabel('c', 5);

    expect(resA.fullLabel).toBe('a = 3');
    expect(resB.fullLabel).toBe('b = 4');
    expect(resC.fullLabel).toBe('c = 5');
    expect(resC.isApproximate).toBe(false);
  });

  it('formats terminating decimals cleanly', () => {
    const resA = formatTeachingLabel('a', 2.7);
    const resB = formatTeachingLabel('b', 4.3);
    const resSmall = formatTeachingLabel('b', 1.2);

    expect(resA.fullLabel).toBe('a = 2.7');
    expect(resB.fullLabel).toBe('b = 4.3');
    expect(resSmall.fullLabel).toBe('b = 1.2');
    expect(resSmall.isApproximate).toBe(false);
  });

  it('formats irrational and long floating numbers as "c ≈ X.XX" with 2 decimals', () => {
    const hyp1 = Math.hypot(2.7, 4.3); // 5.0774009...
    const resHyp1 = formatTeachingLabel('c', hyp1);
    expect(resHyp1.fullLabel).toBe('c ≈ 5.08');
    expect(resHyp1.isApproximate).toBe(true);

    const hyp2 = Math.hypot(5.0, 1.2); // 5.14198...
    const resHyp2 = formatTeachingLabel('c', hyp2);
    expect(resHyp2.fullLabel).toBe('c ≈ 5.14');
    expect(resHyp2.isApproximate).toBe(true);

    const hyp3 = Math.hypot(1.0, 20.0); // 20.02498...
    const resHyp3 = formatTeachingLabel('c', hyp3);
    expect(resHyp3.fullLabel).toBe('c ≈ 20.02');
    expect(resHyp3.isApproximate).toBe(true);

    // Verify it NEVER produces 4-digit trailing zero strings like "5.0000"
    expect(resHyp1.fullLabel).not.toContain('5.0000');
    expect(resHyp2.fullLabel).not.toContain('5.0000');
  });

  it('verifies Pythagorean theorem identity double precision (< 1e-12) mathematically', () => {
    const testCases = [
      { a: 3, b: 4 },
      { a: 2.7, b: 4.3 },
      { a: 5, b: 1.2 },
      { a: 10, b: 12 },
      { a: 0.5, b: 0.3 },
      { a: 1, b: 20 },
    ];

    for (const { a, b } of testCases) {
      const c = Math.hypot(a, b);
      const innerArea = c * c;
      const fourTrianglesArea = 4 * (0.5 * a * b);
      const outerArea = (a + b) * (a + b);

      const identityDiff = Math.abs((innerArea + fourTrianglesArea) - outerArea);
      expect(identityDiff).toBeLessThan(1e-12);
    }
  });
});
