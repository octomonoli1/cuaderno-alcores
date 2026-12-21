import { Component, computed, inject, output, signal } from '@angular/core';
import {
  CRITERIA_TEMPLATE_FILENAME,
  CriteriaImportResult,
  ExcelImportService,
  ParsedCriterionRow,
} from '../../../core/services/excel-import.service';
import { NotificationService } from '../../../core/services/notification.service';

export interface ImportedCriteriaPayload {
  criteria: Array<{ description: string; notes: string }>;
  summaryMessage: string;
}

@Component({
  selector: 'app-criteria-import-panel',
  templateUrl: './criteria-import-panel.html',
  styleUrl: './criteria-import-panel.css',
})
export class CriteriaImportPanel {
  private readonly excelImport = inject(ExcelImportService);
  private readonly notifications = inject(NotificationService);

  readonly imported = output<ImportedCriteriaPayload>();
  readonly cancelled = output<void>();

  protected readonly templateFilename = CRITERIA_TEMPLATE_FILENAME;
  protected readonly processing = signal(false);
  protected readonly downloadingTemplate = signal(false);
  protected readonly parseResult = signal<CriteriaImportResult | null>(null);

  protected readonly validRows = computed<ParsedCriterionRow[]>(() => {
    const result = this.parseResult();
    if (!result || !result.ok) {
      return [];
    }
    return result.rows.filter((row) => row.status === 'valid');
  });

  protected async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.processing.set(true);
    this.parseResult.set(null);

    try {
      const result = await this.excelImport.parseCriteriaFile(file);
      this.parseResult.set(result);
    } catch {
      this.parseResult.set({
        ok: false,
        fileName: file.name,
        error: 'No se pudo procesar el archivo seleccionado.',
      });
    } finally {
      this.processing.set(false);
      // Reset input so selecting the same file again triggers change event.
      input.value = '';
    }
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

  protected confirmImport(): void {
    const result = this.parseResult();
    if (!result || !result.ok || result.summary.validCount === 0) {
      return;
    }

    const criteria = this.validRows().map((row) => ({
      description: row.description,
      notes: row.notes ?? '',
    }));

    const parts: string[] = [
      criteria.length === 1
        ? '1 criterio importado'
        : `${criteria.length} criterios importados`,
    ];
    if (result.summary.invalidCount > 0) {
      parts.push(
        result.summary.invalidCount === 1
          ? '1 fila inválida omitida'
          : `${result.summary.invalidCount} filas inválidas omitidas`,
      );
    }
    if (result.summary.emptyRowCount > 0) {
      parts.push(
        result.summary.emptyRowCount === 1
          ? '1 fila vacía omitida'
          : `${result.summary.emptyRowCount} filas vacías omitidas`,
      );
    }
    if (result.summary.exampleRowCount > 0) {
      parts.push(
        result.summary.exampleRowCount === 1
          ? '1 fila de ejemplo omitida'
          : `${result.summary.exampleRowCount} filas de ejemplo omitidas`,
      );
    }

    this.parseResult.set(null);
    this.imported.emit({
      criteria,
      summaryMessage: `${parts.join(' · ')}. Guarda la tarea para confirmar los cambios.`,
    });
  }

  protected cancelImport(): void {
    this.parseResult.set(null);
    this.cancelled.emit();
  }

  protected clearPreview(): void {
    this.parseResult.set(null);
  }
}
