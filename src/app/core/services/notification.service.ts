import { Injectable, signal } from '@angular/core';

export type NotificationType = 'success' | 'error' | 'warning' | 'info';

export interface NotificationMessage {
  id: number;
  type: NotificationType;
  text: string;
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  readonly messages = signal<NotificationMessage[]>([]);

  success(text: string, durationMs = 4000): void {
    this.show('success', text, durationMs);
  }

  error(text: string, durationMs = 7000): void {
    this.show('error', text, durationMs);
  }

  warning(text: string, durationMs = 6000): void {
    this.show('warning', text, durationMs);
  }

  info(text: string, durationMs = 4000): void {
    this.show('info', text, durationMs);
  }

  dismiss(id: number): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this.messages.update((current) => current.filter((msg) => msg.id !== id));
  }

  clear(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.messages.set([]);
  }

  private show(type: NotificationType, text: string, durationMs: number): void {
    const id = this.nextId++;
    this.messages.update((current) => [...current, { id, type, text }]);

    if (durationMs > 0) {
      const timer = setTimeout(() => {
        this.dismiss(id);
      }, durationMs);
      this.timers.set(id, timer);
    }
  }
}
