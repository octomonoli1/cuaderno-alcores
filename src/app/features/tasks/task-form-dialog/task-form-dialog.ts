import {
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
} from '@angular/forms';
import {
  CRITERIA_TEMPLATE_FILENAME,
  ExcelImportService,
} from '../../../core/services/excel-import.service';
import { NotificationService } from '../../../core/services/notification.service';
import { generateId } from '../../../core/utils/id.utils';
import { EvaluableTask, EvaluationType, Group } from '../../../models';
import {
  CriteriaImportPanel,
  ImportedCriteriaPayload,
} from '../criteria-import-panel/criteria-import-panel';
import { CriterionDraft, TaskFormValue } from '../tasks.service';

function nonBlankValidator(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { required: true };
}

@Component({
  selector: 'app-task-form-dialog',
  imports: [ReactiveFormsModule, CriteriaImportPanel],
  templateUrl: './task-form-dialog.html',
  styleUrl: './task-form-dialog.css',
})
export class TaskFormDialog {
  private readonly excelImport = inject(ExcelImportService);
  private readonly notifications = inject(NotificationService);

  @ViewChild('newCriterionInput')
  private newCriterionInput?: ElementRef<HTMLInputElement>;

  readonly groups = input.required<readonly Group[]>();
  readonly defaultGroupId = input<string>('');
  readonly task = input<EvaluableTask | null>(null);
  readonly openImportInitially = input(false);
  readonly saving = input(false);
  readonly errorMessage = input<string | null>(null);

  readonly saved = output<TaskFormValue>();
  readonly cancelled = output<void>();

  protected readonly templateFilename = CRITERIA_TEMPLATE_FILENAME;
  protected readonly isEditing = computed(() => this.task() !== null);

  protected readonly criteria = signal<CriterionDraft[]>([]);
  protected readonly newDescription = signal('');
  protected readonly newNotes = signal('');
  protected readonly newCriterionError = signal<string | null>(null);
  protected readonly criteriaError = signal<string | null>(null);
  protected readonly showImportPanel = signal(false);
  protected readonly importFeedback = signal<string | null>(null);
  protected readonly downloadingTemplate = signal(false);

  protected readonly form = new FormGroup({
    groupId: new FormControl('', {
      nonNullable: true,
      validators: [nonBlankValidator],
    }),
    module: new FormControl('', {
      nonNullable: true,
      validators: [nonBlankValidator],
    }),
    title: new FormControl('', {
      nonNullable: true,
      validators: [nonBlankValidator],
    }),
    evaluationType: new FormControl<EvaluationType | ''>('', {
      nonNullable: true,
      validators: [
        (control: AbstractControl<EvaluationType | ''>): ValidationErrors | null =>
          control.value === 'checklist' || control.value === 'rubric' ? null : { required: true },
      ],
    }),
    description: new FormControl('', {
      nonNullable: true,
    }),
  });

  constructor() {
    effect(() => {
      const current = this.task();
      const defaultGroup = this.defaultGroupId();
      const availableGroups = this.groups();
      const initialGroupId =
        current?.groupId ??
        (defaultGroup && availableGroups.some((g) => g.id === defaultGroup)
          ? defaultGroup
          : availableGroups.length === 1
            ? availableGroups[0].id
            : '');

      this.form.reset({
        groupId: initialGroupId,
        module: current?.module ?? '',
        title: current?.title ?? '',
        evaluationType: current?.evaluationType ?? '',
        description: current?.description ?? '',
      });

      const sortedCriteria = current
        ? [...current.criteria]
            .sort((a, b) => a.order - b.order)
            .map((c) => ({
              id: c.id,
              description: c.description,
              notes: c.notes ?? '',
            }))
        : [];

      this.criteria.set(sortedCriteria);
      this.newDescription.set('');
      this.newNotes.set('');
      this.newCriterionError.set(null);
      this.criteriaError.set(null);
      this.importFeedback.set(null);
      this.showImportPanel.set(this.openImportInitially());
    });
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.saving()) {
      this.cancelled.emit();
    }
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.saving()) {
      this.cancelled.emit();
    }
  }

  protected showFieldError(
    controlName: 'groupId' | 'module' | 'title' | 'evaluationType',
  ): boolean {
    const control = this.form.controls[controlName];
    return control.invalid && (control.touched || control.dirty);
  }

  protected onNewDescriptionInput(event: Event): void {
    this.newDescription.set((event.target as HTMLInputElement).value);
    if (this.newCriterionError()) {
      this.newCriterionError.set(null);
    }
  }

  protected onNewNotesInput(event: Event): void {
    this.newNotes.set((event.target as HTMLInputElement).value);
  }

  protected onNewCriterionKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.addCriterion();
    }
  }

  protected addCriterion(): void {
    const description = this.newDescription().trim();
    const notes = this.newNotes().trim();

    if (!description) {
      this.newCriterionError.set('Introduce la descripción del criterio.');
      this.newCriterionInput?.nativeElement.focus();
      return;
    }

    this.criteria.update((current) => [
      ...current,
      {
        id: generateId(),
        description,
        notes,
      },
    ]);

    this.newDescription.set('');
    this.newNotes.set('');
    this.newCriterionError.set(null);
    this.criteriaError.set(null);
    this.newCriterionInput?.nativeElement.focus();
  }

  protected updateCriterionDescription(id: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.criteria.update((current) =>
      current.map((item) => (item.id === id ? { ...item, description: value } : item)),
    );
    if (this.criteriaError()) {
      this.criteriaError.set(null);
    }
  }

  protected updateCriterionNotes(id: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.criteria.update((current) =>
      current.map((item) => (item.id === id ? { ...item, notes: value } : item)),
    );
  }

  protected removeCriterion(id: string): void {
    this.criteria.update((current) => current.filter((item) => item.id !== id));
    if (this.criteriaError()) {
      this.criteriaError.set(null);
    }
  }

  protected moveCriterion(index: number, direction: 'up' | 'down'): void {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    this.criteria.update((current) => {
      if (targetIndex < 0 || targetIndex >= current.length) {
        return current;
      }
      const next = [...current];
      const moved = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = moved;
      return next;
    });
  }

  protected toggleImportPanel(): void {
    this.showImportPanel.update((value) => !value);
  }

  protected onCriteriaImported(payload: ImportedCriteriaPayload): void {
    const appended: CriterionDraft[] = payload.criteria.map((item) => ({
      id: generateId(),
      description: item.description,
      notes: item.notes,
    }));

    this.criteria.update((current) => [...current, ...appended]);
    this.showImportPanel.set(false);
    this.criteriaError.set(null);
    this.importFeedback.set(payload.summaryMessage);
  }

  protected onImportCancelled(): void {
    this.showImportPanel.set(false);
  }

  protected async downloadTemplate(): Promise<void> {
    if (this.downloadingTemplate()) {
      return;
    }

    this.downloadingTemplate.set(true);
    try {
      await this.excelImport.downloadCriteriaTemplate();
    } catch {
      this.notifications.error('No se pudo generar la plantilla Excel de criterios.');
    } finally {
      this.downloadingTemplate.set(false);
    }
  }

  protected onSubmit(): void {
    if (this.saving()) {
      return;
    }

    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }

    const currentCriteria = this.criteria();
    const invalidIndex = currentCriteria.findIndex((item) => item.description.trim().length === 0);
    if (invalidIndex !== -1) {
      this.criteriaError.set(
        `El criterio ${invalidIndex + 1} tiene la descripción vacía. Complétala o elimínalo antes de guardar.`,
      );
      return;
    }

    const raw = this.form.getRawValue();
    if (raw.evaluationType !== 'checklist' && raw.evaluationType !== 'rubric') {
      return;
    }

    this.saved.emit({
      groupId: raw.groupId.trim(),
      module: raw.module.trim(),
      title: raw.title.trim(),
      description: raw.description.trim(),
      evaluationType: raw.evaluationType,
      criteria: currentCriteria.map((item) => ({
        id: item.id,
        description: item.description.trim(),
        notes: item.notes.trim(),
      })),
    });
  }

  protected onCancel(): void {
    if (!this.saving()) {
      this.cancelled.emit();
    }
  }
}
