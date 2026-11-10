/**
 * Laava SlipPad 2D: Teaching Number Formatter (Item 5)
 * 
 * Formats numbers for pedagogical clarity:
 * - Integers as exact integers ("3", "4", "5")
 * - Simple decimals with exact termination ("2.7", "4.3", "1.2")
 * - Irrational or long decimals as "c ≈ 5.08" (2 decimals with approximation sign)
 * - NEVER formats with trailing pseudo-precision like "5.0000".
 */

export interface FormattedTeachingNumber {
  formattedValue: string;
  isApproximate: boolean;
  operator: '=' | '≈';
  fullLabel: string;
}

export function formatTeachingNumber(value: number, variableName?: string): FormattedTeachingNumber {
  // Check if exactly integer (or within standard float epsilon of integer)
  if (Math.abs(value - Math.round(value)) < 1e-9) {
    const formattedValue = Math.round(value).toString();
    const operator = '=';
    return {
      formattedValue,
      isApproximate: false,
      operator,
      fullLabel: variableName ? `${variableName} ${operator} ${formattedValue}` : formattedValue,
    };
  }

  // Check if value terminates within 2 decimal places exactly (e.g. 2.7, 4.3, 1.25)
  const rounded2 = Math.round(value * 100) / 100;
  if (Math.abs(value - rounded2) < 1e-6) {
    const formattedValue = rounded2.toString();
    const operator = '=';
    return {
      formattedValue,
      isApproximate: false,
      operator,
      fullLabel: variableName ? `${variableName} ${operator} ${formattedValue}` : formattedValue,
    };
  }

  // Irrational or long floating point value: 2 decimal places with approx sign (≈)
  const formattedValue = rounded2.toFixed(2);
  const operator = '≈';
  return {
    formattedValue,
    isApproximate: true,
    operator,
    fullLabel: variableName ? `${variableName} ${operator} ${formattedValue}` : `≈ ${formattedValue}`,
  };
}

export function formatTeachingLabel(variableName: string, value: number): FormattedTeachingNumber {
  return formatTeachingNumber(value, variableName);
}
