export const DB_NAME = 'cuaderno-alcores-db';
export const DB_VERSION = 1;

export const STORES = {
  groups: 'groups',
  students: 'students',
  tasks: 'tasks',
  corrections: 'corrections',
  settings: 'settings',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

export const GROUP_INDEXES = {
  academicYear: 'academicYear',
  name: 'name',
} as const;

export const STUDENT_INDEXES = {
  groupId: 'groupId',
  groupIdListOrder: 'groupId+listOrder',
} as const;

export const TASK_INDEXES = {
  groupId: 'groupId',
  module: 'module',
  evaluationType: 'evaluationType',
} as const;

export const CORRECTION_INDEXES = {
  studentId: 'studentId',
  taskId: 'taskId',
  groupId: 'groupId',
  taskIdStudentId: 'taskId+studentId',
  taskIdStudentIdAttemptNumber: 'taskId+studentId+attemptNumber',
  status: 'status',
  date: 'date',
} as const;

export function upgradeDatabase(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    createInitialSchema(db);
  }
}

function createInitialSchema(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(STORES.groups)) {
    const groupsStore = db.createObjectStore(STORES.groups, { keyPath: 'id' });
    groupsStore.createIndex(GROUP_INDEXES.academicYear, 'academicYear', { unique: false });
    groupsStore.createIndex(GROUP_INDEXES.name, 'name', { unique: false });
  }

  if (!db.objectStoreNames.contains(STORES.students)) {
    const studentsStore = db.createObjectStore(STORES.students, { keyPath: 'id' });
    studentsStore.createIndex(STUDENT_INDEXES.groupId, 'groupId', { unique: false });
    studentsStore.createIndex(STUDENT_INDEXES.groupIdListOrder, ['groupId', 'listOrder'], {
      unique: false,
    });
  }

  if (!db.objectStoreNames.contains(STORES.tasks)) {
    const tasksStore = db.createObjectStore(STORES.tasks, { keyPath: 'id' });
    tasksStore.createIndex(TASK_INDEXES.groupId, 'groupId', { unique: false });
    tasksStore.createIndex(TASK_INDEXES.module, 'module', { unique: false });
    tasksStore.createIndex(TASK_INDEXES.evaluationType, 'evaluationType', { unique: false });
  }

  if (!db.objectStoreNames.contains(STORES.corrections)) {
    const correctionsStore = db.createObjectStore(STORES.corrections, { keyPath: 'id' });
    correctionsStore.createIndex(CORRECTION_INDEXES.studentId, 'studentId', { unique: false });
    correctionsStore.createIndex(CORRECTION_INDEXES.taskId, 'taskId', { unique: false });
    correctionsStore.createIndex(CORRECTION_INDEXES.groupId, 'groupId', { unique: false });
    correctionsStore.createIndex(CORRECTION_INDEXES.taskIdStudentId, ['taskId', 'studentId'], {
      unique: false,
    });
    correctionsStore.createIndex(
      CORRECTION_INDEXES.taskIdStudentIdAttemptNumber,
      ['taskId', 'studentId', 'attemptNumber'],
      { unique: true },
    );
    correctionsStore.createIndex(CORRECTION_INDEXES.status, 'status', { unique: false });
    correctionsStore.createIndex(CORRECTION_INDEXES.date, 'date', { unique: false });
  }

  if (!db.objectStoreNames.contains(STORES.settings)) {
    db.createObjectStore(STORES.settings, { keyPath: 'id' });
  }
}
