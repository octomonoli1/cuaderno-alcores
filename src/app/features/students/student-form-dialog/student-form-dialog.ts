import { Component, HostListener, computed, effect, input, output, signal } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
} from '@angular/forms';
import { findDuplicateStudents } from '../../../core/utils/normalize.utils';
import { Student } from '../../../models';
import { StudentFormValue } from '../students.service';

function nonBlankValidator(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { required: true };
}

@Component({
  selector: 'app-student-form-dialog',
  imports: [ReactiveFormsModule],
  templateUrl: './student-form-dialog.html',
  styleUrl: './student-form-dialog.css',
})
export class StudentFormDialog {
  readonly groupId = input.required<string>();
  readonly student = input<Student | null>(null);
  readonly existingStudents = input<readonly Student[]>([]);
  readonly saving = input(false);
  readonly errorMessage = input<string | null>(null);

  readonly saved = output<StudentFormValue>();
  readonly cancelled = output<void>();

  protected readonly isEditing = computed(() => this.student() !== null);
  protected readonly duplicateWarning = signal<Student[]>([]);

  protected readonly form = new FormGroup({
    firstName: new FormControl('', {
      nonNullable: true,
      validators: [nonBlankValidator],
    }),
    lastName: new FormControl('', {
      nonNullable: true,
      validators: [nonBlankValidator],
    }),
    dniNie: new FormControl('', {
      nonNullable: true,
    }),
  });

  constructor() {
    effect(() => {
      const current = this.student();
      this.form.reset({
        firstName: current?.firstName ?? '',
        lastName: current?.lastName ?? '',
        dniNie: current?.dniNie ?? '',
      });
      this.duplicateWarning.set([]);
    });

    this.form.controls.firstName.valueChanges.subscribe(() => {
      if (this.duplicateWarning().length > 0) {
        this.duplicateWarning.set([]);
      }
    });

    this.form.controls.lastName.valueChanges.subscribe(() => {
      if (this.duplicateWarning().length > 0) {
        this.duplicateWarning.set([]);
      }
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

  protected showFieldError(controlName: 'firstName' | 'lastName'): boolean {
    const control = this.form.controls[controlName];
    return control.invalid && (control.touched || control.dirty);
  }

  protected onSubmit(): void {
    if (this.saving()) {
      return;
    }

    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }

    const raw = this.form.getRawValue();
    const cleaned: StudentFormValue = {
      firstName: raw.firstName.trim(),
      lastName: raw.lastName.trim(),
      dniNie: raw.dniNie.trim(),
    };

    if (this.duplicateWarning().length === 0) {
      const matches = findDuplicateStudents(
        this.existingStudents(),
        this.groupId(),
        cleaned.firstName,
        cleaned.lastName,
        this.student()?.id,
      );

      if (matches.length > 0) {
        this.duplicateWarning.set(matches);
        return;
      }
    }

    this.saved.emit(cleaned);
  }

  protected onConfirmDuplicateSave(): void {
    if (this.saving()) {
      return;
    }
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }
    const raw = this.form.getRawValue();
    this.saved.emit({
      firstName: raw.firstName.trim(),
      lastName: raw.lastName.trim(),
      dniNie: raw.dniNie.trim(),
    });
  }

  protected onCancel(): void {
    if (!this.saving()) {
      this.cancelled.emit();
    }
  }

  protected formatDuplicateLabel(student: Student): string {
    const base = `${student.firstName} ${student.lastName}`;
    return student.dniNie ? `${base} (DNI/NIE: ${student.dniNie})` : base;
  }
}
