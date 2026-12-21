import { Injectable, inject } from '@angular/core';
import { AppSettings } from '../../models';
import { DatabaseService } from './database.service';
import { STORES } from './db-schema';

const DEFAULT_SETTINGS_ID: AppSettings['id'] = 'default';

@Injectable({ providedIn: 'root' })
export class SettingsStorageService {
  private readonly db = inject(DatabaseService);

  get(): Promise<AppSettings | undefined> {
    return this.db.getById<AppSettings>(STORES.settings, DEFAULT_SETTINGS_ID);
  }

  save(settings: AppSettings): Promise<void> {
    return this.db.put(STORES.settings, settings);
  }

  clear(): Promise<void> {
    return this.db.clear(STORES.settings);
  }
}
