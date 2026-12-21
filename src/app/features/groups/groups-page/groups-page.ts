import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GroupListItem, GroupNotFoundError } from '../../../core/persistence';
import { NotificationService } from '../../../core/services/notification.service';
import { Group } from '../../../models';
import { ConfirmDialog } from '../../../shared/components/confirm-dialog/confirm-dialog';
import { EmptyState } from '../../../shared/components/empty-state/empty-state';
import { GroupFormDialog } from '../group-form-dialog/group-form-dialog';
import { GroupFormValue, GroupsService } from '../groups.service';

interface GroupDeleteDialogState {
  mode: 'confirm' | 'blocked';
  group: Group;
  studentCount: number;
  taskCount: number;
  dependentCorrectionCount: number;
}

@Component({
  selector: 'app-groups-page',
  imports: [RouterLink, ConfirmDialog, EmptyState, GroupFormDialog],
  templateUrl: './groups-page.html',
  styleUrl: './groups-page.css',
})
export class GroupsPage implements OnInit {
  private readonly groupsService = inject(GroupsService);
  private readonly notifications = inject(NotificationService);

  protected readonly items = this.groupsService.items;
  protected readonly loading = this.groupsService.loading;
  protected readonly error = this.groupsService.error;

  protected readonly formOpen = signal(false);
  protected readonly editingGroup = signal<Group | null>(null);
  protected readonly savingForm = signal(false);
  protected readonly formError = signal<string | null>(null);

  protected readonly checkingDeleteId = signal<string | null>(null);
  protected readonly deleteDialog = signal<GroupDeleteDialogState | null>(null);
  protected readonly deleting = signal(false);

  protected readonly groupCountLabel = computed(() => {
    const count = this.items().length;
    if (count === 0) {
      return 'Ningún grupo registrado';
    }
    return count === 1 ? '1 grupo registrado' : `${count} grupos registrados`;
  });

  ngOnInit(): void {
    void this.groupsService.loadGroups();
  }

  protected retryLoad(): void {
    void this.groupsService.loadGroups();
  }

  protected openCreateDialog(): void {
    this.editingGroup.set(null);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected openEditDialog(group: Group): void {
    this.editingGroup.set(group);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected closeFormDialog(): void {
    if (this.savingForm()) {
      return;
    }
    this.formOpen.set(false);
    this.editingGroup.set(null);
    this.formError.set(null);
  }

  protected async saveGroup(value: GroupFormValue): Promise<void> {
    this.savingForm.set(true);
    this.formError.set(null);
    const current = this.editingGroup();

    try {
      if (current) {
        const updated = await this.groupsService.updateGroup(current.id, value);
        this.formOpen.set(false);
        this.editingGroup.set(null);
        this.notifications.success(`Grupo «${updated.name}» actualizado correctamente.`);
      } else {
        const created = await this.groupsService.createGroup(value);
        this.formOpen.set(false);
        this.editingGroup.set(null);
        this.notifications.success(`Grupo «${created.name}» creado correctamente.`);
      }
    } catch (err) {
      if (err instanceof GroupNotFoundError) {
        this.formError.set('El grupo ya no existe en el almacenamiento local.');
        void this.groupsService.loadGroups();
      } else if (err instanceof Error && err.message.startsWith('El ')) {
        this.formError.set(err.message);
      } else {
        this.formError.set(
          'No se pudo guardar el grupo en el almacenamiento local. Inténtalo de nuevo.',
        );
      }
    } finally {
      this.savingForm.set(false);
    }
  }

  protected async requestDelete(item: GroupListItem): Promise<void> {
    if (this.checkingDeleteId() !== null || this.deleting()) {
      return;
    }

    this.checkingDeleteId.set(item.group.id);
    try {
      const summary = await this.groupsService.getDeletionSummary(item.group.id);
      if (!summary.exists) {
        this.notifications.info('El grupo seleccionado ya no existe.');
        await this.groupsService.loadGroups();
        return;
      }

      this.deleteDialog.set({
        mode: summary.dependentCorrectionCount > 0 ? 'blocked' : 'confirm',
        group: item.group,
        studentCount: summary.studentCount,
        taskCount: summary.taskCount,
        dependentCorrectionCount: summary.dependentCorrectionCount,
      });
    } catch {
      this.notifications.error(
        'No se pudieron comprobar las dependencias del grupo en IndexedDB.',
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
      const result = await this.groupsService.deleteGroup(dialog.group.id);
      if (result.deleted) {
        this.deleteDialog.set(null);
        this.notifications.success(this.formatDeletedMessage(dialog.group.name, result));
        return;
      }

      if (result.reason === 'not-found') {
        this.deleteDialog.set(null);
        this.notifications.info('El grupo ya no estaba registrado.');
        return;
      }

      this.deleteDialog.set({
        mode: 'blocked',
        group: dialog.group,
        studentCount: result.studentCount,
        taskCount: result.taskCount,
        dependentCorrectionCount: result.dependentCorrectionCount,
      });
    } catch {
      this.notifications.error(
        'No se pudo eliminar el grupo. Ningún registro ha sido modificado.',
      );
    } finally {
      this.deleting.set(false);
    }
  }

  protected formatStudentCount(count: number): string {
    return count === 1 ? '1 alumno' : `${count} alumnos`;
  }

  protected formatTaskCount(count: number): string {
    return count === 1 ? '1 tarea' : `${count} tareas`;
  }

  protected formatDeleteMessage(dialog: GroupDeleteDialogState): string {
    if (dialog.mode === 'blocked') {
      const corrLabel =
        dialog.dependentCorrectionCount === 1
          ? '1 corrección asociada'
          : `${dialog.dependentCorrectionCount} correcciones asociadas`;
      return `No se puede eliminar el grupo «${dialog.group.name}» porque tiene ${corrLabel} (de forma directa o a través de sus alumnos o tareas).`;
    }
    return `¿Seguro que quieres eliminar el grupo «${dialog.group.name}» (${dialog.group.academicYear})? Esta acción no se puede deshacer.`;
  }

  protected formatDeleteDetail(dialog: GroupDeleteDialogState): string | null {
    if (dialog.mode === 'blocked') {
      return 'Las correcciones nunca se eliminan en cascada para proteger el historial. Cuando esté disponible la vista de historial podrás consultarlas directamente desde este aviso.';
    }

    const parts: string[] = [];
    if (dialog.studentCount > 0) {
      parts.push(this.formatStudentCount(dialog.studentCount));
    }
    if (dialog.taskCount > 0) {
      parts.push(this.formatTaskCount(dialog.taskCount));
    }
    if (parts.length === 0) {
      return 'Este grupo no tiene alumnos, tareas ni correcciones asociadas.';
    }
    return `También se eliminarán de forma atómica: ${parts.join(' y ')} sin correcciones asociadas.`;
  }

  private formatDeletedMessage(
    groupName: string,
    result: { deletedStudentsCount: number; deletedTasksCount: number },
  ): string {
    const extras: string[] = [];
    if (result.deletedStudentsCount > 0) {
      extras.push(this.formatStudentCount(result.deletedStudentsCount));
    }
    if (result.deletedTasksCount > 0) {
      extras.push(this.formatTaskCount(result.deletedTasksCount));
    }
    if (extras.length === 0) {
      return `Grupo «${groupName}» eliminado correctamente.`;
    }
    return `Grupo «${groupName}» eliminado junto con ${extras.join(' y ')}.`;
  }
}
