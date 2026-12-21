import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import * as XLSX from 'xlsx';
import {
  CorrectionsStorageService,
  DB_NAME,
  DatabaseService,
  GroupNotFoundError,
  GroupsStorageService,
  TasksStorageService,
} from '../../core/persistence';
import { NotificationService } from '../../core/services/notification.service';
import { Correction, DEFAULT_RUBRIC_LEVELS, Group } from '../../models';
import { TasksPage } from './tasks-page/tasks-page';
import { TasksService } from './tasks.service';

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
    status: 'completed',
    evaluations: [
      {
        criterionId: 'crit-1',
        order: 1,
        descriptionSnapshot: 'Descripción histórica original',
        notesSnapshot: 'Nota histórica original',
        checklistValue: null,
        rubricScore: 6.6,
        rubricLabelSnapshot: 'Correcto, pero mejorable',
      },
    ],
    observations: 'Observación intacta.',
    studentSnapshot: { firstName: 'Ana', lastName: 'García' },
    groupSnapshot: { name: '1º DAW A', academicYear: '2026-2027' },
    taskSnapshot: {
      title: 'Título original',
      module: 'DWEC',
      evaluationType: 'rubric',
    },
    rubricLevelsSnapshot: [...DEFAULT_RUBRIC_LEVELS],
    createdAt: '2026-12-21T09:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    ...overrides,
  };
}

function makeXlsxFile(name: string, rows: unknown[][]): File {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Criterios');
  const output = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([output], name, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

describe('Tasks and criteria management (service, protection & UI)', () => {
  let database: DatabaseService;
  let groupsStorage: GroupsStorageService;
  let tasksStorage: TasksStorageService;
  let correctionsStorage: CorrectionsStorageService;
  let tasksService: TasksService;
  let notifications: NotificationService;
  let queryParamMapSubject: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(async () => {
    queryParamMapSubject = new BehaviorSubject(convertToParamMap({}));

    await TestBed.configureTestingModule({
      imports: [TasksPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: queryParamMapSubject.asObservable(),
          },
        },
      ],
    }).compileComponents();

    database = TestBed.inject(DatabaseService);
    groupsStorage = TestBed.inject(GroupsStorageService);
    tasksStorage = TestBed.inject(TasksStorageService);
    correctionsStorage = TestBed.inject(CorrectionsStorageService);
    tasksService = TestBed.inject(TasksService);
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

  it('creates, persists, edits, reorders criteria, and allows duplicate criterion descriptions', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    await tasksService.loadTasksAndGroups();

    const created = await tasksService.createTask({
      groupId: 'group-1',
      module: '  DWEC  ',
      title: '  Práctica 1 — Funciones ',
      description: '  Validación de entradas  ',
      evaluationType: 'checklist',
      criteria: [
        { id: '', description: 'Implementa las funciones', notes: 'Revisar retorno' },
        { id: '', description: 'Valida los datos', notes: '' },
        { id: '', description: 'Valida los datos', notes: 'Caso extremo' },
      ],
    });

    expect(created.id).toBeTruthy();
    expect(created.module).toBe('DWEC');
    expect(created.title).toBe('Práctica 1 — Funciones');
    expect(created.description).toBe('Validación de entradas');
    expect(created.criteria).toHaveLength(3);
    expect(created.criteria.map((c) => c.order)).toEqual([1, 2, 3]);
    expect(created.criteria[1].notes).toBeUndefined();

    // Edit task: update criterion 1, remove criterion 2, reorder criterion 3 before criterion 1
    const c1 = created.criteria[0];
    const c3 = created.criteria[2];
    const updated = await tasksService.updateTask(created.id, {
      groupId: 'group-1',
      module: 'DWEC',
      title: 'Práctica 1 — Revisada',
      description: '',
      evaluationType: 'rubric',
      criteria: [
        { id: c3.id, description: c3.description, notes: 'Prioritario' },
        { id: c1.id, description: 'Implementa todas las funciones', notes: 'Con tests' },
      ],
    });

    expect(updated.id).toBe(created.id);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(updated.description).toBeUndefined();
    expect(updated.evaluationType).toBe('rubric');
    expect(updated.criteria.map((c) => ({ id: c.id, order: c.order }))).toEqual([
      { id: c3.id, order: 1 },
      { id: c1.id, order: 2 },
    ]);

    database.close();
    await tasksService.loadTasksAndGroups();
    const reloaded = tasksService.tasks()[0];
    expect(reloaded.title).toBe('Práctica 1 — Revisada');
    expect(reloaded.criteria.map((c) => c.description)).toEqual([
      'Valida los datos',
      'Implementa todas las funciones',
    ]);
    expect(reloaded.criteria.map((c) => c.order)).toEqual([1, 2]);
  });

  it('rejects missing mandatory task fields, nonexistent groups, and empty criterion descriptions', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));

    await expect(
      tasksService.createTask({
        groupId: '  ',
        module: 'DWEC',
        title: 'Tarea',
        description: '',
        evaluationType: 'checklist',
        criteria: [],
      }),
    ).rejects.toThrow('Selecciona el grupo');

    await expect(
      tasksService.createTask({
        groupId: 'missing-group',
        module: 'DWEC',
        title: 'Tarea',
        description: '',
        evaluationType: 'checklist',
        criteria: [],
      }),
    ).rejects.toBeInstanceOf(GroupNotFoundError);

    await expect(
      tasksService.createTask({
        groupId: 'group-1',
        module: '   ',
        title: 'Tarea',
        description: '',
        evaluationType: 'checklist',
        criteria: [],
      }),
    ).rejects.toThrow('El módulo profesional es obligatorio.');

    await expect(
      tasksService.createTask({
        groupId: 'group-1',
        module: 'DWEC',
        title: '  ',
        description: '',
        evaluationType: 'checklist',
        criteria: [],
      }),
    ).rejects.toThrow('El título de la tarea es obligatorio.');

    await expect(
      tasksService.createTask({
        groupId: 'group-1',
        module: 'DWEC',
        title: 'Tarea',
        description: '',
        evaluationType: 'checklist',
        criteria: [{ id: '', description: '   ', notes: 'Sin desc' }],
      }),
    ).rejects.toThrow('La descripción del criterio 1 es obligatoria.');

    expect(await tasksStorage.getAll()).toEqual([]);
  });

  it('preserves existing correction snapshots when task and criteria are modified (DP-04)', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    const task = await tasksService.createTask({
      groupId: 'group-1',
      module: 'DWEC',
      title: 'Título original',
      description: '',
      evaluationType: 'rubric',
      criteria: [{ id: 'crit-1', description: 'Descripción histórica original', notes: 'Nota histórica original' }],
    });

    const originalCorrection = makeRubricCorrection({
      id: 'corr-snapshot',
      groupId: 'group-1',
      taskId: task.id,
    });
    await correctionsStorage.create(originalCorrection);

    await tasksService.updateTask(task.id, {
      groupId: 'group-1',
      module: 'DWES',
      title: 'Título completamente distinto',
      description: 'Nuevo texto',
      evaluationType: 'checklist',
      criteria: [{ id: 'crit-new', description: 'Nuevo criterio', notes: '' }],
    });

    const savedCorrection = await correctionsStorage.getById('corr-snapshot');
    expect(savedCorrection).toEqual(originalCorrection);
    expect(savedCorrection?.taskSnapshot.title).toBe('Título original');
    expect(savedCorrection?.taskSnapshot.module).toBe('DWEC');
    expect(savedCorrection?.taskSnapshot.evaluationType).toBe('rubric');
    expect(savedCorrection?.evaluations[0].descriptionSnapshot).toBe(
      'Descripción histórica original',
    );
    expect(savedCorrection?.evaluations[0].notesSnapshot).toBe('Nota histórica original');
  });

  it('deletes unreferenced task and blocks deletion when corrections exist (DP-16)', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    await tasksService.loadTasksAndGroups();

    const freeTask = await tasksService.createTask({
      groupId: 'group-1',
      module: 'DWEC',
      title: 'Tarea libre',
      description: '',
      evaluationType: 'checklist',
      criteria: [],
    });
    const protectedTask = await tasksService.createTask({
      groupId: 'group-1',
      module: 'DWEC',
      title: 'Tarea corregida',
      description: '',
      evaluationType: 'rubric',
      criteria: [{ id: 'c1', description: 'Criterio', notes: '' }],
    });

    await correctionsStorage.create(
      makeRubricCorrection({ id: 'c-1', groupId: 'group-1', taskId: protectedTask.id, attemptNumber: 1 }),
    );
    await correctionsStorage.create(
      makeRubricCorrection({ id: 'c-2', groupId: 'group-1', taskId: protectedTask.id, attemptNumber: 2 }),
    );

    const freeResult = await tasksService.deleteTask(freeTask.id);
    expect(freeResult).toEqual({ deleted: true });
    expect(await tasksStorage.getById(freeTask.id)).toBeUndefined();

    const blockedResult = await tasksService.deleteTask(protectedTask.id);
    expect(blockedResult).toEqual({
      deleted: false,
      reason: 'has-corrections',
      dependentCorrectionCount: 2,
      dependentCorrectionIds: ['c-1', 'c-2'],
    });
    expect(await tasksStorage.getById(protectedTask.id)).toBeDefined();
    expect(await correctionsStorage.countByTaskId(protectedTask.id)).toBe(2);
  });

  it('handles UI creation, consecutive criteria, import preview/cancel, and group filtering in TasksPage', async () => {
    await groupsStorage.create(makeGroup({ id: 'g1', name: '1º DAW A' }));
    await groupsStorage.create(makeGroup({ id: 'g2', name: '2º DAW B' }));

    const fixture = TestBed.createComponent(TasksPage);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(tasksService.loading()).toBe(false);
    });

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Todavía no hay tareas evaluables');

    // Open create dialog
    (el.querySelector('.page-header .btn-primary') as HTMLButtonElement).click();
    fixture.detectChanges();

    const groupSelect = el.querySelector('#task-group') as HTMLSelectElement;
    const moduleInput = el.querySelector('#task-module') as HTMLInputElement;
    const titleInput = el.querySelector('#task-title') as HTMLInputElement;
    const typeSelect = el.querySelector('#task-evaluation-type') as HTMLSelectElement;

    groupSelect.value = 'g1';
    groupSelect.dispatchEvent(new Event('change'));
    moduleInput.value = 'DWEC';
    moduleInput.dispatchEvent(new Event('input'));
    titleInput.value = 'Práctica UI';
    titleInput.dispatchEvent(new Event('input'));
    typeSelect.value = 'checklist';
    typeSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    // Add criteria consecutively
    const newDesc = el.querySelector('#new-criterion-desc') as HTMLInputElement;
    const newNotes = el.querySelector('#new-criterion-notes') as HTMLInputElement;
    const addBtn = el.querySelector('.add-criterion-btn') as HTMLButtonElement;

    newDesc.value = 'Criterio manual 1';
    newDesc.dispatchEvent(new Event('input'));
    newNotes.value = 'Nota 1';
    newNotes.dispatchEvent(new Event('input'));
    addBtn.click();
    fixture.detectChanges();

    expect(el.querySelectorAll('.criterion-row')).toHaveLength(1);

    // Open import panel, upload xlsx, then cancel without modifying criteria
    const toggleImportBtn = Array.from(el.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Importar Excel / CSV'),
    ) as HTMLButtonElement;
    toggleImportBtn.click();
    fixture.detectChanges();

    const xlsxFile = makeXlsxFile('criterios.xlsx', [
      ['Descripción', 'Observaciones'],
      ['Criterio importado A', 'Obs A'],
      ['', 'Sin descripción'],
      ['Criterio importado B', 'Obs B'],
    ]);

    const fileInput = el.querySelector('#criteria-import-file') as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', {
      value: [xlsxFile],
      configurable: true,
    });
    fileInput.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.textContent).toContain('2 válidos');
    });
    expect(el.textContent).toContain('1 inválidos');

    // Cancel import -> criteria count stays 1
    const cancelImportBtn = Array.from(el.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Cancelar importación'),
    ) as HTMLButtonElement;
    cancelImportBtn.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.criterion-row')).toHaveLength(1);

    // Re-open import panel, confirm import -> criteria appended preserving order (1 + 2 = 3)
    toggleImportBtn.click();
    fixture.detectChanges();
    const fileInput2 = el.querySelector('#criteria-import-file') as HTMLInputElement;
    Object.defineProperty(fileInput2, 'files', {
      value: [xlsxFile],
      configurable: true,
    });
    fileInput2.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.textContent).toContain('Incorporar 2 criterios');
    });

    const confirmImportBtn = Array.from(el.querySelectorAll('button')).find((btn) =>
      btn.textContent?.includes('Incorporar 2 criterios'),
    ) as HTMLButtonElement;
    confirmImportBtn.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.criterion-row')).toHaveLength(3);

    // Save task
    (el.querySelector('.modal-footer button[type="submit"]') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(tasksService.tasks()).toHaveLength(1);
    });

    expect(tasksService.tasks()[0].criteria.map((c) => c.description)).toEqual([
      'Criterio manual 1',
      'Criterio importado A',
      'Criterio importado B',
    ]);

    // Filter by group g2 -> shows empty state for that group
    const filterSelect = el.querySelector('#tasks-group-filter') as HTMLSelectElement;
    filterSelect.value = 'g2';
    filterSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Este grupo todavía no tiene tareas');

    // Filter back to g1 -> shows task card
    filterSelect.value = 'g1';
    filterSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.querySelector('.task-title')?.textContent).toContain('Práctica UI');
  });
});
