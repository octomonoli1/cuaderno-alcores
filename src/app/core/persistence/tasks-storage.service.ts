import { Injectable, inject } from '@angular/core';
import { Criterion, EvaluableTask, EvaluationType } from '../../models';
import { DatabaseService } from './database.service';
import { CORRECTION_INDEXES, STORES, TASK_INDEXES } from './db-schema';
import { GroupNotFoundError } from './groups-storage.service';

export interface UpdateTaskRecord {
  groupId: string;
  module: string;
  title: string;
  description?: string;
  evaluationType: EvaluationType;
  criteria: Criterion[];
  updatedAt: string;
}

export interface TaskDeletionSummary {
  exists: boolean;
  dependentCorrectionCount: number;
  dependentCorrectionIds: string[];
}

export type DeleteTaskResult =
  | {
      deleted: true;
    }
  | {
      deleted: false;
      reason: 'not-found';
    }
  | {
      deleted: false;
      reason: 'has-corrections';
      dependentCorrectionCount: number;
      dependentCorrectionIds: string[];
    };

export class TaskNotFoundError extends Error {
  constructor(taskId: string) {
    super(`Task "${taskId}" does not exist.`);
    this.name = 'TaskNotFoundError';
  }
}

@Injectable({ providedIn: 'root' })
export class TasksStorageService {
  private readonly db = inject(DatabaseService);

  getAll(): Promise<EvaluableTask[]> {
    return this.db.getAll<EvaluableTask>(STORES.tasks);
  }

  getById(id: string): Promise<EvaluableTask | undefined> {
    return this.db.getById<EvaluableTask>(STORES.tasks, id);
  }

  create(task: EvaluableTask): Promise<void> {
    return this.db.add(STORES.tasks, task);
  }

  update(task: EvaluableTask): Promise<void> {
    return this.db.put(STORES.tasks, task);
  }

  delete(id: string): Promise<void> {
    return this.db.delete(STORES.tasks, id);
  }

  /**
   * Verifies that the target group exists and stores the new task within the
   * same readwrite transaction.
   */
  createInExistingGroup(task: EvaluableTask): Promise<EvaluableTask> {
    return this.db.runTransaction(
      [STORES.groups, STORES.tasks],
      'readwrite',
      (tx) =>
        new Promise<EvaluableTask>((resolve, reject) => {
          const groupsStore = tx.objectStore(STORES.groups);
          const tasksStore = tx.objectStore(STORES.tasks);

          const groupReq = groupsStore.get(task.groupId);
          groupReq.onerror = () => reject(groupReq.error ?? new Error('Could not verify group.'));
          groupReq.onsuccess = () => {
            try {
              if (!groupReq.result) {
                reject(new GroupNotFoundError(task.groupId));
                return;
              }
              tasksStore.add(task);
              resolve(task);
            } catch (error) {
              reject(error);
            }
          };
        }),
    );
  }

  /**
   * Updates task metadata and criteria while preserving id and createdAt.
   * Never modifies the corrections store so existing snapshots remain intact (DP-04).
   */
  updateInExistingGroup(taskId: string, patch: UpdateTaskRecord): Promise<EvaluableTask> {
    return this.db.runTransaction(
      [STORES.groups, STORES.tasks],
      'readwrite',
      (tx) =>
        new Promise<EvaluableTask>((resolve, reject) => {
          const groupsStore = tx.objectStore(STORES.groups);
          const tasksStore = tx.objectStore(STORES.tasks);

          const taskReq = tasksStore.get(taskId) as IDBRequest<EvaluableTask | undefined>;
          taskReq.onerror = () => reject(taskReq.error ?? new Error('Could not read task.'));
          taskReq.onsuccess = () => {
            try {
              const existing = taskReq.result;
              if (!existing) {
                reject(new TaskNotFoundError(taskId));
                return;
              }

              const groupReq = groupsStore.get(patch.groupId);
              groupReq.onerror = () =>
                reject(groupReq.error ?? new Error('Could not verify task group.'));
              groupReq.onsuccess = () => {
                try {
                  if (!groupReq.result) {
                    reject(new GroupNotFoundError(patch.groupId));
                    return;
                  }

                  const updated: EvaluableTask = {
                    id: existing.id,
                    groupId: patch.groupId,
                    module: patch.module,
                    title: patch.title,
                    evaluationType: patch.evaluationType,
                    criteria: patch.criteria,
                    createdAt: existing.createdAt,
                    updatedAt: patch.updatedAt,
                    ...(patch.description !== undefined ? { description: patch.description } : {}),
                  };

                  tasksStore.put(updated);
                  resolve(updated);
                } catch (error) {
                  reject(error);
                }
              };
            } catch (error) {
              reject(error);
            }
          };
        }),
    );
  }

  getDeletionSummary(taskId: string): Promise<TaskDeletionSummary> {
    return this.db.runTransaction(
      [STORES.tasks, STORES.corrections],
      'readonly',
      (tx) =>
        new Promise<TaskDeletionSummary>((resolve, reject) => {
          let failed = false;
          const fail = (error: unknown): void => {
            if (!failed) {
              failed = true;
              reject(error);
            }
          };

          const taskReq = tx.objectStore(STORES.tasks).get(taskId);
          taskReq.onerror = () => fail(taskReq.error ?? new Error('Could not read task.'));
          taskReq.onsuccess = () => {
            if (!taskReq.result) {
              resolve({
                exists: false,
                dependentCorrectionCount: 0,
                dependentCorrectionIds: [],
              });
              return;
            }

            const correctionsReq = tx
              .objectStore(STORES.corrections)
              .index(CORRECTION_INDEXES.taskId)
              .getAllKeys(taskId);
            correctionsReq.onerror = () =>
              fail(correctionsReq.error ?? new Error('Could not check task corrections.'));
            correctionsReq.onsuccess = () => {
              const ids = correctionsReq.result.map(String);
              resolve({
                exists: true,
                dependentCorrectionCount: ids.length,
                dependentCorrectionIds: ids,
              });
            };
          };
        }),
    );
  }

  /**
   * Checks whether any correction references the task and deletes the task
   * only if none exist, inside a single atomic readwrite transaction (DP-16).
   * Corrections are never deleted.
   */
  deleteIfNoCorrections(taskId: string): Promise<DeleteTaskResult> {
    return this.db.runTransaction(
      [STORES.tasks, STORES.corrections],
      'readwrite',
      (tx) =>
        new Promise<DeleteTaskResult>((resolve, reject) => {
          let failed = false;
          const fail = (error: unknown): void => {
            if (!failed) {
              failed = true;
              reject(error);
            }
          };

          const tasksStore = tx.objectStore(STORES.tasks);
          const taskReq = tasksStore.get(taskId);
          taskReq.onerror = () => fail(taskReq.error ?? new Error('Could not read task.'));
          taskReq.onsuccess = () => {
            if (!taskReq.result) {
              resolve({ deleted: false, reason: 'not-found' });
              return;
            }

            const correctionsReq = tx
              .objectStore(STORES.corrections)
              .index(CORRECTION_INDEXES.taskId)
              .getAllKeys(taskId);
            correctionsReq.onerror = () =>
              fail(correctionsReq.error ?? new Error('Could not check task corrections.'));
            correctionsReq.onsuccess = () => {
              try {
                const ids = correctionsReq.result.map(String);
                if (ids.length > 0) {
                  resolve({
                    deleted: false,
                    reason: 'has-corrections',
                    dependentCorrectionCount: ids.length,
                    dependentCorrectionIds: ids,
                  });
                  return;
                }

                tasksStore.delete(taskId);
                resolve({ deleted: true });
              } catch (error) {
                reject(error);
              }
            };
          };
        }),
    );
  }

  getByGroupId(groupId: string): Promise<EvaluableTask[]> {
    return this.db.getAllByIndex<EvaluableTask>(STORES.tasks, TASK_INDEXES.groupId, groupId);
  }

  getByModule(module: string): Promise<EvaluableTask[]> {
    return this.db.getAllByIndex<EvaluableTask>(STORES.tasks, TASK_INDEXES.module, module);
  }

  getByEvaluationType(evaluationType: EvaluationType): Promise<EvaluableTask[]> {
    return this.db.getAllByIndex<EvaluableTask>(
      STORES.tasks,
      TASK_INDEXES.evaluationType,
      evaluationType,
    );
  }
}
