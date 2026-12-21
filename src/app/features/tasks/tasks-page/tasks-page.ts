import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { GroupNotFoundError, TaskNotFoundError } from '../../../core/persistence';
import { NotificationService } from '../../../core/services/notification.service';
import { Criterion, EvaluableTask, EvaluationType, Group } from '../../../models';
import { ConfirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { TaskFormDialog } from '../task-form-dialog/task-form-dialog';
import { TaskFormValue, TasksService } from '../tasks.service';

interface TaskDeleteDialogState {
  mode: 'confirm' | 'blocked';
  task: EvaluableTask;
  dependentCorrectionCount: number;
}

@Component({
  selector: 'app-tasks-page',
  imports: [RouterLink, ConfirmDialog, EmptyState, TaskFormDialog],
  templateUrl: './tasks-page.html',
  styleUrl: './tasks-page.css',
})
export class TasksPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tasksService = inject(TasksService);
  private readonly notifications = inject(NotificationService);

  protected readonly groups = this.tasksService.groups;
  protected readonly allTasks = this.tasksService.tasks;
  protected readonly loading = this.tasksService.loading;
  protected readonly error = this.tasksService.error;

  protected readonly selectedGroupId = signal('');
  protected readonly expandedTaskIds = signal<ReadonlySet<string>>(new Set());

  protected readonly formOpen = signal(false);
  protected readonly editingTask = signal<EvaluableTask | null>(null);
  protected readonly openImportOnEdit = signal(false);
  protected readonly savingForm = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly checkingDeleteId = signal<string | null>(null);
  protected readonly deleteDialog = signal<TaskDeleteDialogState | null>(null);
  protected readonly deleting = signal(false);

  private readonly groupMap = computed(() => {
    const map = new Map<string, Group>();
    for (const group of this.groups()) {
      map.set(group.id, group);
    }
    return map;
  });

  protected readonly filteredTasks = computed(() => {
    const groupFilter = this.selectedGroupId();
    const list = this.allTasks();
    if (!groupFilter) {
      return list;
    }
    return list.filter((task) => task.groupId === groupFilter);
  });

  protected readonly taskCountLabel = computed(() => {
    const count = this.filteredTasks().length;
    const isFiltered = this.selectedGroupId().length > 0;
    if (count === 0) {
      return isFiltered ? 'Ninguna tarea en este grupo' : 'Ninguna tarea registrada';
    }
    return count === 1 ? '1 tarea registrada' : `${count} tareas registradas`;
  });

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const groupId = params.get('groupId') ?? '';
      this.selectedGroupId.set(groupId);
    });

    void this.tasksService.loadTasksAndGroups();
  }

  protected retryLoad(): void {
    void this.tasksService.loadTasksAndGroups();
  }

  protected onGroupFilterChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.selectedGroupId.set(value);
  }

  protected clearGroupFilter(): void {
    this.selectedGroupId.set('');
  }

  protected groupLabel(groupId: string): string {
    const group = this.groupMap().get(groupId);
    if (!group) {
      return 'Grupo no disponible';
    }
    return `${group.name} (${group.academicYear})`;
  }

  protected instrumentLabel(type: EvaluationType): string {
    return type === 'checklist' ? 'Lista de cotejo' : 'Rúbrica';
  }

  protected criteriaCountLabel(count: number): string {
    return count === 1 ? '1 criterio' : `${count} criterios`;
  }

  protected sortedCriteria(task: EvaluableTask): Criterion[] {
    return [...task.criteria].sort((a, b) => a.order - b.order);
  }

  protected isExpanded(taskId: string): boolean {
    return this.expandedTaskIds().has(taskId);
  }

  protected toggleCriteria(taskId: string): void {
    this.expandedTaskIds.update((current) => {
      const next = new Set(current);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  }

  protected openCreateDialog(): void {
    this.editingTask.set(null);
    this.openImportOnEdit.set(false);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected openEditDialog(task: EvaluableTask, withImport = false): void {
    this.editingTask.set(task);
    this.openImportOnEdit.set(withImport);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected closeFormDialog(): void {
    if (this.savingForm()) {
      return;
    }
    this.formOpen.set(false);
    this.editingTask.set(null);
    this.openImportOnEdit.set(false);
    this.formError.set(null);
  }

  protected async saveTask(value: TaskFormValue): Promise<void> {
    this.savingForm.set(true);
    this.formError.set(null);
    const current = this.editingTask();

    try {
      if (current) {
        const updated = await this.tasksService.updateTask(current.id, value);
        this.formOpen.set(false);
        this.editingTask.set(null);
        this.openImportOnEdit.set(false);
        this.notifications.success(`Tarea «${updated.title}» actualizada correctamente.`);
      } else {
        const created = await this.tasksService.createTask(value);
        this.formOpen.set(false);
        this.editingTask.set(null);
        this.openImportOnEdit.set(false);
        this.notifications.success(`Tarea «${created.title}» creada correctamente.`);
      }
    } catch (err) {
      if (err instanceof GroupNotFoundError) {
        this.formError.set('El grupo seleccionado ya no existe.');
        void this.tasksService.loadTasksAndGroups();
      } else if (err instanceof TaskNotFoundError) {
        this.formError.set('La tarea ya no existe en el almacenamiento local.');
        void this.tasksService.loadTasksAndGroups();
      } else if (
        err instanceof Error &&
        (err.message.startsWith('El ') ||
          err.message.startsWith('La ') ||
          err.message.startsWith('Selecciona '))
      ) {
        this.formError.set(err.message);
      } else {
        this.formError.set(
          'No se pudo guardar la tarea en el almacenamiento local. Inténtalo de nuevo.',
        );
      }
    } finally {
      this.savingForm.set(false);
    }
  }

  protected async requestDelete(task: EvaluableTask): Promise<void> {
    if (this.checkingDeleteId() !== null || this.deleting()) {
      return;
    }

    this.checkingDeleteId.set(task.id);
    try {
      const summary = await this.tasksService.getDeletionSummary(task.id);
      if (!summary.exists) {
        this.notifications.info('La tarea seleccionada ya no existe.');
        await this.tasksService.loadTasksAndGroups();
        return;
      }

      this.deleteDialog.set({
        mode: summary.dependentCorrectionCount > 0 ? 'blocked' : 'confirm',
        task,
        dependentCorrectionCount: summary.dependentCorrectionCount,
      });
    } catch {
      this.notifications.error(
        'No se pudieron comprobar las correcciones asociadas a la tarea en IndexedDB.',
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
      const result = await this.tasksService.deleteTask(dialog.task.id);
      if (result.deleted) {
        this.deleteDialog.set(null);
        this.notifications.success(`Tarea «${dialog.task.title}» eliminada correctamente.`);
        return;
      }

      if (result.reason === 'not-found') {
        this.deleteDialog.set(null);
        this.notifications.info('La tarea ya no estaba registrada.');
        return;
      }

      this.deleteDialog.set({
        mode: 'blocked',
        task: dialog.task,
        dependentCorrectionCount: result.dependentCorrectionCount,
      });
    } catch {
      this.notifications.error(
        'No se pudo eliminar la tarea. Ningún registro ha sido modificado.',
      );
    } finally {
      this.deleting.set(false);
    }
  }

  protected formatDeleteMessage(dialog: TaskDeleteDialogState): string {
    if (dialog.mode === 'blocked') {
      const corrLabel =
        dialog.dependentCorrectionCount === 1
          ? '1 corrección asociada'
          : `${dialog.dependentCorrectionCount} correcciones asociadas`;
      return `No se puede eliminar la tarea «${dialog.task.title}» porque tiene ${corrLabel}.`;
    }
    return `¿Seguro que quieres eliminar la tarea «${dialog.task.title}»? Esta acción no se puede deshacer.`;
  }

  protected formatDeleteDetail(dialog: TaskDeleteDialogState): string | null {
    if (dialog.mode === 'blocked') {
      return 'Las correcciones nunca se eliminan en cascada para proteger el historial. Cuando esté disponible la vista de historial podrás consultarlas directamente desde este aviso.';
    }
    return 'Esta tarea no tiene correcciones asociadas.';
  }
}
