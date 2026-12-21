import { RubricLevel } from '../../models';
import { normalizeForComparison, normalizeWhitespace } from './normalize.utils';
import { isValidScoreInRange } from './number.utils';

export const MIN_RUBRIC_LEVELS = 2;

export type RubricValidationResult =
  | {
      valid: true;
      normalizedLevels: RubricLevel[];
    }
  | {
      valid: false;
      errors: string[];
    };

export function cloneRubricLevels(levels: readonly RubricLevel[]): RubricLevel[] {
  return levels.map((level) => ({
    score: level.score,
    label: level.label,
    ...(level.description !== undefined ? { description: level.description } : {}),
  }));
}

export function findRubricLevelByScore(
  levels: readonly RubricLevel[],
  score: number,
): RubricLevel | undefined {
  return levels.find((level) => level.score === score);
}

/**
 * Validates configurable rubric levels without mutating the input array.
 * Checks minimum count, score range [0, 10], non-empty labels, and rejects
 * duplicate scores or duplicate labels (ignoring case, whitespace, and accents).
 */
export function validateRubricLevels(levels: readonly RubricLevel[]): RubricValidationResult {
  const errors: string[] = [];

  if (levels.length < MIN_RUBRIC_LEVELS) {
    errors.push(`La rúbrica debe tener al menos ${MIN_RUBRIC_LEVELS} niveles.`);
  }

  const seenScores = new Set<number>();
  const seenLabels = new Set<string>();
  const normalizedLevels: RubricLevel[] = [];

  levels.forEach((level, index) => {
    const position = index + 1;
    const label = normalizeWhitespace(level.label);
    const descriptionTrimmed = level.description?.trim();
    const score = level.score;

    let itemValid = true;

    if (!isValidScoreInRange(score)) {
      errors.push(`La puntuación del nivel ${position} debe ser un número entre 0 y 10.`);
      itemValid = false;
    } else if (seenScores.has(score)) {
      errors.push(`La puntuación ${score} está duplicada en la rúbrica.`);
      itemValid = false;
    } else {
      seenScores.add(score);
    }

    if (!label) {
      errors.push(`La etiqueta del nivel ${position} es obligatoria.`);
      itemValid = false;
    } else {
      const normalizedLabel = normalizeForComparison(label);
      if (seenLabels.has(normalizedLabel)) {
        errors.push(`La etiqueta «${label}» está duplicada en la rúbrica.`);
        itemValid = false;
      } else {
        seenLabels.add(normalizedLabel);
      }
    }

    if (itemValid) {
      const normalizedScore = Object.is(score, -0) ? 0 : score;
      normalizedLevels.push({
        score: normalizedScore,
        label,
        ...(descriptionTrimmed ? { description: descriptionTrimmed } : {}),
      });
    }
  });

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  normalizedLevels.sort((a, b) => a.score - b.score);
  return { valid: true, normalizedLevels };
}
