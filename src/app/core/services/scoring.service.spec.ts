import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import {
  Correction,
  CriterionEvaluation,
  DEFAULT_RUBRIC_LEVELS,
  RubricLevel,
} from '../../models';
import { DB_NAME, DatabaseService, SettingsStorageService } from '../persistence';
import { formatScore } from '../utils/number.utils';
import { CHECKLIST_NO_SCORE, CHECKLIST_YES_SCORE, ScoringService } from './scoring.service';
import { SettingsService } from './settings.service';

function deleteTestDatabase(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Could not delete test database'));
    req.onblocked = () => resolve();
  });
}

function makeEvaluation(
  order: number,
  overrides: Partial<CriterionEvaluation> = {},
): CriterionEvaluation {
  return {
    criterionId: `crit-${order}`,
    order,
    descriptionSnapshot: `Criterio ${order}`,
    checklistValue: null,
    rubricScore: null,
    ...overrides,
  };
}

describe('ScoringService (pure calculation engine)', () => {
  const scoring = new ScoringService();

  it('evaluates checklist values (Sí = 10, No = 0, Pendiente = null)', () => {
    expect(CHECKLIST_YES_SCORE).toBe(10);
    expect(CHECKLIST_NO_SCORE).toBe(0);
    expect(scoring.calculateChecklistCriterionScore(true)).toBe(10);
    expect(scoring.calculateChecklistCriterionScore(false)).toBe(0);
    expect(scoring.calculateChecklistCriterionScore(null)).toBeNull();
  });

  it('returns null when there are no criteria or all criteria are pending', () => {
    expect(scoring.calculateScore([], 'checklist')).toEqual({
      score: null,
      evaluatedCount: 0,
      totalCount: 0,
      pendingCount: 0,
      isComplete: false,
      isProvisional: false,
    });

    const allPending = [makeEvaluation(1), makeEvaluation(2)];
    expect(scoring.calculateScore(allPending, 'checklist')).toEqual({
      score: null,
      evaluatedCount: 0,
      totalCount: 2,
      pendingCount: 2,
      isComplete: false,
      isProvisional: false,
    });
    expect(
      scoring.calculateScore(allPending, 'rubric', DEFAULT_RUBRIC_LEVELS).score,
    ).toBeNull();
  });

  it('computes checklist averages excluding pending criteria and handles zero/ten extremes', () => {
    const singleYes = [makeEvaluation(1, { checklistValue: true }), makeEvaluation(2)];
    expect(scoring.calculateScore(singleYes, 'checklist')).toEqual({
      score: 10,
      evaluatedCount: 1,
      totalCount: 2,
      pendingCount: 1,
      isComplete: false,
      isProvisional: true,
    });

    // Zero must NOT be confused with pending null
    const singleNo = [makeEvaluation(1, { checklistValue: false }), makeEvaluation(2)];
    expect(scoring.calculateScore(singleNo, 'checklist')).toEqual({
      score: 0,
      evaluatedCount: 1,
      totalCount: 2,
      pendingCount: 1,
      isComplete: false,
      isProvisional: true,
    });

    // 2 Sí + 1 No + 1 Pendiente => (10 + 10 + 0) / 3 = 6.666666... (full precision)
    const mixed = [
      makeEvaluation(1, { checklistValue: true }),
      makeEvaluation(2, { checklistValue: true }),
      makeEvaluation(3, { checklistValue: false }),
      makeEvaluation(4, { checklistValue: null }),
    ];
    const result = scoring.calculateScore(mixed, 'checklist');
    expect(result.score).toBeCloseTo(20 / 3, 12);
    expect(result.score).not.toBe(6.67);
    expect(formatScore(result.score)).toBe('6,67');
    expect(result.isComplete).toBe(false);
    expect(result.isProvisional).toBe(true);
  });

  it('updates checklist calculation on successive changes without mutating originals', () => {
    const original = makeEvaluation(1, { checklistValue: null });
    const asYes = scoring.setChecklistValue(original, true);
    const asNo = scoring.setChecklistValue(asYes, false);
    const backToPending = scoring.setChecklistValue(asNo, null);

    expect(original.checklistValue).toBeNull();
    expect(asYes.checklistValue).toBe(true);
    expect(asNo.checklistValue).toBe(false);
    expect(backToPending.checklistValue).toBeNull();

    expect(scoring.calculateScore([asYes], 'checklist').score).toBe(10);
    expect(scoring.calculateScore([asNo], 'checklist').score).toBe(0);
    expect(scoring.calculateScore([backToPending], 'checklist').score).toBeNull();
  });

  it('computes rubric scores with default and custom levels keeping full internal precision', () => {
    const eval1 = scoring.setRubricValue(makeEvaluation(1), 3.3, DEFAULT_RUBRIC_LEVELS);
    const eval2 = scoring.setRubricValue(makeEvaluation(2), 6.6, DEFAULT_RUBRIC_LEVELS);
    const eval3 = scoring.setRubricValue(makeEvaluation(3), 10, DEFAULT_RUBRIC_LEVELS);
    const pending = makeEvaluation(4);

    expect(eval1.rubricLabelSnapshot).toBe('Realizado con errores');
    expect(eval2.rubricLabelSnapshot).toBe('Correcto, pero mejorable');
    expect(eval3.rubricLabelSnapshot).toBe('Perfecto');

    const result = scoring.calculateScore(
      [eval1, eval2, eval3, pending],
      'rubric',
      DEFAULT_RUBRIC_LEVELS,
    );
    expect(result.score).toBeCloseTo((3.3 + 6.6 + 10) / 3, 12);
    expect(result.evaluatedCount).toBe(3);
    expect(result.pendingCount).toBe(1);
    expect(result.isProvisional).toBe(true);

    const zeroEval = scoring.setRubricValue(makeEvaluation(1), 0, DEFAULT_RUBRIC_LEVELS);
    expect(zeroEval.rubricScore).toBe(0);
    expect(zeroEval.rubricLabelSnapshot).toBe('Mal o sin realizar');
    expect(
      scoring.calculateScore([zeroEval, pending], 'rubric', DEFAULT_RUBRIC_LEVELS).score,
    ).toBe(0);

    // Custom rubric levels
    const customLevels: RubricLevel[] = [
      { score: 0, label: 'No entregado' },
      { score: 5, label: 'Aprobado básico' },
      { score: 10, label: 'Excelente' },
    ];
    const customEval = scoring.setRubricValue(makeEvaluation(1), 5, customLevels);
    expect(customEval.rubricLabelSnapshot).toBe('Aprobado básico');
    expect(scoring.calculateScore([customEval], 'rubric', customLevels).score).toBe(5);
  });

  it('rejects rubric scores outside [0, 10] or missing from available levels', () => {
    expect(() => scoring.setRubricValue(makeEvaluation(1), -1, DEFAULT_RUBRIC_LEVELS)).toThrow(
      'entre 0 y 10',
    );
    expect(() => scoring.setRubricValue(makeEvaluation(1), 10.5, DEFAULT_RUBRIC_LEVELS)).toThrow(
      'entre 0 y 10',
    );
    expect(() => scoring.setRubricValue(makeEvaluation(1), 5, DEFAULT_RUBRIC_LEVELS)).toThrow(
      'no corresponde a ningún nivel',
    );
  });

  it('rejects mixing checklist and rubric valuations or incoherent rubric snapshots', () => {
    const mixedInChecklist = makeEvaluation(1, { checklistValue: true, rubricScore: 10 });
    expect(() => scoring.calculateScore([mixedInChecklist], 'checklist')).toThrow('mezclar');

    const mixedInRubric = makeEvaluation(1, { checklistValue: false, rubricScore: 3.3 });
    expect(() =>
      scoring.calculateScore([mixedInRubric], 'rubric', DEFAULT_RUBRIC_LEVELS),
    ).toThrow('mezclar');

    const labelWithoutScore = makeEvaluation(1, {
      rubricScore: null,
      rubricLabelSnapshot: 'Perfecto',
    });
    expect(() =>
      scoring.calculateScore([labelWithoutScore], 'rubric', DEFAULT_RUBRIC_LEVELS),
    ).toThrow('sin puntuación');

    const missingLevels = makeEvaluation(1, { rubricScore: 10 });
    expect(() => scoring.calculateScore([missingLevels], 'rubric')).toThrow(
      'niveles de rúbrica',
    );
  });

  it('derives Correction score from snapshots without mutating objects or adding finalScore (DP-08, DP-19)', () => {
    const historicalCorrection: Correction = {
      id: 'corr-hist',
      groupId: 'g-1',
      taskId: 't-1',
      studentId: 's-1',
      attemptNumber: 1,
      date: '2026-12-21',
      status: 'completed',
      evaluations: [
        {
          criterionId: 'c-1',
          order: 1,
          descriptionSnapshot: 'Criterio 1',
          checklistValue: null,
          rubricScore: 4,
          rubricLabelSnapshot: 'Nivel histórico',
        },
        {
          criterionId: 'c-2',
          order: 2,
          descriptionSnapshot: 'Criterio 2',
          checklistValue: null,
          rubricScore: 8,
          rubricLabelSnapshot: 'Nivel alto histórico',
        },
      ],
      observations: '',
      studentSnapshot: { firstName: 'Ana', lastName: 'García' },
      groupSnapshot: { name: '1º DAW', academicYear: '2026-2027' },
      taskSnapshot: { title: 'T1', module: 'DWEC', evaluationType: 'rubric' },
      rubricLevelsSnapshot: [
        { score: 0, label: 'Sin hacer' },
        { score: 4, label: 'Nivel histórico' },
        { score: 8, label: 'Nivel alto histórico' },
        { score: 10, label: 'Máximo' },
      ],
      createdAt: '2026-12-21T09:00:00.000Z',
      updatedAt: '2026-12-21T09:00:00.000Z',
    };

    const result = scoring.calculateCorrectionScore(historicalCorrection);
    expect(result.score).toBe(6);
    expect(result.isComplete).toBe(true);
    expect('finalScore' in historicalCorrection).toBe(false);
    expect(historicalCorrection.rubricLevelsSnapshot[1].label).toBe('Nivel histórico');
  });
});

describe('SettingsService (rubric level configuration & snapshot isolation)', () => {
  let database: DatabaseService;
  let settingsService: SettingsService;
  let settingsStorage: SettingsStorageService;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    database = TestBed.inject(DatabaseService);
    settingsService = TestBed.inject(SettingsService);
    settingsStorage = TestBed.inject(SettingsStorageService);
    database.close();
    await deleteTestDatabase();
  });

  afterEach(async () => {
    database.close();
    await deleteTestDatabase();
  });

  it('loads DEFAULT_RUBRIC_LEVELS when no custom settings exist and persists validated updates', async () => {
    const initial = await settingsService.loadSettings();
    expect(initial).toEqual(DEFAULT_RUBRIC_LEVELS);

    const snapshotBefore = settingsService.getRubricLevelsSnapshot();

    const custom: RubricLevel[] = [
      { score: 0, label: 'Sin iniciar' },
      { score: 5, label: 'Aceptable' },
      { score: 10, label: 'Sobresaliente' },
    ];
    await settingsService.updateRubricLevels(custom);

    // Earlier snapshot stays untouched (DP-08)
    expect(snapshotBefore).toEqual(DEFAULT_RUBRIC_LEVELS);

    database.close();
    const reloaded = await settingsService.getConfiguredRubricLevels();
    expect(reloaded).toEqual(custom);
    expect((await settingsStorage.get())?.rubricLevels).toEqual(custom);

    await settingsService.resetRubricLevels();
    expect(settingsService.rubricLevels()).toEqual(DEFAULT_RUBRIC_LEVELS);
  });

  it('rejects invalid rubric configurations without overwriting persisted settings', async () => {
    await expect(
      settingsService.updateRubricLevels([{ score: 12, label: 'Inválido' }]),
    ).rejects.toThrow();

    expect(await settingsStorage.get()).toBeUndefined();
    expect(settingsService.rubricLevels()).toEqual(DEFAULT_RUBRIC_LEVELS);
  });
});
