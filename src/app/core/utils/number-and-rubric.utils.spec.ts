import { TestBed } from '@angular/core/testing';
import { DEFAULT_RUBRIC_LEVELS, RubricLevel } from '../../models';
import { ScoreFormatPipe } from '../../shared/pipes/score-format.pipe';
import { DEFAULT_NULL_SCORE_LABEL, formatScore, isValidScoreInRange } from './number.utils';
import { cloneRubricLevels, validateRubricLevels } from './rubric.utils';

describe('Score formatting utilities and ScoreFormatPipe', () => {
  it('formats numeric scores with two decimals and Spanish decimal comma', () => {
    expect(formatScore(7.5)).toBe('7,50');
    expect(formatScore(0)).toBe('0,00');
    expect(formatScore(-0)).toBe('0,00');
    expect(formatScore(10)).toBe('10,00');
    expect(formatScore(10 / 3)).toBe('3,33');
    expect(formatScore(20 / 3)).toBe('6,67');
  });

  it('formats null and non-finite values with default and custom labels', () => {
    expect(DEFAULT_NULL_SCORE_LABEL).toBe('Sin valorar');
    expect(formatScore(null)).toBe('Sin valorar');
    expect(formatScore(Number.NaN)).toBe('Sin valorar');
    expect(formatScore(Number.POSITIVE_INFINITY)).toBe('Sin valorar');
    expect(formatScore(null, '—')).toBe('—');
    expect(formatScore(null, 'Sin valoraciones todavía')).toBe('Sin valoraciones todavía');
  });

  it('ScoreFormatPipe delegates to formatScore without altering numbers', () => {
    TestBed.configureTestingModule({});
    const pipe = new ScoreFormatPipe();

    expect(pipe.transform(6.6)).toBe('6,60');
    expect(pipe.transform(null)).toBe('Sin valorar');
    expect(pipe.transform(undefined)).toBe('Sin valorar');
    expect(pipe.transform(null, '—')).toBe('—');
  });

  it('validates score range [0, 10]', () => {
    expect(isValidScoreInRange(0)).toBe(true);
    expect(isValidScoreInRange(3.3)).toBe(true);
    expect(isValidScoreInRange(10)).toBe(true);
    expect(isValidScoreInRange(-0.01)).toBe(false);
    expect(isValidScoreInRange(10.01)).toBe(false);
    expect(isValidScoreInRange(Number.NaN)).toBe(false);
    expect(isValidScoreInRange(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('Rubric level validation utilities', () => {
  it('accepts DEFAULT_RUBRIC_LEVELS from settings.model.ts intact', () => {
    const result = validateRubricLevels(DEFAULT_RUBRIC_LEVELS);
    expect(result.valid).toBe(true);
    if (!result.valid) {
      return;
    }

    expect(result.normalizedLevels).toEqual([
      { score: 0, label: 'Mal o sin realizar' },
      { score: 3.3, label: 'Realizado con errores' },
      { score: 6.6, label: 'Correcto, pero mejorable' },
      { score: 10, label: 'Perfecto' },
    ]);
  });

  it('accepts valid custom rubric levels, normalizes whitespace, and sorts ascending', () => {
    const custom: RubricLevel[] = [
      { score: 10, label: '  Sobresaliente  ', description: '  Excelente ejecución  ' },
      { score: 0, label: 'Insuficiente', description: '   ' },
      { score: 5, label: 'Suficiente' },
    ];

    const result = validateRubricLevels(custom);
    expect(result.valid).toBe(true);
    if (!result.valid) {
      return;
    }

    expect(result.normalizedLevels).toEqual([
      { score: 0, label: 'Insuficiente' },
      { score: 5, label: 'Suficiente' },
      { score: 10, label: 'Sobresaliente', description: 'Excelente ejecución' },
    ]);
    // Input must not be mutated
    expect(custom[0].score).toBe(10);
  });

  it('rejects fewer than 2 levels, out-of-range scores, and empty labels', () => {
    const tooFew = validateRubricLevels([{ score: 10, label: 'Único' }]);
    expect(tooFew.valid).toBe(false);

    const outOfRange = validateRubricLevels([
      { score: -1, label: 'Negativo' },
      { score: 11, label: 'Mayor que 10' },
      { score: Number.NaN, label: 'No numérico' },
    ]);
    expect(outOfRange.valid).toBe(false);
    if (!outOfRange.valid) {
      expect(outOfRange.errors.length).toBeGreaterThanOrEqual(3);
    }

    const emptyLabel = validateRubricLevels([
      { score: 0, label: '   ' },
      { score: 10, label: 'Bien' },
    ]);
    expect(emptyLabel.valid).toBe(false);
    if (!emptyLabel.valid) {
      expect(emptyLabel.errors[0]).toContain('etiqueta');
    }
  });

  it('rejects duplicate scores and duplicate normalized labels', () => {
    const dupScore = validateRubricLevels([
      { score: 0, label: 'Bajo' },
      { score: 5, label: 'Medio' },
      { score: 5, label: 'También cinco' },
    ]);
    expect(dupScore.valid).toBe(false);
    if (!dupScore.valid) {
      expect(dupScore.errors[0]).toContain('duplicada');
    }

    const dupLabel = validateRubricLevels([
      { score: 0, label: 'Correcto' },
      { score: 10, label: '  corrécto  ' },
    ]);
    expect(dupLabel.valid).toBe(false);
    if (!dupLabel.valid) {
      expect(dupLabel.errors[0]).toContain('duplicada');
    }

    const negZeroDup = validateRubricLevels([
      { score: -0, label: 'Cero A' },
      { score: 0, label: 'Cero B' },
    ]);
    expect(negZeroDup.valid).toBe(false);
  });

  it('clones rubric levels independently without sharing references', () => {
    const cloned = cloneRubricLevels(DEFAULT_RUBRIC_LEVELS);
    cloned[0].label = 'Modificado';
    expect(DEFAULT_RUBRIC_LEVELS[0].label).toBe('Mal o sin realizar');
  });
});
