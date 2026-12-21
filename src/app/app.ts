import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NotificationService } from './core/services/notification.service';
import { PrivacyNotice } from './shared/components/privacy-notice/privacy-notice';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PrivacyNotice],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly notifications = inject(NotificationService);

  protected dismissNotification(id: number): void {
    this.notifications.dismiss(id);
  }
}
