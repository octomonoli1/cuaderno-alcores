import { Component, HostListener, input, output } from '@angular/core';

export type ConfirmDialogTone = 'danger' | 'primary' | 'info' | 'warning';

@Component({
  selector: 'app-confirm-dialog',
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.css',
})
export class ConfirmDialog {
  readonly title = input.required<string>();
  readonly message = input.required<string>();
  readonly detail = input<string | null>(null);
  readonly confirmLabel = input('Confirmar');
  readonly cancelLabel = input('Cancelar');
  readonly tone = input<ConfirmDialogTone>('danger');
  readonly showConfirm = input(true);
  readonly busy = input(false);

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.busy()) {
      this.cancelled.emit();
    }
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.busy()) {
      this.cancelled.emit();
    }
  }

  protected onConfirm(): void {
    if (!this.busy()) {
      this.confirmed.emit();
    }
  }

  protected onCancel(): void {
    if (!this.busy()) {
      this.cancelled.emit();
    }
  }
}
