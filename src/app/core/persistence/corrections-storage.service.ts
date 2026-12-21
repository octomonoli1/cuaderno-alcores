import { Injectable, inject } from '@angular/core';
import { Correction, CorrectionStatus } from '../../models';
import { DatabaseService } from './database.service';
import { CORRECTION_INDEXES, STORES } from './db-schema';

@Injectable({ providedIn: 'root' })
export class CorrectionsStorageService {
  private readonly db = inject(DatabaseService);

  getAll(): Promise<Correction[]> {
    return this.db.getAll<Correction>(STORES.corrections);
  }

  getById(id: string): Promise<Correction | undefined> {
    return this.db.getById<Correction>(STORES.corrections, id);
  }

  create(correction: Correction): Promise<void> {
    return this.db.add(STORES.corrections, correction);
  }

  update(correction: Correction): Promise<void> {
    return this.db.put(STORES.corrections, correction);
  }

  delete(id: string): Promise<void> {
    return this.db.delete(STORES.corrections, id);
  }

  getByStudentId(studentId: string): Promise<Correction[]> {
    return this.db.getAllByIndex<Correction>(
      STORES.corrections,
      CORRECTION_INDEXES.studentId,
      studentId,
    );
  }

  getByTaskId(taskId: string): Promise<Correction[]> {
    return this.db.getAllByIndex<Correction>(
      STORES.corrections,
      CORRECTION_INDEXES.taskId,
      taskId,
    );
  }

  getByGroupId(groupId: string): Promise<Correction[]> {
    return this.db.getAllByIndex<Correction>(
      STORES.corrections,
      CORRECTION_INDEXES.groupId,
      groupId,
    );
  }

  getByTaskAndStudent(taskId: string, studentId: string): Promise<Correction[]> {
    return this.db.getAllByIndex<Correction>(
      STORES.corrections,
      CORRECTION_INDEXES.taskIdStudentId,
      [taskId, studentId],
    );
  }

  getByTaskStudentAndAttempt(
    taskId: string,
    studentId: string,
    attemptNumber: number,
  ): Promise<Correction | undefined> {
    return this.db.getOneByIndex<Correction>(
      STORES.corrections,
      CORRECTION_INDEXES.taskIdStudentIdAttemptNumber,
      [taskId, studentId, attemptNumber],
    );
  }

  getByStatus(status: CorrectionStatus): Promise<Correction[]> {
    return this.db.getAllByIndex<Correction>(
      STORES.corrections,
      CORRECTION_INDEXES.status,
      status,
    );
  }

  getByDate(date: string): Promise<Correction[]> {
    return this.db.getAllByIndex<Correction>(
      STORES.corrections,
      CORRECTION_INDEXES.date,
      date,
    );
  }

  countByGroupId(groupId: string): Promise<number> {
    return this.db.countByIndex(STORES.corrections, CORRECTION_INDEXES.groupId, groupId);
  }

  countByStudentId(studentId: string): Promise<number> {
    return this.db.countByIndex(STORES.corrections, CORRECTION_INDEXES.studentId, studentId);
  }

  countByTaskId(taskId: string): Promise<number> {
    return this.db.countByIndex(STORES.corrections, CORRECTION_INDEXES.taskId, taskId);
  }
}
