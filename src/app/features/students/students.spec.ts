import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import {
  CorrectionsStorageService,
  DB_NAME,
  DatabaseService,
  GroupNotFoundError,
  GroupsStorageService,
  StudentsStorageService,
} from '../../core/persistence';
import { NotificationService } from '../../core/services/notification.service';
import { findDuplicateStudents } from '../../core/utils/normalize.utils';
import { Correction, DEFAULT_RUBRIC_LEVELS, Group } from '../../models';
import { StudentsPage } from './students-page/students-page';
import { StudentsService } from './students.service';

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

function makeCorrection(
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
        descriptionSnapshot: 'Criterio 1',
        checklistValue: null,
        rubricScore: 6.6,
        rubricLabelSnapshot: 'Correcto, pero mejorable',
      },
    ],
    observations: '',
    studentSnapshot: { firstName: 'Ana', lastName: 'García' },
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

describe('Students management (service, duplicates & UI)', () => {
  let database: DatabaseService;
  let groupsStorage: GroupsStorageService;
  let studentsStorage: StudentsStorageService;
  let correctionsStorage: CorrectionsStorageService;
  let studentsService: StudentsService;
  let notifications: NotificationService;
  let paramMapSubject: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(async () => {
    paramMapSubject = new BehaviorSubject(convertToParamMap({ groupId: 'group-1' }));

    await TestBed.configureTestingModule({
      imports: [StudentsPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: paramMapSubject.asObservable(),
          },
        },
      ],
    }).compileComponents();

    database = TestBed.inject(DatabaseService);
    groupsStorage = TestBed.inject(GroupsStorageService);
    studentsStorage = TestBed.inject(StudentsStorageService);
    correctionsStorage = TestBed.inject(CorrectionsStorageService);
    studentsService = TestBed.inject(StudentsService);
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

  it('creates students with sequential listOrder, optional trimmed dniNie, and enforces existing group', async () => {
    await expect(
      studentsService.createStudent('missing-group', {
        firstName: 'Ana',
        lastName: 'López',
        dniNie: '',
      }),
    ).rejects.toBeInstanceOf(GroupNotFoundError);

    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    await studentsService.loadGroupAndStudents('group-1');

    const s1 = await studentsService.createStudent('group-1', {
      firstName: '  Ana  ',
      lastName: '  García   López ',
      dniNie: '  12345678Z  ',
    });
    const s2 = await studentsService.createStudent('group-1', {
      firstName: 'Luis',
      lastName: 'Martín',
      dniNie: '   ',
    });

    expect(s1.id).toBeTruthy();
    expect(s1.firstName).toBe('Ana');
    expect(s1.lastName).toBe('García López');
    expect(s1.dniNie).toBe('12345678Z');
    expect(s1.listOrder).toBe(1);

    expect(s2.dniNie).toBeUndefined();
    expect(s2.listOrder).toBe(2);
    expect(studentsService.students().map((s) => s.id)).toEqual([s1.id, s2.id]);
  });

  it('orders students by listOrder, keeps order unchanged on edit, and persists manual reordering', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    await studentsService.loadGroupAndStudents('group-1');

    const s1 = await studentsService.createStudent('group-1', {
      firstName: 'Ana',
      lastName: 'Alba',
      dniNie: '',
    });
    const s2 = await studentsService.createStudent('group-1', {
      firstName: 'Bruno',
      lastName: 'Barea',
      dniNie: '',
    });
    const s3 = await studentsService.createStudent('group-1', {
      firstName: 'Clara',
      lastName: 'Costa',
      dniNie: '',
    });

    const edited = await studentsService.updateStudent(s2.id, {
      firstName: 'Bruno Editado',
      lastName: 'Barea Ruiz',
      dniNie: ' Y1234567L ',
    });
    expect(edited.listOrder).toBe(2);
    expect(edited.dniNie).toBe('Y1234567L');
    expect(edited.createdAt).toBe(s2.createdAt);

    // Move Clara up past Bruno
    const afterMove = await studentsService.moveStudent('group-1', s3.id, 'up');
    expect(afterMove.map((s) => s.id)).toEqual([s1.id, s3.id, s2.id]);
    expect(afterMove.map((s) => s.listOrder)).toEqual([1, 2, 3]);

    // Persist after connection close/reopen
    database.close();
    await studentsService.loadGroupAndStudents('group-1');
    expect(studentsService.students().map((s) => s.id)).toEqual([s1.id, s3.id, s2.id]);
    expect(studentsService.students().map((s) => s.listOrder)).toEqual([1, 2, 3]);
  });

  it('validates required student fields and refuses invalid updates', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));

    await expect(
      studentsService.createStudent('group-1', { firstName: '  ', lastName: 'Pérez', dniNie: '' }),
    ).rejects.toThrow('El nombre del alumno es obligatorio.');
    await expect(
      studentsService.createStudent('group-1', { firstName: 'Juan', lastName: ' ', dniNie: '' }),
    ).rejects.toThrow('Los apellidos del alumno son obligatorios.');
    expect(await studentsStorage.getAll()).toEqual([]);
  });

  it('deletes student without corrections and blocks deletion when corrections exist', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    await studentsService.loadGroupAndStudents('group-1');

    const freeStudent = await studentsService.createStudent('group-1', {
      firstName: 'Eva',
      lastName: 'Nieto',
      dniNie: '',
    });
    const protectedStudent = await studentsService.createStudent('group-1', {
      firstName: 'Carlos',
      lastName: 'Mora',
      dniNie: '',
    });

    await correctionsStorage.create(
      makeCorrection({ id: 'c-1', groupId: 'group-1', studentId: protectedStudent.id, attemptNumber: 1 }),
    );
    await correctionsStorage.create(
      makeCorrection({ id: 'c-2', groupId: 'group-1', studentId: protectedStudent.id, attemptNumber: 2 }),
    );

    const freeResult = await studentsService.deleteStudent(freeStudent.id);
    expect(freeResult).toEqual({ deleted: true });
    expect(await studentsStorage.getById(freeStudent.id)).toBeUndefined();

    const blockedResult = await studentsService.deleteStudent(protectedStudent.id);
    expect(blockedResult).toEqual({
      deleted: false,
      reason: 'has-corrections',
      dependentCorrectionCount: 2,
      dependentCorrectionIds: ['c-1', 'c-2'],
    });
    expect(await studentsStorage.getById(protectedStudent.id)).toBeDefined();
    expect(await correctionsStorage.countByStudentId(protectedStudent.id)).toBe(2);
  });

  it('detects duplicate students ignoring case, whitespace, and accents only within the same group', () => {
    const sample = [
      {
        id: 's1',
        groupId: 'group-1',
        firstName: 'José María',
        lastName: 'Peña García',
        listOrder: 1,
        createdAt: '2026-12-21T09:00:00.000Z',
        updatedAt: '2026-12-21T09:00:00.000Z',
      },
      {
        id: 's2',
        groupId: 'group-2',
        firstName: 'Lucía',
        lastName: 'Álvarez Núñez',
        listOrder: 1,
        createdAt: '2026-12-21T09:00:00.000Z',
        updatedAt: '2026-12-21T09:00:00.000Z',
      },
    ];

    // Match ignoring case, extra spaces, and accents/diacritics
    const matches = findDuplicateStudents(sample, 'group-1', '  jose   maria ', 'PENA   GARCIA');
    expect(matches.map((s) => s.id)).toEqual(['s1']);

    // Excluded when editing the same record
    expect(findDuplicateStudents(sample, 'group-1', 'Jose Maria', 'Pena Garcia', 's1')).toEqual([]);

    // Does NOT match across different groups
    expect(findDuplicateStudents(sample, 'group-1', 'Lucia', 'Alvarez Nunez')).toEqual([]);
  });

  it('warns on possible duplicate in UI and allows explicit confirmation to save anyway', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    await studentsService.createStudent('group-1', {
      firstName: 'Ángel',
      lastName: 'Pérez Muñoz',
      dniNie: '11111111A',
    });

    const fixture = TestBed.createComponent(StudentsPage);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // Open new student dialog
    (el.querySelector('.page-header .btn-primary') as HTMLButtonElement).click();
    fixture.detectChanges();

    const firstInput = el.querySelector('#student-first-name') as HTMLInputElement;
    const lastInput = el.querySelector('#student-last-name') as HTMLInputElement;
    const dniInput = el.querySelector('#student-dni-nie') as HTMLInputElement;

    firstInput.value = '  angel ';
    firstInput.dispatchEvent(new Event('input'));
    lastInput.value = 'PEREZ   MUNOZ';
    lastInput.dispatchEvent(new Event('input'));
    dniInput.value = '22222222B';
    dniInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    // First submit displays warning without persisting
    (el.querySelector('.modal-footer button[type="submit"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Posible alumno duplicado en este grupo');
    expect(el.textContent).toContain('Ángel Pérez Muñoz');
    expect(el.textContent).toContain('11111111A');
    expect(await studentsStorage.getByGroupId('group-1')).toHaveLength(1);

    // Explicit confirmation saves the second person without merging
    (el.querySelector('.modal-footer .btn-warning') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    const saved = await studentsStorage.getByGroupIdOrdered('group-1');
    expect(saved).toHaveLength(2);
    expect(saved[0].dniNie).toBe('11111111A');
    expect(saved[1].dniNie).toBe('22222222B');
    expect(saved[1].listOrder).toBe(2);
  });

  it('shows empty state when group has no students and not-found state for nonexistent group', async () => {
    paramMapSubject.next(convertToParamMap({ groupId: 'does-not-exist' }));

    const fixture = TestBed.createComponent(StudentsPage);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Grupo no encontrado');
    expect(el.querySelector('a[href="/grupos"]')).not.toBeNull();

    await groupsStorage.create(makeGroup({ id: 'empty-group', name: '1º DAM' }));
    paramMapSubject.next(convertToParamMap({ groupId: 'empty-group' }));
    await new Promise((resolve) => setTimeout(resolve, 30));
    fixture.detectChanges();

    expect(el.textContent).toContain('1º DAM');
    expect(el.textContent).toContain('Todavía no hay alumnos en este grupo');
  });

  it('keeps state unchanged when persistence fails on student create', async () => {
    await groupsStorage.create(makeGroup({ id: 'group-1' }));
    await studentsService.loadGroupAndStudents('group-1');

    vi.spyOn(studentsStorage, 'createInExistingGroup').mockRejectedValueOnce(
      new Error('Disk write error'),
    );

    await expect(
      studentsService.createStudent('group-1', {
        firstName: 'María',
        lastName: 'Solís',
        dniNie: '',
      }),
    ).rejects.toThrow('Disk write error');

    expect(studentsService.students()).toEqual([]);
  });
});
