import { Injectable, inject, signal } from '@angular/core';
import { AppSettings, DEFAULT_RUBRIC_LEVELS, RubricLevel } from '../../models';
import { SettingsStorageService } from '../persistence';
import { nowIso } from '../utils/date.utils';
import { cloneRubricLevels, validateRubricLevels } from '../utils/rubric.utils';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly settingsStorage = inject(SettingsStorageService);

  readonly rubricLevels = signal<RubricLevel[]>(cloneRubricLevels(DEFAULT_RUBRIC_LEVELS));
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async loadSettings(): Promise<RubricLevel[]> {
    this.loading.set(true);
    this.error.set(null);

    try {
      const stored = await this.settingsStorage.get();
      if (stored) {
        const validation = validateRubricLevels(stored.rubricLevels);
        if (validation.valid) {
          this.rubricLevels.set(validation.normalizedLevels);
          return cloneRubricLevels(validation.normalizedLevels);
        }
      }

      const defaults = cloneRubricLevels(DEFAULT_RUBRIC_LEVELS);
      this.rubricLevels.set(defaults);
      return cloneRubricLevels(defaults);
    } catch {
      this.error.set('No se pudo cargar la configuración de rúbrica desde el almacenamiento local.');
      const fallback = cloneRubricLevels(DEFAULT_RUBRIC_LEVELS);
      this.rubricLevels.set(fallback);
      return cloneRubricLevels(fallback);
    } finally {
      this.loading.set(false);
    }
  }

  async getConfiguredRubricLevels(): Promise<RubricLevel[]> {
    return this.loadSettings();
  }

  getRubricLevelsSnapshot(): RubricLevel[] {
    return cloneRubricLevels(this.rubricLevels());
  }

  async updateRubricLevels(levels: readonly RubricLevel[]): Promise<RubricLevel[]> {
    const validation = validateRubricLevels(levels);
    if (!validation.valid) {
      throw new Error(validation.errors.join(' '));
    }

    const settings: AppSettings = {
      id: 'default',
      rubricLevels: cloneRubricLevels(validation.normalizedLevels),
      updatedAt: nowIso(),
    };

    await this.settingsStorage.save(settings);
    this.rubricLevels.set(cloneRubricLevels(validation.normalizedLevels));
    return cloneRubricLevels(validation.normalizedLevels);
  }

  async resetRubricLevels(): Promise<RubricLevel[]> {
    return this.updateRubricLevels(DEFAULT_RUBRIC_LEVELS);
  }
}
