import { RubricLevel } from './settings.model';
import { EvaluationType } from './task.model';

export type CorrectionStatus = 'draft' | 'completed';

export interface StudentSnapshot {
  firstName: string;
  lastName: string;
  dniNie?: string;
}

export interface GroupSnapshot {
  name: string;
  academicYear: string;
}

export interface TaskSnapshot {
  title: string;
  module: string;
  description?: string;
  evaluationType: EvaluationType;
}

export interface CriterionEvaluation {
  criterionId: string;
  order: number;
  descriptionSnapshot: string;
  notesSnapshot?: string;
  checklistValue: boolean | null;
  rubricScore: number | null;
  rubricLabelSnapshot?: string;
}

interface CorrectionBase {
  id: string;
  groupId: string;
  taskId: string;
  studentId: string;
  attemptNumber: number;
  date: string;
  status: CorrectionStatus;
  evaluations: CriterionEvaluation[];
  observations: string;
  studentSnapshot: StudentSnapshot;
  groupSnapshot: GroupSnapshot;
  createdAt: string;
  updatedAt: string;
}

export interface ChecklistCorrection extends CorrectionBase {
  taskSnapshot: TaskSnapshot & { evaluationType: 'checklist' };
  rubricLevelsSnapshot?: never;
}

export interface RubricCorrection extends CorrectionBase {
  taskSnapshot: TaskSnapshot & { evaluationType: 'rubric' };
  rubricLevelsSnapshot: RubricLevel[];
}

export type Correction = ChecklistCorrection | RubricCorrection;
