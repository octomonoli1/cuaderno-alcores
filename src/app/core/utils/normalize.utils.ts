import { Student } from '../../models';

export function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeForComparison(value: string): string {
  return normalizeWhitespace(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function findDuplicateStudents(
  students: readonly Student[],
  groupId: string,
  firstName: string,
  lastName: string,
  excludeStudentId?: string,
): Student[] {
  const targetFirst = normalizeForComparison(firstName);
  const targetLast = normalizeForComparison(lastName);

  if (!targetFirst || !targetLast) {
    return [];
  }

  return students.filter((student) => {
    if (student.groupId !== groupId) {
      return false;
    }
    if (excludeStudentId && student.id === excludeStudentId) {
      return false;
    }
    return (
      normalizeForComparison(student.firstName) === targetFirst &&
      normalizeForComparison(student.lastName) === targetLast
    );
  });
}
