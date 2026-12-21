import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { GroupNotFoundError, StudentNotFoundError } from '../../../core/persistence';
import { NotificationService } from '../../../core/services/notification.service';
import { Student } from '../../../models';
import { ConfirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { StudentFormDialog } from '../student-form-dialog/student-form-dialog';
import { StudentFormValue, StudentsService } from '../students.service';

interface StudentDeleteDialogState {
  mode: 'confirm' | 'blocked';
  student: Student;
  dependentCorrectionCount: number;
}

@Component({
  selector: 'app-students-page',
  imports: [RouterLink, ConfirmDialog, EmptyState, StudentFormDialog],
  templateUrl: './students-page.html',
  styleUrl: './students-page.css',
})
export class StudentsPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly studentsService = inject(StudentsService);
  private readonly notifications = inject(NotificationService);

  protected readonly groupId = signal('');
  protected readonly group = this.studentsService.group;
  protected readonly students = this.studentsService.students;
  protected readonly loading = this.studentsService.loading;
  protected readonly notFound = this.studentsService.notFound;
  protected readonly error = this.studentsService.error;

  protected readonly formOpen = signal(false);
  protected readonly editingStudent = signal<Student | null>(null);
  protected readonly savingForm = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly reorderingId = signal<string | null>(null);
  protected readonly checkingDeleteId = signal<string | null>(null);
  protected readonly deleteDialog = signal<StudentDeleteDialogState | null>(null);
  protected readonly deleting = signal(false);

  protected readonly studentCountLabel = computed(() => {
    const count = this.students().length;
    if (count === 0) {
      return 'Sin alumnos todavía';
    }
    return count === 1 ? '1 alumno en el grupo' : `${count} alumnos en el grupo`;
  });

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const nextGroupId = params.get('groupId') ?? '';
      this.groupId.set(nextGroupId);
      this.formOpen.set(false);
      this.editingStudent.set(null);
      this.deleteDialog.set(null);
      void this.studentsService.loadGroupAndStudents(nextGroupId);
    });
  }

  protected retryLoad(): void {
    const currentId = this.groupId();
    if (currentId) {
      void this.studentsService.loadGroupAndStudents(currentId);
    }
  }

  protected openCreateDialog(): void {
    this.editingStudent.set(null);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected openEditDialog(student: Student): void {
    this.editingStudent.set(student);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected closeFormDialog(): void {
    if (this.savingForm()) {
      return;
    }
    this.formOpen.set(false);
    this.editingStudent.set(null);
    this.formError.set(null);
  }

  protected async saveStudent(value: StudentFormValue): Promise<void> {
    const currentGroupId = this.groupId();
    if (!currentGroupId) {
      return;
    }

    this.savingForm.set(true);
    this.formError.set(null);
    const current = this.editingStudent();

    try {
      if (current) {
        const updated = await this.studentsService.updateStudent(current.id, value);
        this.formOpen.set(false);
        this.editingStudent.set(null);
        this.notifications.success(
          `Alumno «${updated.firstName} ${updated.lastName}» actualizado correctamente.`,
        );
      } else {
        const created = await this.studentsService.createStudent(currentGroupId, value);
        this.formOpen.set(false);
        this.editingStudent.set(null);
        this.notifications.success(
          `Alumno «${created.firstName} ${created.lastName}» añadido correctamente.`,
        );
      }
    } catch (err) {
      if (err instanceof GroupNotFoundError) {
        this.formOpen.set(false);
        this.editingStudent.set(null);
        void this.studentsService.loadGroupAndStudents(currentGroupId);
        this.notifications.error('El grupo seleccionado ya no existe.');
      } else if (err instanceof StudentNotFoundError) {
        this.formError.set('El alumno ya no existe en el almacenamiento local.');
        void this.studentsService.loadGroupAndStudents(currentGroupId);
      } else if (err instanceof Error && (err.message.startsWith('El ') || err.message.startsWith('Los '))) {
        this.formError.set(err.message);
      } else {
        this.formError.set(
          'No se pudo guardar el alumno en el almacenamiento local. Inténtalo de nuevo.',
        );
      }
    } finally {
      this.savingForm.set(false);
    }
  }

  protected async moveStudent(student: Student, direction: 'up' | 'down'): Promise<void> {
    if (this.reorderingId() !== null) {
      return;
    }

    this.reorderingId.set(student.id);
    try {
      await this.studentsService.moveStudent(student.groupId, student.id, direction);
    } catch {
      this.notifications.error('No se pudo cambiar el orden del alumno.');
    } finally {
      this.reorderingId.set(null);
    }
  }

  protected async requestDelete(student: Student): Promise<void> {
    if (this.checkingDeleteId() !== null || this.deleting()) {
      return;
    }

    this.checkingDeleteId.set(student.id);
    try {
      const summary = await this.studentsService.getDeletionSummary(student.id);
      if (!summary.exists) {
        this.notifications.info('El alumno seleccionado ya no existe.');
        await this.studentsService.loadGroupAndStudents(this.groupId());
        return;
      }

      this.deleteDialog.set({
        mode: summary.dependentCorrectionCount > 0 ? 'blocked' : 'confirm',
        student,
        dependentCorrectionCount: summary.dependentCorrectionCount,
      });
    } catch {
      this.notifications.error(
        'No se pudieron comprobar las correcciones asociadas al alumno en IndexedDB.',
      );
    } finally {
      this.checkingDeleteId.set(null);
    }
  }

  protected closeDeleteDialog(): void {
    if (this.deleting()) {
      return;
    }
    this.deleteDialog.set(null);
  }

  protected async confirmDelete(): Promise<void> {
    const dialog = this.deleteDialog();
    if (!dialog || dialog.mode !== 'confirm' || this.deleting()) {
      return;
    }

    this.deleting.set(true);
    try {
      const result = await this.studentsService.deleteStudent(dialog.student.id);
      if (result.deleted) {
        this.deleteDialog.set(null);
        this.notifications.success(
          `Alumno «${dialog.student.firstName} ${dialog.student.lastName}» eliminado correctamente.`,
        );
        return;
      }

      if (result.reason === 'not-found') {
        this.deleteDialog.set(null);
        this.notifications.info('El alumno ya no estaba registrado.');
        return;
      }

      this.deleteDialog.set({
        mode: 'blocked',
        student: dialog.student,
        dependentCorrectionCount: result.dependentCorrectionCount,
      });
    } catch {
      this.notifications.error(
        'No se pudo eliminar el alumno. Ningún registro ha sido modificado.',
      );
    } finally {
      this.deleting.set(false);
    }
  }

  protected formatDeleteMessage(dialog: StudentDeleteDialogState): string {
    const fullName = `${dialog.student.firstName} ${dialog.student.lastName}`;
    if (dialog.mode === 'blocked') {
      const corrLabel =
        dialog.dependentCorrectionCount === 1
          ? '1 corrección asociada'
          : `${dialog.dependentCorrectionCount} correcciones asociadas`;
      return `No se puede eliminar a «${fullName}» porque tiene ${corrLabel}.`;
    }
    return `¿Seguro que quieres eliminar a «${fullName}» de este grupo? Esta acción no se puede deshacer.`;
  }

  protected formatDeleteDetail(dialog: StudentDeleteDialogState): string | null {
    if (dialog.mode === 'blocked') {
      return 'Las correcciones nunca se eliminan en cascada para proteger el historial. Cuando esté disponible la vista de historial podrás consultarlas directamente desde este aviso.';
    }
    return 'Este alumno no tiene correcciones asociadas.';
  }
}
