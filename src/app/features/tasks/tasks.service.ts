import { Injectable, inject, signal } from '@angular/core';
import {
  DeleteTaskResult,
  GroupsStorageService,
  TaskDeletionSummary,
  TasksStorageService,
} from '../../core/persistence';
import { nowIso } from '../../core/utils/date.utils';
import { generateId } from '../../core/utils/id.utils';
import { normalizeWhitespace } from '../../core/utils/normalize.utils';
import { Criterion, EvaluableTask, EvaluationType, Group } from '../../models';

export interface CriterionDraft {
  id: string;
  description: string;
  notes: string;
}

export interface TaskFormValue {
  groupId: string;
  module: string;
  title: string;
  description: string;
  evaluationType: EvaluationType;
  criteria: CriterionDraft[];
}

function compareGroups(a: Group, b: Group): number {
  const yearDiff = b.academicYear.localeCompare(a.academicYear, 'es', {
    sensitivity: 'base',
    numeric: true,
  });
  if (yearDiff !== 0) {
    return yearDiff;
  }
  return a.name.localeCompare(b.name, 'es', {
    sensitivity: 'base',
    numeric: true,
  });
}

function compareTasks(a: EvaluableTask, b: EvaluableTask): number {
  const moduleDiff = a.module.localeCompare(b.module, 'es', {
    sensitivity: 'base',
    numeric: true,
  });
  if (moduleDiff !== 0) {
    return moduleDiff;
  }
  return a.title.localeCompare(b.title, 'es', {
    sensitivity: 'base',
    numeric: true,
  });
}

@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly groupsStorage = inject(GroupsStorageService);
  private readonly tasksStorage = inject(TasksStorageService);

  readonly groups = signal<Group[]>([]);
  readonly tasks = signal<EvaluableTask[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async loadTasksAndGroups(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);

    try {
      const [loadedGroups, loadedTasks] = await Promise.all([
        this.groupsStorage.getAll(),
        this.tasksStorage.getAll(),
      ]);

      this.groups.set([...loadedGroups].sort(compareGroups));
      this.tasks.set([...loadedTasks].sort(compareTasks));
    } catch {
      this.error.set('No se pudieron cargar las tareas desde el almacenamiento local.');
    } finally {
      this.loading.set(false);
    }
  }

  async createTask(input: TaskFormValue): Promise<EvaluableTask> {
    const validated = this.validateInput(input);
    const timestamp = nowIso();

    const task: EvaluableTask = {
      id: generateId(),
      groupId: validated.groupId,
      module: validated.module,
      title: validated.title,
      evaluationType: validated.evaluationType,
      criteria: validated.criteria,
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(validated.description !== undefined ? { description: validated.description } : {}),
    };

    const created = await this.tasksStorage.createInExistingGroup(task);
    this.tasks.update((current) => [...current, created].sort(compareTasks));
    return created;
  }

  async updateTask(taskId: string, input: TaskFormValue): Promise<EvaluableTask> {
    const validated = this.validateInput(input);

    const updated = await this.tasksStorage.updateInExistingGroup(taskId, {
      groupId: validated.groupId,
      module: validated.module,
      title: validated.title,
      evaluationType: validated.evaluationType,
      criteria: validated.criteria,
      updatedAt: nowIso(),
      ...(validated.description !== undefined ? { description: validated.description } : {}),
    });

    this.tasks.update((current) => {
      const existsInState = current.some((task) => task.id === taskId);
      const next = existsInState
        ? current.map((task) => (task.id === taskId ? updated : task))
        : [...current, updated];
      return next.sort(compareTasks);
    });

    return updated;
  }

  getDeletionSummary(taskId: string): Promise<TaskDeletionSummary> {
    return this.tasksStorage.getDeletionSummary(taskId);
  }

  async deleteTask(taskId: string): Promise<DeleteTaskResult> {
    const result = await this.tasksStorage.deleteIfNoCorrections(taskId);

    if (result.deleted || result.reason === 'not-found') {
      this.tasks.update((current) => current.filter((task) => task.id !== taskId));
    }

    return result;
  }

  private validateInput(input: TaskFormValue): {
    groupId: string;
    module: string;
    title: string;
    description?: string;
    evaluationType: EvaluationType;
    criteria: Criterion[];
  } {
    const groupId = input.groupId.trim();
    const moduleName = normalizeWhitespace(input.module);
    const title = normalizeWhitespace(input.title);
    const descriptionTrimmed = input.description.trim();

    if (!groupId) {
      throw new Error('Selecciona el grupo al que pertenece la tarea.');
    }
    if (!moduleName) {
      throw new Error('El módulo profesional es obligatorio.');
    }
    if (!title) {
      throw new Error('El título de la tarea es obligatorio.');
    }
    if (input.evaluationType !== 'checklist' && input.evaluationType !== 'rubric') {
      throw new Error('Selecciona un instrumento de evaluación válido.');
    }

    const criteria: Criterion[] = input.criteria.map((item, index) => {
      const description = normalizeWhitespace(item.description);
      const notesTrimmed = item.notes.trim();

      if (!description) {
        throw new Error(`La descripción del criterio ${index + 1} es obligatoria.`);
      }

      return {
        id: item.id.trim() || generateId(),
        description,
        order: index + 1,
        ...(notesTrimmed.length > 0 ? { notes: notesTrimmed } : {}),
      };
    });

    return {
      groupId,
      module: moduleName,
      title,
      evaluationType: input.evaluationType,
      criteria,
      ...(descriptionTrimmed.length > 0 ? { description: descriptionTrimmed } : {}),
    };
  }
}
