import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { NotificationService } from './core/services/notification.service';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('creates the app shell with navigation and privacy notice', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand-name')?.textContent).toContain('Cuaderno Alcores');
    const navHrefs = Array.from(compiled.querySelectorAll('a.nav-link')).map((link) =>
      link.getAttribute('href'),
    );
    expect(navHrefs).toEqual(['/grupos', '/tareas']);
    expect(compiled.querySelector('app-privacy-notice')?.textContent).toContain('IndexedDB');
  });

  it('renders and dismisses notification messages', async () => {
    const fixture = TestBed.createComponent(App);
    const notifications = TestBed.inject(NotificationService);
    notifications.success('Operación completada', 0);

    fixture.detectChanges();
    await fixture.whenStable();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.notification-item')?.textContent).toContain(
      'Operación completada',
    );

    const dismissBtn = compiled.querySelector('.notification-item button') as HTMLButtonElement;
    dismissBtn.click();
    fixture.detectChanges();

    expect(compiled.querySelector('.notification-item')).toBeNull();
  });
});
