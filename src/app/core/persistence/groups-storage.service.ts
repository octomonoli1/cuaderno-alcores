import { Injectable, inject } from '@angular/core';
import { Group } from '../../models';
import { DatabaseService } from './database.service';
import { CORRECTION_INDEXES, GROUP_INDEXES, STORES, STUDENT_INDEXES, TASK_INDEXES } from './db-schema';

export interface GroupListItem {
  group: Group;
  studentCount: number;
  taskCount: number;
}

export interface GroupDeletionSummary {
  exists: boolean;
  studentCount: number;
  taskCount: number;
  dependentCorrectionCount: number;
  dependentCorrectionIds: string[];
}

export type DeleteGroupResult =
  | {
      deleted: true;
      deletedStudentsCount: number;
      deletedTasksCount: number;
    }
  | {
      deleted: false;
      reason: 'not-found';
    }
  | {
      deleted: false;
      reason: 'has-corrections';
      studentCount: number;
      taskCount: number;
      dependentCorrectionCount: number;
      dependentCorrectionIds: string[];
    };

interface GroupDependencySnapshot {
  exists: boolean;
  studentIds: string[];
  taskIds: string[];
  dependentCorrectionIds: string[];
}

export class GroupNotFoundError extends Error {
  constructor(groupId: string) {
    super(`Group "${groupId}" does not exist.`);
    this.name = 'GroupNotFoundError';
  }
}

function inspectGroupDependenciesInTx(
  tx: IDBTransaction,
  groupId: string,
  onComplete: (snapshot: GroupDependencySnapshot) => void,
  onError: (error: unknown) => void,
): void {
  let failed = false;
  const fail = (error: unknown): void => {
    if (!failed) {
      failed = true;
      onError(error);
    }
  };

  const groupsStore = tx.objectStore(STORES.groups);
  const studentsStore = tx.objectStore(STORES.students);
  const tasksStore = tx.objectStore(STORES.tasks);
  const correctionsStore = tx.objectStore(STORES.corrections);

  const groupReq = groupsStore.get(groupId);
  groupReq.onerror = () => fail(groupReq.error ?? new Error('Could not read group.'));
  groupReq.onsuccess = () => {
    if (failed) {
      return;
    }

    if (!groupReq.result) {
      onComplete({
        exists: false,
        studentIds: [],
        taskIds: [],
        dependentCorrectionIds: [],
      });
      return;
    }

    let studentIds: string[] = [];
    let taskIds: string[] = [];
    const correctionIds = new Set<string>();
    let pendingPrimary = 3;

    const handlePrimaryDone = (): void => {
      if (failed || --pendingPrimary > 0) {
        return;
      }

      const indirectQueries: Array<{ indexName: string; id: string }> = [
        ...studentIds.map((id) => ({ indexName: CORRECTION_INDEXES.studentId, id })),
        ...taskIds.map((id) => ({ indexName: CORRECTION_INDEXES.taskId, id })),
      ];

      if (indirectQueries.length === 0) {
        onComplete({
          exists: true,
          studentIds,
          taskIds,
          dependentCorrectionIds: Array.from(correctionIds),
        });
        return;
      }

      let pendingIndirect = indirectQueries.length;
      for (const query of indirectQueries) {
        const req = correctionsStore.index(query.indexName).getAllKeys(query.id);
        req.onerror = () =>
          fail(req.error ?? new Error('Could not verify dependent corrections.'));
        req.onsuccess = () => {
          if (failed) {
            return;
          }
          for (const key of req.result) {
            correctionIds.add(String(key));
          }
          if (--pendingIndirect === 0) {
            onComplete({
              exists: true,
              studentIds,
              taskIds,
              dependentCorrectionIds: Array.from(correctionIds),
            });
          }
        };
      }
    };

    const studentsReq = studentsStore.index(STUDENT_INDEXES.groupId).getAllKeys(groupId);
    studentsReq.onerror = () =>
      fail(studentsReq.error ?? new Error('Could not read group students.'));
    studentsReq.onsuccess = () => {
      studentIds = studentsReq.result.map(String);
      handlePrimaryDone();
    };

    const tasksReq = tasksStore.index(TASK_INDEXES.groupId).getAllKeys(groupId);
    tasksReq.onerror = () => fail(tasksReq.error ?? new Error('Could not read group tasks.'));
    tasksReq.onsuccess = () => {
      taskIds = tasksReq.result.map(String);
      handlePrimaryDone();
    };

    const directCorrectionsReq = correctionsStore
      .index(CORRECTION_INDEXES.groupId)
      .getAllKeys(groupId);
    directCorrectionsReq.onerror = () =>
      fail(directCorrectionsReq.error ?? new Error('Could not read group corrections.'));
    directCorrectionsReq.onsuccess = () => {
      for (const key of directCorrectionsReq.result) {
        correctionIds.add(String(key));
      }
      handlePrimaryDone();
    };
  };
}

@Injectable({ providedIn: 'root' })
export class GroupsStorageService {
  private readonly db = inject(DatabaseService);

  getAll(): Promise<Group[]> {
    return this.db.getAll<Group>(STORES.groups);
  }

  getAllWithCounts(): Promise<GroupListItem[]> {
    return this.db.runTransaction(
      [STORES.groups, STORES.students, STORES.tasks],
      'readonly',
      (tx) =>
        new Promise<GroupListItem[]>((resolve, reject) => {
          let failed = false;
          const fail = (error: unknown): void => {
            if (!failed) {
              failed = true;
              reject(error);
            }
          };

          let groups: Group[] = [];
          const studentCounts = new Map<string, number>();
          const taskCounts = new Map<string, number>();
          let pending = 3;

          const finalize = (): void => {
            if (failed || --pending > 0) {
              return;
            }
            const items: GroupListItem[] = groups.map((group) => ({
              group,
              studentCount: studentCounts.get(group.id) ?? 0,
              taskCount: taskCounts.get(group.id) ?? 0,
            }));
            resolve(items);
          };

          const groupsReq = tx.objectStore(STORES.groups).getAll() as IDBRequest<Group[]>;
          groupsReq.onerror = () => fail(groupsReq.error ?? new Error('Could not read groups.'));
          groupsReq.onsuccess = () => {
            groups = groupsReq.result;
            finalize();
          };

          const studentsReq = tx.objectStore(STORES.students).getAll() as IDBRequest<
            Array<{ groupId: string }>
          >;
          studentsReq.onerror = () =>
            fail(studentsReq.error ?? new Error('Could not read students.'));
          studentsReq.onsuccess = () => {
            for (const student of studentsReq.result) {
              studentCounts.set(student.groupId, (studentCounts.get(student.groupId) ?? 0) + 1);
            }
            finalize();
          };

          const tasksReq = tx.objectStore(STORES.tasks).getAll() as IDBRequest<
            Array<{ groupId: string }>
          >;
          tasksReq.onerror = () => fail(tasksReq.error ?? new Error('Could not read tasks.'));
          tasksReq.onsuccess = () => {
            for (const task of tasksReq.result) {
              taskCounts.set(task.groupId, (taskCounts.get(task.groupId) ?? 0) + 1);
            }
            finalize();
          };
        }),
    );
  }

  getById(id: string): Promise<Group | undefined> {
    return this.db.getById<Group>(STORES.groups, id);
  }

  create(group: Group): Promise<void> {
    return this.db.add(STORES.groups, group);
  }

  update(group: Group): Promise<void> {
    return this.db.put(STORES.groups, group);
  }

  delete(id: string): Promise<void> {
    return this.db.delete(STORES.groups, id);
  }

  getDeletionSummary(groupId: string): Promise<GroupDeletionSummary> {
    return this.db.runTransaction(
      [STORES.groups, STORES.students, STORES.tasks, STORES.corrections],
      'readonly',
      (tx) =>
        new Promise<GroupDeletionSummary>((resolve, reject) => {
          inspectGroupDependenciesInTx(
            tx,
            groupId,
            (snapshot) => {
              resolve({
                exists: snapshot.exists,
                studentCount: snapshot.studentIds.length,
                taskCount: snapshot.taskIds.length,
                dependentCorrectionCount: snapshot.dependentCorrectionIds.length,
                dependentCorrectionIds: snapshot.dependentCorrectionIds,
              });
            },
            reject,
          );
        }),
    );
  }

  /**
   * Checks direct and indirect correction dependencies and, only if none exist,
   * deletes the group together with its students and tasks inside ONE atomic
   * readwrite IndexedDB transaction. Corrections are never deleted.
   */
  deleteIfUnreferenced(groupId: string): Promise<DeleteGroupResult> {
    return this.db.runTransaction(
      [STORES.groups, STORES.students, STORES.tasks, STORES.corrections],
      'readwrite',
      (tx) =>
        new Promise<DeleteGroupResult>((resolve, reject) => {
          inspectGroupDependenciesInTx(
            tx,
            groupId,
            (snapshot) => {
              try {
                if (!snapshot.exists) {
                  resolve({ deleted: false, reason: 'not-found' });
                  return;
                }

                if (snapshot.dependentCorrectionIds.length > 0) {
                  resolve({
                    deleted: false,
                    reason: 'has-corrections',
                    studentCount: snapshot.studentIds.length,
                    taskCount: snapshot.taskIds.length,
                    dependentCorrectionCount: snapshot.dependentCorrectionIds.length,
                    dependentCorrectionIds: snapshot.dependentCorrectionIds,
                  });
                  return;
                }

                const studentsStore = tx.objectStore(STORES.students);
                for (const studentId of snapshot.studentIds) {
                  studentsStore.delete(studentId);
                }

                const tasksStore = tx.objectStore(STORES.tasks);
                for (const taskId of snapshot.taskIds) {
                  tasksStore.delete(taskId);
                }

                tx.objectStore(STORES.groups).delete(groupId);

                resolve({
                  deleted: true,
                  deletedStudentsCount: snapshot.studentIds.length,
                  deletedTasksCount: snapshot.taskIds.length,
                });
              } catch (error) {
                reject(error);
              }
            },
            reject,
          );
        }),
    );
  }

  getByAcademicYear(academicYear: string): Promise<Group[]> {
    return this.db.getAllByIndex<Group>(STORES.groups, GROUP_INDEXES.academicYear, academicYear);
  }

  getByName(name: string): Promise<Group[]> {
    return this.db.getAllByIndex<Group>(STORES.groups, GROUP_INDEXES.name, name);
  }
}
