import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import {
  Correction,
  DEFAULT_RUBRIC_LEVELS,
  EvaluableTask,
  Group,
  Student,
} from '../../models';
import {
  CORRECTION_INDEXES,
  CorrectionsStorageService,
  DB_NAME,
  DB_VERSION,
  DatabaseService,
  GROUP_INDEXES,
  GroupsStorageService,
  STORES,
  STUDENT_INDEXES,
  SettingsStorageService,
  StudentsStorageService,
  TASK_INDEXES,
  TasksStorageService,
  upgradeDatabase,
} from './index';

function deleteTestDatabase(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Could not delete test database'));
    req.onblocked = () => resolve();
  });
}

function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: 'group-1',
    name: '1º DAW A',
    academicYear: '2026-2027',
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    ...overrides,
  };
}

function makeStudent(overrides: Partial<Student> = {}): Student {
  return {
    id: 'student-1',
    groupId: 'group-1',
    firstName: 'Ana',
    lastName: 'García López',
    listOrder: 1,
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    ...overrides,
  };
}

function makeTask(overrides: Partial<EvaluableTask> = {}): EvaluableTask {
  return {
    id: 'task-1',
    groupId: 'group-1',
    module: 'Desarrollo Web en Entorno Cliente',
    title: 'Práctica 1 — DOM y eventos',
    evaluationType: 'rubric',
    criteria: [
      { id: 'crit-1', description: 'Estructura semántica HTML', order: 1 },
      { id: 'crit-2', description: 'Gestión de eventos', notes: 'Sin memory leaks', order: 2 },
    ],
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    ...overrides,
  };
}

function makeRubricCorrection(
  overrides: Partial<Extract<Correction, { rubricLevelsSnapshot: unknown }>> = {},
): Correction {
  return {
    id: 'corr-1',
    groupId: 'group-1',
    taskId: 'task-1',
    studentId: 'student-1',
    attemptNumber: 1,
    date: '2026-12-21',
    status: 'draft',
    evaluations: [
      {
        criterionId: 'crit-1',
        order: 1,
        descriptionSnapshot: 'Estructura semántica HTML',
        checklistValue: null,
        rubricScore: 6.6,
        rubricLabelSnapshot: 'Correcto, pero mejorable',
      },
      {
        criterionId: 'crit-2',
        order: 2,
        descriptionSnapshot: 'Gestión de eventos',
        notesSnapshot: 'Sin memory leaks',
        checklistValue: null,
        rubricScore: null,
      },
    ],
    observations: 'Buen progreso inicial.',
    studentSnapshot: { firstName: 'Ana', lastName: 'García López' },
    groupSnapshot: { name: '1º DAW A', academicYear: '2026-2027' },
    taskSnapshot: {
      title: 'Práctica 1 — DOM y eventos',
      module: 'Desarrollo Web en Entorno Cliente',
      evaluationType: 'rubric',
    },
    rubricLevelsSnapshot: [...DEFAULT_RUBRIC_LEVELS],
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    ...overrides,
  };
}

describe('IndexedDB persistence layer', () => {
  let database: DatabaseService;
  let groupsStorage: GroupsStorageService;
  let studentsStorage: StudentsStorageService;
  let tasksStorage: TasksStorageService;
  let correctionsStorage: CorrectionsStorageService;
  let settingsStorage: SettingsStorageService;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    database = TestBed.inject(DatabaseService);
    groupsStorage = TestBed.inject(GroupsStorageService);
    studentsStorage = TestBed.inject(StudentsStorageService);
    tasksStorage = TestBed.inject(TasksStorageService);
    correctionsStorage = TestBed.inject(CorrectionsStorageService);
    settingsStorage = TestBed.inject(SettingsStorageService);

    database.close();
    await deleteTestDatabase();
  });

  afterEach(async () => {
    database.close();
    await deleteTestDatabase();
  });

  it('opens the database once with the expected name and version and reuses the connection', async () => {
    const db1 = await database.open();
    const db2 = await database.open();

    expect(db1).toBe(db2);
    expect(db1.name).toBe(DB_NAME);
    expect(db1.version).toBe(DB_VERSION);
  });

  it('creates all object stores and indexes exactly as specified', async () => {
    const db = await database.open();

    expect(Array.from(db.objectStoreNames).sort()).toEqual(Object.values(STORES).sort());

    const tx = db.transaction(Object.values(STORES), 'readonly');

    const groupsStore = tx.objectStore(STORES.groups);
    expect(groupsStore.keyPath).toBe('id');
    expect(Array.from(groupsStore.indexNames).sort()).toEqual(
      Object.values(GROUP_INDEXES).sort(),
    );

    const studentsStore = tx.objectStore(STORES.students);
    expect(studentsStore.keyPath).toBe('id');
    expect(Array.from(studentsStore.indexNames).sort()).toEqual(
      Object.values(STUDENT_INDEXES).sort(),
    );
    expect(studentsStore.index(STUDENT_INDEXES.groupIdListOrder).keyPath).toEqual([
      'groupId',
      'listOrder',
    ]);

    const tasksStore = tx.objectStore(STORES.tasks);
    expect(tasksStore.keyPath).toBe('id');
    expect(Array.from(tasksStore.indexNames).sort()).toEqual(Object.values(TASK_INDEXES).sort());

    const correctionsStore = tx.objectStore(STORES.corrections);
    expect(correctionsStore.keyPath).toBe('id');
    expect(Array.from(correctionsStore.indexNames).sort()).toEqual(
      Object.values(CORRECTION_INDEXES).sort(),
    );
    expect(correctionsStore.index(CORRECTION_INDEXES.taskIdStudentId).keyPath).toEqual([
      'taskId',
      'studentId',
    ]);
    const uniqueAttemptIndex = correctionsStore.index(
      CORRECTION_INDEXES.taskIdStudentIdAttemptNumber,
    );
    expect(uniqueAttemptIndex.keyPath).toEqual(['taskId', 'studentId', 'attemptNumber']);
    expect(uniqueAttemptIndex.unique).toBe(true);

    const settingsStore = tx.objectStore(STORES.settings);
    expect(settingsStore.keyPath).toBe('id');
    expect(settingsStore.indexNames.length).toBe(0);

    // Calling upgradeDatabase again on an already-created DB is safe and idempotent.
    expect(() => upgradeDatabase(db, 0)).not.toThrow();
  });

  it('supports create, read, update, and delete across all stores', async () => {
    const group = makeGroup();
    await groupsStorage.create(group);
    expect(await groupsStorage.getById('group-1')).toEqual(group);

    const updatedGroup = makeGroup({ name: '1º DAW B' });
    await groupsStorage.update(updatedGroup);
    expect(await groupsStorage.getAll()).toEqual([updatedGroup]);

    const student = makeStudent({ dniNie: '12345678Z' });
    await studentsStorage.create(student);
    expect(await studentsStorage.getById('student-1')).toEqual(student);

    const task = makeTask();
    await tasksStorage.create(task);
    expect(await tasksStorage.getById('task-1')).toEqual(task);

    const correction = makeRubricCorrection();
    await correctionsStorage.create(correction);
    const savedCorrection = await correctionsStorage.getById('corr-1');
    expect(savedCorrection).toEqual(correction);
    expect('finalScore' in (savedCorrection as object)).toBe(false);
    expect(savedCorrection?.evaluations[1].rubricScore).toBeNull();

    await settingsStorage.save({
      id: 'default',
      rubricLevels: [...DEFAULT_RUBRIC_LEVELS],
      updatedAt: '2026-12-21T09:00:00.000Z',
    });
    expect((await settingsStorage.get())?.rubricLevels).toHaveLength(4);

    await settingsStorage.clear();
    expect(await settingsStorage.get()).toBeUndefined();

    await correctionsStorage.delete('corr-1');
    await tasksStorage.delete('task-1');
    await studentsStorage.delete('student-1');
    await groupsStorage.delete('group-1');

    expect(await correctionsStorage.getAll()).toEqual([]);
    expect(await tasksStorage.getAll()).toEqual([]);
    expect(await studentsStorage.getAll()).toEqual([]);
    expect(await groupsStorage.getAll()).toEqual([]);
  });

  it('queries records accurately using all defined indexes', async () => {
    await groupsStorage.create(makeGroup({ id: 'g1', name: '1º DAW', academicYear: '2026-2027' }));
    await groupsStorage.create(makeGroup({ id: 'g2', name: '2º DAW', academicYear: '2025-2026' }));

    expect((await groupsStorage.getByAcademicYear('2026-2027')).map((g) => g.id)).toEqual(['g1']);
    expect((await groupsStorage.getByName('2º DAW')).map((g) => g.id)).toEqual(['g2']);

    await studentsStorage.create(makeStudent({ id: 's3', groupId: 'g1', listOrder: 3 }));
    await studentsStorage.create(makeStudent({ id: 's1', groupId: 'g1', listOrder: 1 }));
    await studentsStorage.create(makeStudent({ id: 's2', groupId: 'g1', listOrder: 2 }));
    await studentsStorage.create(makeStudent({ id: 's4', groupId: 'g2', listOrder: 1 }));

    expect((await studentsStorage.getByGroupId('g1')).map((s) => s.id).sort()).toEqual([
      's1',
      's2',
      's3',
    ]);
    expect((await studentsStorage.getByGroupIdOrdered('g1')).map((s) => s.id)).toEqual([
      's1',
      's2',
      's3',
    ]);

    await tasksStorage.create(
      makeTask({ id: 't1', groupId: 'g1', module: 'DWEC', evaluationType: 'rubric' }),
    );
    await tasksStorage.create(
      makeTask({ id: 't2', groupId: 'g1', module: 'DWES', evaluationType: 'checklist' }),
    );
    await tasksStorage.create(
      makeTask({ id: 't3', groupId: 'g2', module: 'DWEC', evaluationType: 'rubric' }),
    );

    expect((await tasksStorage.getByGroupId('g1')).map((t) => t.id).sort()).toEqual(['t1', 't2']);
    expect((await tasksStorage.getByModule('DWEC')).map((t) => t.id).sort()).toEqual(['t1', 't3']);
    expect((await tasksStorage.getByEvaluationType('checklist')).map((t) => t.id)).toEqual(['t2']);

    await correctionsStorage.create(
      makeRubricCorrection({
        id: 'c1',
        groupId: 'g1',
        taskId: 't1',
        studentId: 's1',
        attemptNumber: 1,
        status: 'completed',
        date: '2026-12-20',
      }),
    );
    await correctionsStorage.create(
      makeRubricCorrection({
        id: 'c2',
        groupId: 'g1',
        taskId: 't1',
        studentId: 's1',
        attemptNumber: 2,
        status: 'draft',
        date: '2026-12-21',
      }),
    );
    await correctionsStorage.create(
      makeRubricCorrection({
        id: 'c3',
        groupId: 'g2',
        taskId: 't3',
        studentId: 's4',
        attemptNumber: 1,
        status: 'draft',
        date: '2026-12-21',
      }),
    );

    expect((await correctionsStorage.getByGroupId('g1')).map((c) => c.id).sort()).toEqual([
      'c1',
      'c2',
    ]);
    expect((await correctionsStorage.getByStudentId('s1')).map((c) => c.id).sort()).toEqual([
      'c1',
      'c2',
    ]);
    expect((await correctionsStorage.getByTaskId('t1')).map((c) => c.id).sort()).toEqual([
      'c1',
      'c2',
    ]);
    expect(
      (await correctionsStorage.getByTaskAndStudent('t1', 's1')).map((c) => c.id).sort(),
    ).toEqual(['c1', 'c2']);
    expect((await correctionsStorage.getByTaskStudentAndAttempt('t1', 's1', 2))?.id).toBe('c2');
    expect(await correctionsStorage.getByTaskStudentAndAttempt('t1', 's1', 99)).toBeUndefined();
    expect((await correctionsStorage.getByStatus('completed')).map((c) => c.id)).toEqual(['c1']);
    expect((await correctionsStorage.getByDate('2026-12-21')).map((c) => c.id).sort()).toEqual([
      'c2',
      'c3',
    ]);

    expect(await correctionsStorage.countByGroupId('g1')).toBe(2);
    expect(await correctionsStorage.countByStudentId('s1')).toBe(2);
    expect(await correctionsStorage.countByTaskId('t1')).toBe(2);
  });

  it('persists data across connection close and reopen', async () => {
    const group = makeGroup({ id: 'persist-group' });
    await groupsStorage.create(group);
    await settingsStorage.save({
      id: 'default',
      rubricLevels: [...DEFAULT_RUBRIC_LEVELS],
      updatedAt: '2026-12-21T09:00:00.000Z',
    });

    database.close();

    const reopenedGroup = await groupsStorage.getById('persist-group');
    const reopenedSettings = await settingsStorage.get();

    expect(reopenedGroup).toEqual(group);
    expect(reopenedSettings?.id).toBe('default');
  });

  it('enforces primary key and unique composite index constraints', async () => {
    await groupsStorage.create(makeGroup({ id: 'dup-group' }));
    await expect(groupsStorage.create(makeGroup({ id: 'dup-group' }))).rejects.toThrow();

    await correctionsStorage.create(
      makeRubricCorrection({ id: 'c1', taskId: 't1', studentId: 's1', attemptNumber: 1 }),
    );
    await expect(
      correctionsStorage.create(
        makeRubricCorrection({ id: 'c2', taskId: 't1', studentId: 's1', attemptNumber: 1 }),
      ),
    ).rejects.toThrow();
  });

  it('rolls back multi-store transactions on explicit abort or thrown error', async () => {
    await expect(
      database.runTransaction([STORES.groups, STORES.students], 'readwrite', (tx) => {
        tx.objectStore(STORES.groups).add(makeGroup({ id: 'tx-abort-g' }));
        tx.objectStore(STORES.students).add(
          makeStudent({ id: 'tx-abort-s', groupId: 'tx-abort-g' }),
        );
        tx.abort();
      }),
    ).rejects.toThrow();

    expect(await groupsStorage.getById('tx-abort-g')).toBeUndefined();
    expect(await studentsStorage.getById('tx-abort-s')).toBeUndefined();

    await expect(
      database.runTransaction([STORES.groups, STORES.students], 'readwrite', (tx) => {
        tx.objectStore(STORES.groups).add(makeGroup({ id: 'tx-throw-g' }));
        tx.objectStore(STORES.students).add(
          makeStudent({ id: 'tx-throw-s', groupId: 'tx-throw-g' }),
        );
        throw new Error('Simulated failure mid-transaction');
      }),
    ).rejects.toThrow('Simulated failure mid-transaction');

    expect(await groupsStorage.getById('tx-throw-g')).toBeUndefined();
    expect(await studentsStorage.getById('tx-throw-s')).toBeUndefined();
  });

  it('reopens cleanly after versionchange and reports missing IndexedDB errors', async () => {
    const db1 = await database.open();
    db1.onversionchange?.({} as IDBVersionChangeEvent);

    const db2 = await database.open();
    expect(db2).not.toBe(db1);

    database.close();
    const originalIndexedDb = globalThis.indexedDB;
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
    });
    try {
      await expect(database.open()).rejects.toThrow('IndexedDB is not available');
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: originalIndexedDb,
        configurable: true,
      });
    }

    const db3 = await database.open();
    expect(db3.name).toBe(DB_NAME);
  });
});
