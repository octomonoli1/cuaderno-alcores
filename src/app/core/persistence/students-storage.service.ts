import { Injectable, inject } from '@angular/core';
import { Student } from '../../models';
import { DatabaseService } from './database.service';
import { CORRECTION_INDEXES, STORES, STUDENT_INDEXES } from './db-schema';
import { GroupNotFoundError } from './groups-storage.service';

export interface CreateStudentRecord {
  id: string;
  groupId: string;
  firstName: string;
  lastName: string;
  dniNie?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateStudentRecord {
  firstName: string;
  lastName: string;
  dniNie?: string;
  updatedAt: string;
}

export interface StudentDeletionSummary {
  exists: boolean;
  dependentCorrectionCount: number;
  dependentCorrectionIds: string[];
}

export type DeleteStudentResult =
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

export class StudentNotFoundError extends Error {
  constructor(studentId: string) {
    super(`Student "${studentId}" does not exist.`);
    this.name = 'StudentNotFoundError';
  }
}

function compareStudents(a: Student, b: Student): number {
  if (a.listOrder !== b.listOrder) {
    return a.listOrder - b.listOrder;
  }
  const createdDiff = a.createdAt.localeCompare(b.createdAt);
  if (createdDiff !== 0) {
    return createdDiff;
  }
  return a.id.localeCompare(b.id);
}

@Injectable({ providedIn: 'root' })
export class StudentsStorageService {
  private readonly db = inject(DatabaseService);

  getAll(): Promise<Student[]> {
    return this.db.getAll<Student>(STORES.students);
  }

  getById(id: string): Promise<Student | undefined> {
    return this.db.getById<Student>(STORES.students, id);
  }

  create(student: Student): Promise<void> {
    return this.db.add(STORES.students, student);
  }

  update(student: Student): Promise<void> {
    return this.db.put(STORES.students, student);
  }

  delete(id: string): Promise<void> {
    return this.db.delete(STORES.students, id);
  }

  /**
   * Verifies that the target group exists and assigns the next listOrder after
   * the current maximum inside a single readwrite IndexedDB transaction.
   */
  createInExistingGroup(record: CreateStudentRecord): Promise<Student> {
    return this.db.runTransaction(
      [STORES.groups, STORES.students],
      'readwrite',
      (tx) =>
        new Promise<Student>((resolve, reject) => {
          const groupsStore = tx.objectStore(STORES.groups);
          const studentsStore = tx.objectStore(STORES.students);

          const groupReq = groupsStore.get(record.groupId);
          groupReq.onerror = () => reject(groupReq.error ?? new Error('Could not verify group.'));
          groupReq.onsuccess = () => {
            if (!groupReq.result) {
              reject(new GroupNotFoundError(record.groupId));
              return;
            }

            const existingReq = studentsStore
              .index(STUDENT_INDEXES.groupId)
              .getAll(record.groupId) as IDBRequest<Student[]>;
            existingReq.onerror = () =>
              reject(existingReq.error ?? new Error('Could not read existing students.'));
            existingReq.onsuccess = () => {
              try {
                const maxOrder = existingReq.result.reduce(
                  (max, student) => (student.listOrder > max ? student.listOrder : max),
                  0,
                );

                const student: Student = {
                  id: record.id,
                  groupId: record.groupId,
                  firstName: record.firstName,
                  lastName: record.lastName,
                  listOrder: maxOrder + 1,
                  createdAt: record.createdAt,
                  updatedAt: record.updatedAt,
                  ...(record.dniNie !== undefined ? { dniNie: record.dniNie } : {}),
                };

                studentsStore.add(student);
                resolve(student);
              } catch (error) {
                reject(error);
              }
            };
          };
        }),
    );
  }

  /**
   * Updates editable fields without altering id, groupId, createdAt, or listOrder.
   */
  updateInExistingGroup(studentId: string, patch: UpdateStudentRecord): Promise<Student> {
    return this.db.runTransaction(
      [STORES.groups, STORES.students],
      'readwrite',
      (tx) =>
        new Promise<Student>((resolve, reject) => {
          const groupsStore = tx.objectStore(STORES.groups);
          const studentsStore = tx.objectStore(STORES.students);

          const studentReq = studentsStore.get(studentId) as IDBRequest<Student | undefined>;
          studentReq.onerror = () =>
            reject(studentReq.error ?? new Error('Could not read student.'));
          studentReq.onsuccess = () => {
            const existing = studentReq.result;
            if (!existing) {
              reject(new StudentNotFoundError(studentId));
              return;
            }

            const groupReq = groupsStore.get(existing.groupId);
            groupReq.onerror = () =>
              reject(groupReq.error ?? new Error('Could not verify student group.'));
            groupReq.onsuccess = () => {
              try {
                if (!groupReq.result) {
                  reject(new GroupNotFoundError(existing.groupId));
                  return;
                }

                const updated: Student = {
                  id: existing.id,
                  groupId: existing.groupId,
                  firstName: patch.firstName,
                  lastName: patch.lastName,
                  listOrder: existing.listOrder,
                  createdAt: existing.createdAt,
                  updatedAt: patch.updatedAt,
                  ...(patch.dniNie !== undefined ? { dniNie: patch.dniNie } : {}),
                };

                studentsStore.put(updated);
                resolve(updated);
              } catch (error) {
                reject(error);
              }
            };
          };
        }),
    );
  }

  /**
   * Moves a student one position up or down inside its group in a single
   * readwrite transaction, guaranteeing unique sequential listOrder values (1..N).
   */
  moveStudentOrder(
    groupId: string,
    studentId: string,
    direction: 'up' | 'down',
  ): Promise<Student[]> {
    return this.db.runTransaction(
      STORES.students,
      'readwrite',
      (tx) =>
        new Promise<Student[]>((resolve, reject) => {
          const studentsStore = tx.objectStore(STORES.students);
          const req = studentsStore
            .index(STUDENT_INDEXES.groupId)
            .getAll(groupId) as IDBRequest<Student[]>;

          req.onerror = () => reject(req.error ?? new Error('Could not read group students.'));
          req.onsuccess = () => {
            try {
              const sorted = [...req.result].sort(compareStudents);
              const currentIndex = sorted.findIndex((student) => student.id === studentId);
              if (currentIndex === -1) {
                reject(new StudentNotFoundError(studentId));
                return;
              }

              const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
              const hasDuplicates =
                new Set(sorted.map((student) => student.listOrder)).size !== sorted.length;

              if (targetIndex < 0 || targetIndex >= sorted.length) {
                if (!hasDuplicates) {
                  resolve(sorted);
                  return;
                }
              } else {
                const moved = sorted[currentIndex];
                sorted[currentIndex] = sorted[targetIndex];
                sorted[targetIndex] = moved;
              }

              const updatedAt = new Date().toISOString();
              const normalized = sorted.map((student, index) => {
                const nextOrder = index + 1;
                if (student.listOrder === nextOrder) {
                  return student;
                }
                const updated: Student = {
                  ...student,
                  listOrder: nextOrder,
                  updatedAt,
                };
                studentsStore.put(updated);
                return updated;
              });

              resolve(normalized);
            } catch (error) {
              reject(error);
            }
          };
        }),
    );
  }

  getDeletionSummary(studentId: string): Promise<StudentDeletionSummary> {
    return this.db.runTransaction(
      [STORES.students, STORES.corrections],
      'readonly',
      (tx) =>
        new Promise<StudentDeletionSummary>((resolve, reject) => {
          let failed = false;
          const fail = (error: unknown): void => {
            if (!failed) {
              failed = true;
              reject(error);
            }
          };

          const studentReq = tx.objectStore(STORES.students).get(studentId);
          studentReq.onerror = () =>
            fail(studentReq.error ?? new Error('Could not read student.'));
          studentReq.onsuccess = () => {
            if (!studentReq.result) {
              resolve({
                exists: false,
                dependentCorrectionCount: 0,
                dependentCorrectionIds: [],
              });
              return;
            }

            const correctionsReq = tx
              .objectStore(STORES.corrections)
              .index(CORRECTION_INDEXES.studentId)
              .getAllKeys(studentId);
            correctionsReq.onerror = () =>
              fail(correctionsReq.error ?? new Error('Could not check student corrections.'));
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
   * Checks whether any correction references the student and deletes the student
   * only if none exist, inside a single atomic readwrite transaction.
   * Corrections are never deleted.
   */
  deleteIfNoCorrections(studentId: string): Promise<DeleteStudentResult> {
    return this.db.runTransaction(
      [STORES.students, STORES.corrections],
      'readwrite',
      (tx) =>
        new Promise<DeleteStudentResult>((resolve, reject) => {
          let failed = false;
          const fail = (error: unknown): void => {
            if (!failed) {
              failed = true;
              reject(error);
            }
          };

          const studentsStore = tx.objectStore(STORES.students);
          const studentReq = studentsStore.get(studentId);
          studentReq.onerror = () =>
            fail(studentReq.error ?? new Error('Could not read student.'));
          studentReq.onsuccess = () => {
            if (!studentReq.result) {
              resolve({ deleted: false, reason: 'not-found' });
              return;
            }

            const correctionsReq = tx
              .objectStore(STORES.corrections)
              .index(CORRECTION_INDEXES.studentId)
              .getAllKeys(studentId);
            correctionsReq.onerror = () =>
              fail(correctionsReq.error ?? new Error('Could not check student corrections.'));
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

                studentsStore.delete(studentId);
                resolve({ deleted: true });
              } catch (error) {
                reject(error);
              }
            };
          };
        }),
    );
  }

  getByGroupId(groupId: string): Promise<Student[]> {
    return this.db.getAllByIndex<Student>(STORES.students, STUDENT_INDEXES.groupId, groupId);
  }

  getByGroupIdOrdered(groupId: string): Promise<Student[]> {
    const range = IDBKeyRange.bound([groupId, -Infinity], [groupId, Infinity]);
    return this.db.getAllByIndex<Student>(
      STORES.students,
      STUDENT_INDEXES.groupIdListOrder,
      range,
    );
  }
}
