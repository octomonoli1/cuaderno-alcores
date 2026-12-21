import { Injectable, inject, signal } from '@angular/core';
import {
  DeleteStudentResult,
  GroupsStorageService,
  StudentDeletionSummary,
  StudentsStorageService,
} from '../../core/persistence';
import { nowIso } from '../../core/utils/date.utils';
import { generateId } from '../../core/utils/id.utils';
import { findDuplicateStudents, normalizeWhitespace } from '../../core/utils/normalize.utils';
import { Group, Student } from '../../models';

export interface StudentFormValue {
  firstName: string;
  lastName: string;
  dniNie: string;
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
export class StudentsService {
  private readonly groupsStorage = inject(GroupsStorageService);
  private readonly studentsStorage = inject(StudentsStorageService);

  private activeLoadToken = 0;

  readonly group = signal<Group | null>(null);
  readonly students = signal<Student[]>([]);
  readonly loading = signal(false);
  readonly notFound = signal(false);
  readonly error = signal<string | null>(null);

  async loadGroupAndStudents(groupId: string): Promise<void> {
    const token = ++this.activeLoadToken;
    this.loading.set(true);
    this.notFound.set(false);
    this.error.set(null);

    try {
      const group = await this.groupsStorage.getById(groupId);
      if (token !== this.activeLoadToken) {
        return;
      }

      if (!group) {
        this.group.set(null);
        this.students.set([]);
        this.notFound.set(true);
        return;
      }

      const students = await this.studentsStorage.getByGroupIdOrdered(groupId);
      if (token !== this.activeLoadToken) {
        return;
      }

      this.group.set(group);
      this.students.set([...students].sort(compareStudents));
    } catch {
      if (token !== this.activeLoadToken) {
        return;
      }
      this.error.set('No se pudieron cargar los datos del grupo desde el almacenamiento local.');
    } finally {
      if (token === this.activeLoadToken) {
        this.loading.set(false);
      }
    }
  }

  async findDuplicates(
    groupId: string,
    firstName: string,
    lastName: string,
    excludeStudentId?: string,
  ): Promise<Student[]> {
    const groupStudents = await this.studentsStorage.getByGroupId(groupId);
    return findDuplicateStudents(groupStudents, groupId, firstName, lastName, excludeStudentId);
  }

  async createStudent(groupId: string, input: StudentFormValue): Promise<Student> {
    const validated = this.validateInput(input);
    const timestamp = nowIso();

    const created = await this.studentsStorage.createInExistingGroup({
      id: generateId(),
      groupId,
      firstName: validated.firstName,
      lastName: validated.lastName,
      dniNie: validated.dniNie,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    if (this.group()?.id === groupId) {
      this.students.update((current) => [...current, created].sort(compareStudents));
    }

    return created;
  }

  async updateStudent(studentId: string, input: StudentFormValue): Promise<Student> {
    const validated = this.validateInput(input);

    const updated = await this.studentsStorage.updateInExistingGroup(studentId, {
      firstName: validated.firstName,
      lastName: validated.lastName,
      dniNie: validated.dniNie,
      updatedAt: nowIso(),
    });

    if (this.group()?.id === updated.groupId) {
      this.students.update((current) =>
        current.map((student) => (student.id === studentId ? updated : student)).sort(compareStudents),
      );
    }

    return updated;
  }

  async moveStudent(
    groupId: string,
    studentId: string,
    direction: 'up' | 'down',
  ): Promise<Student[]> {
    const updatedList = await this.studentsStorage.moveStudentOrder(groupId, studentId, direction);

    if (this.group()?.id === groupId) {
      this.students.set(updatedList);
    }

    return updatedList;
  }

  getDeletionSummary(studentId: string): Promise<StudentDeletionSummary> {
    return this.studentsStorage.getDeletionSummary(studentId);
  }

  async deleteStudent(studentId: string): Promise<DeleteStudentResult> {
    const result = await this.studentsStorage.deleteIfNoCorrections(studentId);

    if (result.deleted || result.reason === 'not-found') {
      this.students.update((current) => current.filter((student) => student.id !== studentId));
    }

    return result;
  }

  private validateInput(input: StudentFormValue): {
    firstName: string;
    lastName: string;
    dniNie?: string;
  } {
    const firstName = normalizeWhitespace(input.firstName);
    const lastName = normalizeWhitespace(input.lastName);
    const dniNieTrimmed = input.dniNie.trim();

    if (!firstName) {
      throw new Error('El nombre del alumno es obligatorio.');
    }
    if (!lastName) {
      throw new Error('Los apellidos del alumno son obligatorios.');
    }

    return {
      firstName,
      lastName,
      ...(dniNieTrimmed.length > 0 ? { dniNie: dniNieTrimmed } : {}),
    };
  }
}
