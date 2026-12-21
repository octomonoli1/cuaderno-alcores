import { Injectable, inject } from '@angular/core';
import { Student } from '../../models';
import { DatabaseService } from './database.service';
import { STORES, STUDENT_INDEXES } from './db-schema';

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
