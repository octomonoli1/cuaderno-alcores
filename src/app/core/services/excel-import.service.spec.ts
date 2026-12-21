import { TestBed } from '@angular/core/testing';
import * as XLSX from 'xlsx';
import {
  CRITERIA_EXAMPLE_PREFIX,
  CRITERIA_TEMPLATE_FILENAME,
  ExcelImportService,
} from './excel-import.service';

function makeXlsxBuffer(rows: unknown[][], sheetName = 'Criterios'): ArrayBuffer {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  const output = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as
    | ArrayBuffer
    | Uint8Array;
  return output instanceof ArrayBuffer ? output : output.slice().buffer;
}

function makeUtf8Buffer(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer;
}

describe('ExcelImportService (criteria .xlsx / .csv & template)', () => {
  let service: ExcelImportService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ExcelImportService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('imports valid criteria from .xlsx preserving exact order and duplicate descriptions', async () => {
    const buffer = makeXlsxBuffer([
      ['Descripción', 'Observaciones'],
      ['Implementa correctamente las funciones', 'Se comprueba el resultado de cada función'],
      ['Valida los datos introducidos', 'Comprueba los campos obligatorios'],
      ['Valida los datos introducidos', ''],
    ]);

    const result = await service.parseCriteriaBuffer('criterios.xlsx', buffer);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.sheetName).toBe('Criterios');
    expect(result.headerRowNumber).toBe(1);
    expect(result.summary).toEqual({
      validCount: 3,
      invalidCount: 0,
      emptyRowCount: 0,
      exampleRowCount: 0,
    });
    expect(result.rows.map((r) => ({ description: r.description, notes: r.notes }))).toEqual([
      {
        description: 'Implementa correctamente las funciones',
        notes: 'Se comprueba el resultado de cada función',
      },
      {
        description: 'Valida los datos introducidos',
        notes: 'Comprueba los campos obligatorios',
      },
      {
        description: 'Valida los datos introducidos',
        notes: undefined,
      },
    ]);
  });

  it('imports criteria from CSV with semicolon delimiter, UTF-8 BOM, and Spanish accents', async () => {
    const csv = [
      '\uFEFFDESCRIPCION;notas',
      'Diseña la navegación;Usar diseño responsive y ñ',
      'Documentación del código;Sin observaciones extra',
    ].join('\r\n');

    const result = await service.parseCriteriaBuffer('criterios.csv', makeUtf8Buffer(csv));

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.detectedDescriptionHeader).toBe('DESCRIPCION');
    expect(result.detectedNotesHeader).toBe('notas');
    expect(result.summary.validCount).toBe(2);
    expect(result.rows[0].description).toBe('Diseña la navegación');
    expect(result.rows[0].notes).toBe('Usar diseño responsive y ñ');
    expect(result.rows[1].description).toBe('Documentación del código');
  });

  it('imports criteria from CSV with comma delimiter and handles quoted commas', async () => {
    const csv = [
      'descripcion , observaciones',
      '"Aplica estilos CSS, sin SCSS","Revisar contraste, márgenes y foco"',
      'Entrega el proyecto en plazo,',
    ].join('\n');

    const result = await service.parseCriteriaBuffer('lista.csv', makeUtf8Buffer(csv));

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.summary.validCount).toBe(2);
    expect(result.rows[0].description).toBe('Aplica estilos CSS, sin SCSS');
    expect(result.rows[0].notes).toBe('Revisar contraste, márgenes y foco');
    expect(result.rows[1].notes).toBeUndefined();
  });

  it('detects empty rows and flags rows with missing description as invalid', async () => {
    const buffer = makeXlsxBuffer([
      ['Descripción', 'Observaciones'],
      ['Primer criterio', 'Ok'],
      ['', ''],
      ['   ', 'Observación sin descripción'],
      ['Segundo criterio', ''],
    ]);

    const result = await service.parseCriteriaBuffer('mixto.xlsx', buffer);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.summary).toEqual({
      validCount: 2,
      invalidCount: 1,
      emptyRowCount: 1,
      exampleRowCount: 0,
    });
    expect(result.rows.map((r) => ({ rowNumber: r.rowNumber, status: r.status }))).toEqual([
      { rowNumber: 2, status: 'valid' },
      { rowNumber: 4, status: 'invalid' },
      { rowNumber: 5, status: 'valid' },
    ]);
    expect(result.rows[1].issue).toContain('descripción');
  });

  it('rejects files with unrecognized headers or unsupported formats without importing', async () => {
    const unknownHeaders = makeXlsxBuffer([
      ['Columna A', 'Columna B'],
      ['Valor 1', 'Valor 2'],
    ]);

    const headerResult = await service.parseCriteriaBuffer('raro.xlsx', unknownHeaders);
    expect(headerResult.ok).toBe(false);
    if (!headerResult.ok) {
      expect(headerResult.error).toContain('Descripción');
    }

    const wrongExt = await service.parseCriteriaBuffer('criterios.txt', makeUtf8Buffer('hola'));
    expect(wrongExt.ok).toBe(false);
    if (!wrongExt.ok) {
      expect(wrongExt.error).toContain('.xlsx');
    }

    const emptyFile = await service.parseCriteriaBuffer('vacio.csv', new ArrayBuffer(0));
    expect(emptyFile.ok).toBe(false);
  });

  it('generates a template Excel file that skips its example row when imported unmodified', async () => {
    const buffer = await service.generateCriteriaTemplateBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });

    expect(workbook.SheetNames).toEqual(['Criterios']);
    const sheet = workbook.Sheets['Criterios'];
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' });

    expect(rows[0][0]).toContain('Instrucciones');
    expect(rows[1]).toEqual(['Descripción', 'Observaciones']);
    expect(rows[2][0]).toContain(CRITERIA_EXAMPLE_PREFIX);

    // Importing the untouched template skips the example row cleanly
    const parsed = await service.parseCriteriaBuffer(CRITERIA_TEMPLATE_FILENAME, buffer);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    expect(parsed.headerRowNumber).toBe(2);
    expect(parsed.summary).toEqual({
      validCount: 0,
      invalidCount: 0,
      emptyRowCount: 0,
      exampleRowCount: 1,
    });
    expect(parsed.rows[0].status).toBe('example');

    // Verify download triggers expected filename
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const createUrlSpy = vi.fn(() => 'blob:mock-template');
    const revokeUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createUrlSpy,
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeUrlSpy,
      configurable: true,
    });

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const appendSpy = vi.spyOn(document.body, 'appendChild');

    try {
      await service.downloadCriteriaTemplate();
      expect(createUrlSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-template');

      const appendedLink = appendSpy.mock.calls.find(
        ([node]) => node instanceof HTMLAnchorElement,
      )?.[0] as HTMLAnchorElement | undefined;
      expect(appendedLink?.download).toBe(CRITERIA_TEMPLATE_FILENAME);
    } finally {
      Object.defineProperty(URL, 'createObjectURL', {
        value: originalCreateObjectUrl,
        configurable: true,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        value: originalRevokeObjectUrl,
        configurable: true,
      });
    }
  });
});
