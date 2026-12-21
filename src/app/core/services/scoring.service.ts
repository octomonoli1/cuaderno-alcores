import { Injectable } from '@angular/core';
import { Correction, CriterionEvaluation, EvaluationType, RubricLevel } from '../../models';
import { isValidScoreInRange } from '../utils/number.utils';
import { findRubricLevelByScore } from '../utils/rubric.utils';

export const CHECKLIST_YES_SCORE = 10;
export const CHECKLIST_NO_SCORE = 0;

export interface ScoreResult {
  score: number | null;
  evaluatedCount: number;
  totalCount: number;
  pendingCount: number;
  isComplete: boolean;
  isProvisional: boolean;
}

@Injectable({ providedIn: 'root' })
export class ScoringService {
  calculateChecklistCriterionScore(value: boolean | null): number | null {
    if (value === null) {
      return null;
    }
    return value ? CHECKLIST_YES_SCORE : CHECKLIST_NO_SCORE;
  }

  calculateRubricCriterionScore(
    score: number | null,
    availableLevels: readonly RubricLevel[],
  ): number | null {
    if (score === null) {
      return null;
    }

    if (!isValidScoreInRange(score)) {
      throw new Error(`La puntuación de rúbrica (${score}) debe estar comprendida entre 0 y 10.`);
    }

    const matchingLevel = findRubricLevelByScore(availableLevels, score);
    if (!matchingLevel) {
      throw new Error(`La puntuación ${score} no corresponde a ningún nivel de rúbrica disponible.`);
    }

    return matchingLevel.score;
  }

  /**
   * Returns a new CriterionEvaluation with a checklist value, clearing any
   * rubric fields without mutating the original object.
   */
  setChecklistValue(
    evaluation: CriterionEvaluation,
    value: boolean | null,
  ): CriterionEvaluation {
    return {
      criterionId: evaluation.criterionId,
      order: evaluation.order,
      descriptionSnapshot: evaluation.descriptionSnapshot,
      ...(evaluation.notesSnapshot !== undefined ? { notesSnapshot: evaluation.notesSnapshot } : {}),
      checklistValue: value,
      rubricScore: null,
    };
  }

  /**
   * Returns a new CriterionEvaluation with a validated rubric score and its
   * label snapshot, clearing checklist fields without mutating the input.
   */
  setRubricValue(
    evaluation: CriterionEvaluation,
    score: number | null,
    availableLevels: readonly RubricLevel[],
  ): CriterionEvaluation {
    const base: CriterionEvaluation = {
      criterionId: evaluation.criterionId,
      order: evaluation.order,
      descriptionSnapshot: evaluation.descriptionSnapshot,
      ...(evaluation.notesSnapshot !== undefined ? { notesSnapshot: evaluation.notesSnapshot } : {}),
      checklistValue: null,
      rubricScore: null,
    };

    if (score === null) {
      return base;
    }

    const validatedScore = this.calculateRubricCriterionScore(score, availableLevels);
    if (validatedScore === null) {
      return base;
    }
    const matchingLevel = findRubricLevelByScore(availableLevels, validatedScore);

    return {
      ...base,
      rubricScore: validatedScore,
      rubricLabelSnapshot: matchingLevel?.label,
    };
  }

  /**
   * Validates that an evaluation matches the task instrument and returns its
   * numeric score (or null when pending). Never confuses 0 with null.
   */
  resolveCriterionScore(
    evaluation: CriterionEvaluation,
    evaluationType: EvaluationType,
    rubricLevels?: readonly RubricLevel[],
  ): number | null {
    if (evaluationType === 'checklist') {
      if (evaluation.rubricScore !== null || evaluation.rubricLabelSnapshot !== undefined) {
        throw new Error(
          `El criterio «${evaluation.descriptionSnapshot}» no puede mezclar valoraciones de rúbrica en una lista de cotejo.`,
        );
      }
      return this.calculateChecklistCriterionScore(evaluation.checklistValue);
    }

    if (evaluation.checklistValue !== null) {
      throw new Error(
        `El criterio «${evaluation.descriptionSnapshot}» no puede mezclar valoraciones de lista de cotejo en una rúbrica.`,
      );
    }

    if (evaluation.rubricScore === null) {
      if (evaluation.rubricLabelSnapshot !== undefined) {
        throw new Error(
          `El criterio «${evaluation.descriptionSnapshot}» tiene una etiqueta de rúbrica sin puntuación asignada.`,
        );
      }
      return null;
    }

    if (!rubricLevels || rubricLevels.length === 0) {
      throw new Error('Se requieren los niveles de rúbrica para valorar criterios de tipo rúbrica.');
    }

    return this.calculateRubricCriterionScore(evaluation.rubricScore, rubricLevels);
  }

  /**
   * Derives the arithmetic mean across evaluated criteria with full internal
   * precision (DP-19). Pending criteria (null) are excluded and never count as 0.
   * Never mutates input evaluations.
   */
  calculateScore(
    evaluations: readonly CriterionEvaluation[],
    evaluationType: EvaluationType,
    rubricLevels?: readonly RubricLevel[],
  ): ScoreResult {
    let sum = 0;
    let evaluatedCount = 0;

    for (const evaluation of evaluations) {
      const value = this.resolveCriterionScore(evaluation, evaluationType, rubricLevels);
      if (value !== null) {
        sum += value;
        evaluatedCount++;
      }
    }

    const totalCount = evaluations.length;
    const pendingCount = totalCount - evaluatedCount;
    const score = evaluatedCount > 0 ? sum / evaluatedCount : null;

    return {
      score,
      evaluatedCount,
      totalCount,
      pendingCount,
      isComplete: totalCount > 0 && pendingCount === 0,
      isProvisional: evaluatedCount > 0 && pendingCount > 0,
    };
  }

  /**
   * Derives the score of a Correction strictly from its stored evaluations and
   * snapshots (DP-04, DP-08, DP-19). Does not persist or attach finalScore.
   */
  calculateCorrectionScore(correction: Correction): ScoreResult {
    if (correction.taskSnapshot.evaluationType === 'rubric') {
      return this.calculateScore(
        correction.evaluations,
        'rubric',
        correction.rubricLevelsSnapshot,
      );
    }
    return this.calculateScore(correction.evaluations, 'checklist');
  }
}
