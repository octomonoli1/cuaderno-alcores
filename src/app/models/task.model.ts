export type EvaluationType = 'checklist' | 'rubric';

export interface Criterion {
  id: string;
  description: string;
  notes?: string;
  order: number;
}

export interface EvaluableTask {
  id: string;
  groupId: string;
  module: string;
  title: string;
  description?: string;
  evaluationType: EvaluationType;
  criteria: Criterion[];
  createdAt: string;
  updatedAt: string;
}
