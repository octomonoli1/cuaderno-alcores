import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  CorrectionsStorageService,
  DB_NAME,
  DatabaseService,
  GroupsStorageService,
  STORES,
  StudentsStorageService,
  TasksStorageService,
} from '../../core/persistence';
import { NotificationService } from '../../core/services/notification.service';
import { Correction, DEFAULT_RUBRIC_LEVELS, EvaluableTask, Student } from '../../models';
import { GroupsPage } from './groups-page/groups-page';
import { GroupsService } from './groups.service';

function deleteTestDatabase(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Could not delete test database'));
    req.onblocked = () => resolve();
  });
}

function makeStudent(overrides: Partial<Student> = {}): Student {
  return {
    id: 's-1',
    groupId: 'g-1',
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
    id: 't-1',
    groupId: 'g-1',
    module: 'DWEC',
    title: 'Práctica 1',
    evaluationType: 'rubric',
    criteria: [{ id: 'c-1', description: 'Criterio 1', order: 1 }],
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    ...overrides,
  };
}

function makeCorrection(
  overrides: Partial<Extract<Correction, { rubricLevelsSnapshot: unknown }>> = {},
): Correction {
  return {
    id: 'corr-1',
    groupId: 'g-1',
    taskId: 't-1',
    studentId: 's-1',
    attemptNumber: 1,
    date: '2026-12-21',
    status: 'completed',
    evaluations: [
      {
        criterionId: 'c-1',
        order: 1,
        descriptionSnapshot: 'Criterio 1',
        checklistValue: null,
        rubricScore: 10,
        rubricLabelSnapshot: 'Perfecto',
      },
    ],
    observations: '',
    studentSnapshot: { firstName: 'Ana', lastName: 'García López' },
    groupSnapshot: { name: '1º DAW A', academicYear: '2026-2027' },
    taskSnapshot: {
      title: 'Práctica 1',
      module: 'DWEC',
      evaluationType: 'rubric',
    },
    rubricLevelsSnapshot: [...DEFAULT_RUBRIC_LEVELS],
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    ...overrides,
  };
}

describe('Groups management (service & UI)', () => {
  let database: DatabaseService;
  let groupsStorage: GroupsStorageService;
  let studentsStorage: StudentsStorageService;
  let tasksStorage: TasksStorageService;
  let correctionsStorage: CorrectionsStorageService;
  let groupsService: GroupsService;
  let notifications: NotificationService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GroupsPage],
      providers: [provideRouter([])],
    }).compileComponents();

    database = TestBed.inject(DatabaseService);
    groupsStorage = TestBed.inject(GroupsStorageService);
    studentsStorage = TestBed.inject(StudentsStorageService);
    tasksStorage = TestBed.inject(TasksStorageService);
    correctionsStorage = TestBed.inject(CorrectionsStorageService);
    groupsService = TestBed.inject(GroupsService);
    notifications = TestBed.inject(NotificationService);
    notifications.clear();

    database.close();
    await deleteTestDatabase();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    notifications.clear();
    database.close();
    await deleteTestDatabase();
  });

  it('creates, reads, sorts, updates, and persists groups across connection reopen', async () => {
    const g1 = await groupsService.createGroup({
      name: '  2º DAW B  ',
      academicYear: '  2025-2026 ',
    });
    const g2 = await groupsService.createGroup({
      name: '1º DAW A',
      academicYear: '2026-2027',
    });

    expect(g1.id).toBeTruthy();
    expect(g1.name).toBe('2º DAW B');
    expect(g1.academicYear).toBe('2025-2026');
    expect(groupsService.items().map((i) => i.group.id)).toEqual([g2.id, g1.id]);

    const updated = await groupsService.updateGroup(g1.id, {
      name: '2º DAW Renovado',
      academicYear: '2026-2027',
    });
    expect(updated.id).toBe(g1.id);
    expect(updated.createdAt).toBe(g1.createdAt);
    expect(updated.name).toBe('2º DAW Renovado');

    database.close();
    await groupsService.loadGroups();

    expect(groupsService.items().map((i) => i.group.name)).toEqual([
      '1º DAW A',
      '2º DAW Renovado',
    ]);
  });

  it('rejects empty or whitespace-only group fields', async () => {
    await expect(groupsService.createGroup({ name: '   ', academicYear: '2026-2027' })).rejects.toThrow(
      'El nombre del grupo es obligatorio.',
    );
    await expect(groupsService.createGroup({ name: '1º DAW', academicYear: '  ' })).rejects.toThrow(
      'El curso académico es obligatorio.',
    );
    expect(await groupsStorage.getAll()).toEqual([]);
  });

  it('deletes an unreferenced group atomically together with its students and tasks', async () => {
    const target = await groupsService.createGroup({ name: '1º DAW A', academicYear: '2026-2027' });
    const other = await groupsService.createGroup({ name: '2º DAW B', academicYear: '2026-2027' });

    await studentsStorage.create(makeStudent({ id: 's-target-1', groupId: target.id, listOrder: 1 }));
    await studentsStorage.create(makeStudent({ id: 's-target-2', groupId: target.id, listOrder: 2 }));
    await studentsStorage.create(makeStudent({ id: 's-other-1', groupId: other.id, listOrder: 1 }));

    await tasksStorage.create(makeTask({ id: 't-target-1', groupId: target.id }));
    await tasksStorage.create(makeTask({ id: 't-other-1', groupId: other.id }));

    const result = await groupsService.deleteGroup(target.id);
    expect(result).toEqual({
      deleted: true,
      deletedStudentsCount: 2,
      deletedTasksCount: 1,
    });

    expect(await groupsStorage.getById(target.id)).toBeUndefined();
    expect(await studentsStorage.getByGroupId(target.id)).toEqual([]);
    expect(await tasksStorage.getByGroupId(target.id)).toEqual([]);

    expect(await groupsStorage.getById(other.id)).toBeDefined();
    expect((await studentsStorage.getByGroupId(other.id)).map((s) => s.id)).toEqual(['s-other-1']);
    expect((await tasksStorage.getByGroupId(other.id)).map((t) => t.id)).toEqual(['t-other-1']);
  });

  it('blocks group deletion for direct, student-linked, and task-linked corrections without duplicates', async () => {
    const g = await groupsService.createGroup({ name: '1º DAW A', academicYear: '2026-2027' });
    await studentsStorage.create(makeStudent({ id: 's-1', groupId: g.id }));
    await tasksStorage.create(makeTask({ id: 't-1', groupId: g.id }));

    // Direct match (same groupId, different student/task ids)
    await correctionsStorage.create(
      makeCorrection({
        id: 'corr-direct',
        groupId: g.id,
        studentId: 's-external',
        taskId: 't-external',
        attemptNumber: 1,
      }),
    );
    // Indirect via studentId AND direct (must be deduplicated!)
    await correctionsStorage.create(
      makeCorrection({
        id: 'corr-student',
        groupId: 'other-group',
        studentId: 's-1',
        taskId: 't-other',
        attemptNumber: 1,
      }),
    );
    // Indirect via taskId only
    await correctionsStorage.create(
      makeCorrection({
        id: 'corr-task',
        groupId: 'another-group',
        studentId: 's-other',
        taskId: 't-1',
        attemptNumber: 1,
      }),
    );
    // Matches groupId, studentId, AND taskId (must still be counted once!)
    await correctionsStorage.create(
      makeCorrection({
        id: 'corr-all',
        groupId: g.id,
        studentId: 's-1',
        taskId: 't-1',
        attemptNumber: 2,
      }),
    );

    const summary = await groupsService.getDeletionSummary(g.id);
    expect(summary.exists).toBe(true);
    expect(summary.studentCount).toBe(1);
    expect(summary.taskCount).toBe(1);
    expect(summary.dependentCorrectionCount).toBe(4);
    expect(new Set(summary.dependentCorrectionIds)).toEqual(
      new Set(['corr-direct', 'corr-student', 'corr-task', 'corr-all']),
    );

    const deleteResult = await groupsService.deleteGroup(g.id);
    expect(deleteResult.deleted).toBe(false);
    if (!deleteResult.deleted && deleteResult.reason === 'has-corrections') {
      expect(deleteResult.dependentCorrectionCount).toBe(4);
    }

    // Nothing was deleted!
    expect(await groupsStorage.getById(g.id)).toBeDefined();
    expect(await studentsStorage.getById('s-1')).toBeDefined();
    expect(await tasksStorage.getById('t-1')).toBeDefined();
    expect(await correctionsStorage.getAll()).toHaveLength(4);
  });

  it('keeps group, students, and tasks intact if the atomic delete transaction fails', async () => {
    const g = await groupsService.createGroup({ name: '1º DAW A', academicYear: '2026-2027' });
    await studentsStorage.create(makeStudent({ id: 's-atomic', groupId: g.id }));
    await tasksStorage.create(makeTask({ id: 't-atomic', groupId: g.id }));

    const originalRunTx = database.runTransaction.bind(database);
    vi.spyOn(database, 'runTransaction').mockImplementationOnce(
      (storeNames, mode, operation) =>
        originalRunTx(storeNames, mode, (tx) => {
          const originalDelete = tx.objectStore(STORES.groups).delete.bind(
            tx.objectStore(STORES.groups),
          );
          vi.spyOn(tx.objectStore(STORES.groups), 'delete').mockImplementationOnce((key) => {
            originalDelete(key);
            throw new Error('Simulated atomic rollback failure');
          });
          return operation(tx);
        }),
    );

    await expect(groupsService.deleteGroup(g.id)).rejects.toThrow(
      'Simulated atomic rollback failure',
    );

    expect(await groupsStorage.getById(g.id)).toBeDefined();
    expect(await studentsStorage.getById('s-atomic')).toBeDefined();
    expect(await tasksStorage.getById('t-atomic')).toBeDefined();
    expect(groupsService.items()).toHaveLength(1);
  });

  it('does not update in-memory state when persistence fails on create', async () => {
    vi.spyOn(groupsStorage, 'create').mockRejectedValueOnce(new Error('QuotaExceededError'));

    await expect(
      groupsService.createGroup({ name: '1º ASIR', academicYear: '2026-2027' }),
    ).rejects.toThrow('QuotaExceededError');

    expect(groupsService.items()).toEqual([]);
  });

  it('renders empty state, validation errors, create flow, and blocked delete dialog in GroupsPage', async () => {
    const fixture = TestBed.createComponent(GroupsPage);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(groupsService.loading()).toBe(false);
    });

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Todavía no hay grupos');

    // Open create dialog and submit invalid empty form
    (el.querySelector('.page-header .btn-primary') as HTMLButtonElement).click();
    fixture.detectChanges();

    (el.querySelector('.modal-footer button[type="submit"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Introduce un nombre válido para el grupo.');
    expect(el.textContent).toContain('Introduce el curso académico del grupo.');

    // Fill valid values and create
    const nameInput = el.querySelector('#group-name') as HTMLInputElement;
    const yearInput = el.querySelector('#group-academic-year') as HTMLInputElement;
    nameInput.value = '1º SMR A';
    nameInput.dispatchEvent(new Event('input'));
    yearInput.value = '2026-2027';
    yearInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    (el.querySelector('.modal-footer button[type="submit"]') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    expect(el.querySelector('.group-name')?.textContent).toContain('1º SMR A');
    const createdGroup = groupsService.items()[0].group;
    expect(
      el.querySelector('.group-actions a')?.getAttribute('href'),
    ).toBe(`/grupos/${createdGroup.id}/alumnos`);

    // Attach indirect correction via student and verify blocked delete message
    await studentsStorage.create(makeStudent({ id: 's-ui', groupId: createdGroup.id }));
    await correctionsStorage.create(
      makeCorrection({ id: 'c-ui', groupId: 'other', studentId: 's-ui', taskId: 't-other' }),
    );

    (el.querySelector('.group-actions .btn-danger-outline') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    expect(el.textContent).toContain('No se puede eliminar el grupo');
    expect(el.textContent).toContain('1 corrección asociada');
  });

  it('displays an error banner when loading groups fails', async () => {
    vi.spyOn(groupsStorage, 'getAllWithCounts').mockRejectedValueOnce(new Error('DB failure'));

    const fixture = TestBed.createComponent(GroupsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain(
      'No se pudieron cargar los grupos desde el almacenamiento local.',
    );
  });
});
