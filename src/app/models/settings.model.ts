export interface RubricLevel {
  score: number;
  label: string;
  description?: string;
}

export const DEFAULT_RUBRIC_LEVELS: readonly RubricLevel[] = [
  { score: 0, label: 'Mal o sin realizar' },
  { score: 3.3, label: 'Realizado con errores' },
  { score: 6.6, label: 'Correcto, pero mejorable' },
  { score: 10, label: 'Perfecto' },
];

export interface AppSettings {
  id: 'default';
  rubricLevels: RubricLevel[];
  updatedAt: string;
}
