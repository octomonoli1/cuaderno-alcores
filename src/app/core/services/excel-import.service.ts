import { Injectable } from '@angular/core';
import { normalizeForComparison, normalizeWhitespace } from '../utils/normalize.utils';

export const CRITERIA_TEMPLATE_FILENAME = 'plantilla-criterios.xlsx';
export const CRITERIA_EXAMPLE_PREFIX = '[EJEMPLO]';

export type CriteriaImportRowStatus = 'valid' | 'invalid' | 'example';

export interface ParsedCriterionRow {
  rowNumber: number;
  status: CriteriaImportRowStatus;
  description: string;
  notes?: string;
  issue?: string;
}

export interface CriteriaImportSummary {
  validCount: number;
  invalidCount: number;
  emptyRowCount: number;
  exampleRowCount: number;
}

export type CriteriaImportResult =
  | {
      ok: true;
      fileName: string;
      sheetName: string;
      headerRowNumber: number;
      detectedDescriptionHeader: string;
      detectedNotesHeader: string | null;
      rows: ParsedCriterionRow[];
      summary: CriteriaImportSummary;
    }
  | {
      ok: false;
      fileName: string;
      error: string;
    };

const DESCRIPTION_HEADER_ALIASES = new Set([
  'descripcion',
  'description',
  'criterio',
  'descripcion del criterio',
  'enunciado',
  'texto',
]);

const NOTES_HEADER_ALIASES = new Set([
  'observaciones',
  'observacion',
  'notas',
  'nota',
  'instrucciones',
  'comentarios',
  'comentario',
  'notes',
  'observations',
]);

const MAX_HEADER_SCAN_ROWS = 10;

interface HeaderMatch {
  rowIndex: number;
  descriptionCol: number;
  notesCol: number | null;
  descriptionHeader: string;
  notesHeader: string | null;
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return normalizeWhitespace(String(value));
}

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

function decodeCsvBytes(buffer: ArrayBuffer): string {
  try {
    return stripBom(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
  } catch {
    return stripBom(new TextDecoder('windows-1252').decode(buffer));
  }
}

function detectCsvDelimiter(csvText: string): string {
  const firstNonEmptyLine =
    csvText.split(/\r?\n/).find((line) => line.trim().length > 0) ?? '';
  let semicolons = 0;
  let commas = 0;
  let inQuotes = false;

  for (let i = 0; i < firstNonEmptyLine.length; i++) {
    const ch = firstNonEmptyLine[i];
    if (ch === '"') {
      if (inQuotes && firstNonEmptyLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes) {
      if (ch === ';') {
        semicolons++;
      } else if (ch === ',') {
        commas++;
      }
    }
  }

  return semicolons > commas ? ';' : ',';
}

function detectHeaderRow(rows: readonly (readonly unknown[])[]): HeaderMatch | null {
  const limit = Math.min(rows.length, MAX_HEADER_SCAN_ROWS);

  for (let rowIndex = 0; rowIndex < limit; rowIndex++) {
    const row = rows[rowIndex] ?? [];
    let descriptionCol: number | null = null;
    let notesCol: number | null = null;
    let descriptionHeader = '';
    let notesHeader: string | null = null;

    for (let colIndex = 0; colIndex < row.length; colIndex++) {
      const raw = cellToString(row[colIndex]);
      if (!raw) {
        continue;
      }
      const normalized = normalizeForComparison(raw);

      if (descriptionCol === null && DESCRIPTION_HEADER_ALIASES.has(normalized)) {
        descriptionCol = colIndex;
        descriptionHeader = raw;
      } else if (notesCol === null && NOTES_HEADER_ALIASES.has(normalized)) {
        notesCol = colIndex;
        notesHeader = raw;
      }
    }

    if (descriptionCol !== null) {
      return {
        rowIndex,
        descriptionCol,
        notesCol,
        descriptionHeader,
        notesHeader,
      };
    }
  }

  return null;
}

@Injectable({ providedIn: 'root' })
export class ExcelImportService {
  async parseCriteriaFile(file: File): Promise<CriteriaImportResult> {
    const buffer = await file.arrayBuffer();
    return this.parseCriteriaBuffer(file.name, buffer);
  }

  async parseCriteriaBuffer(fileName: string, buffer: ArrayBuffer): Promise<CriteriaImportResult> {
    const lowerName = fileName.trim().toLowerCase();
    const isXlsx = lowerName.endsWith('.xlsx');
    const isCsv = lowerName.endsWith('.csv');

    if (!isXlsx && !isCsv) {
      return {
        ok: false,
        fileName,
        error: 'Formato no admitido. Selecciona un archivo Excel (.xlsx) o CSV (.csv).',
      };
    }

    if (buffer.byteLength === 0) {
      return {
        ok: false,
        fileName,
        error: 'El archivo seleccionado está vacío.',
      };
    }

    try {
      const XLSX = await import('xlsx');

      const workbook = isCsv
        ? (() => {
            const csvText = decodeCsvBytes(buffer);
            const delimiter = detectCsvDelimiter(csvText);
            return XLSX.read(csvText, {
              type: 'string',
              FS: delimiter,
              raw: true,
            });
          })()
        : XLSX.read(buffer, { type: 'array' });

      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        return {
          ok: false,
          fileName,
          error: 'El archivo no contiene ninguna hoja legible.',
        };
      }

      const sheet = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: '',
        blankrows: true,
      });

      if (matrix.length === 0) {
        return {
          ok: false,
          fileName,
          error: 'La hoja no contiene datos para importar.',
        };
      }

      const header = detectHeaderRow(matrix);
      if (!header) {
        return {
          ok: false,
          fileName,
          error:
            'No se pudo identificar la columna obligatoria «Descripción». Asegúrate de incluir los encabezados «Descripción» y, opcionalmente, «Observaciones».',
        };
      }

      const parsedRows: ParsedCriterionRow[] = [];
      let validCount = 0;
      let invalidCount = 0;
      let emptyRowCount = 0;
      let exampleRowCount = 0;

      for (let i = header.rowIndex + 1; i < matrix.length; i++) {
        const row = matrix[i] ?? [];
        const hasAnyValue = row.some((cell) => cellToString(cell).length > 0);
        if (!hasAnyValue) {
          emptyRowCount++;
          continue;
        }

        const description = cellToString(row[header.descriptionCol]);
        const notes = header.notesCol !== null ? cellToString(row[header.notesCol]) : '';
        const rowNumber = i + 1;

        if (!description) {
          invalidCount++;
          parsedRows.push({
            rowNumber,
            status: 'invalid',
            description: '',
            ...(notes ? { notes } : {}),
            issue: 'Falta la descripción obligatoria.',
          });
          continue;
        }

        if (normalizeForComparison(description).startsWith('[ejemplo]')) {
          exampleRowCount++;
          parsedRows.push({
            rowNumber,
            status: 'example',
            description,
            ...(notes ? { notes } : {}),
            issue: 'Fila de ejemplo de la plantilla (omitida automáticamente).',
          });
          continue;
        }

        validCount++;
        parsedRows.push({
          rowNumber,
          status: 'valid',
          description,
          ...(notes ? { notes } : {}),
        });
      }

      return {
        ok: true,
        fileName,
        sheetName: firstSheetName,
        headerRowNumber: header.rowIndex + 1,
        detectedDescriptionHeader: header.descriptionHeader,
        detectedNotesHeader: header.notesHeader,
        rows: parsedRows,
        summary: {
          validCount,
          invalidCount,
          emptyRowCount,
          exampleRowCount,
        },
      };
    } catch {
      return {
        ok: false,
        fileName,
        error:
          'No se pudo leer el archivo. Comprueba que sea un documento .xlsx o .csv válido y que no esté dañado.',
      };
    }
  }

  async generateCriteriaTemplateBuffer(): Promise<ArrayBuffer> {
    const XLSX = await import('xlsx');

    const rows = [
      [
        'Instrucciones: Rellena una fila por criterio. «Descripción» es obligatoria y «Observaciones» es opcional. Sustituye o borra la fila de ejemplo antes de importar (si se deja marcada con [EJEMPLO], se omitirá automáticamente).',
        '',
      ],
      ['Descripción', 'Observaciones'],
      [
        `${CRITERIA_EXAMPLE_PREFIX} Implementa correctamente la validación del formulario`,
        'Ejemplo orientativo. Sustituye esta fila por tus criterios reales.',
      ],
    ];

    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    worksheet['!cols'] = [{ wch: 62 }, { wch: 52 }];
    worksheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Criterios');

    const output = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as
      | ArrayBuffer
      | Uint8Array;
    if (output instanceof ArrayBuffer) {
      return output;
    }
    return output.slice().buffer;
  }

  async downloadCriteriaTemplate(): Promise<void> {
    const buffer = await this.generateCriteriaTemplateBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = CRITERIA_TEMPLATE_FILENAME;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}
