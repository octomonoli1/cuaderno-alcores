import { Correction } from './correction.model';
import { Group } from './group.model';
import { AppSettings } from './settings.model';
import { Student } from './student.model';
import { EvaluableTask } from './task.model';

export interface BackupPayload {
  schemaVersion: number;
  exportedAt: string;
  app: 'cuaderno-alcores';
  data: {
    groups: Group[];
    students: Student[];
    tasks: EvaluableTask[];
    corrections: Correction[];
    settings: AppSettings;
  };
}
