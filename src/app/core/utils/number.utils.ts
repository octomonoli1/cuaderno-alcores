export const DEFAULT_NULL_SCORE_LABEL = 'Sin valorar';

const spanishScoreFormatter = new Intl.NumberFormat('es-ES', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
});

export function isValidScoreInRange(score: number): boolean {
  return typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 10;
}

/**
 * Formats a numeric score in [0, 10] with exactly two decimals and Spanish
 * decimal comma (e.g. `7,50`). Does not modify or round internal values.
 */
export function formatScore(
  score: number | null,
  nullLabel: string = DEFAULT_NULL_SCORE_LABEL,
): string {
  if (score === null || !Number.isFinite(score)) {
    return nullLabel;
  }
  const normalized = Object.is(score, -0) ? 0 : score;
  return spanishScoreFormatter.format(normalized);
}
