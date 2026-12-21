import { Component, HostListener, computed, effect, input, output } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors } from '@angular/forms';
import { Group } from '../../../models';
import { GroupFormValue } from '../groups.service';

function nonBlankValidator(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim().length > 0 ? null : { required: true };
}

@Component({
  selector: 'app-group-form-dialog',
  imports: [ReactiveFormsModule],
  templateUrl: './group-form-dialog.html',
  styleUrl: './group-form-dialog.css',
})
export class GroupFormDialog {
  readonly group = input<Group | null>(null);
  readonly saving = input(false);
  readonly errorMessage = input<string | null>(null);

  readonly saved = output<GroupFormValue>();
  readonly cancelled = output<void>();

  protected readonly isEditing = computed(() => this.group() !== null);

  protected readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [nonBlankValidator],
    }),
    academicYear: new FormControl('', {
      nonNullable: true,
      validators: [nonBlankValidator],
    }),
  });

  constructor() {
    effect(() => {
      const current = this.group();
      this.form.reset({
        name: current?.name ?? '',
        academicYear: current?.academicYear ?? '',
      });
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

  protected showFieldError(controlName: 'name' | 'academicYear'): boolean {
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
    this.saved.emit({
      name: raw.name.trim(),
      academicYear: raw.academicYear.trim(),
    });
  }

  protected onCancel(): void {
    if (!this.saving()) {
      this.cancelled.emit();
    }
  }
}
