import { detectHeaderRow, parseLocalizedPrice } from './diffEngine';
import { getOptionalAuthHeaders } from './firebase';
import type { ParsedFile, SheetOption } from './types';

function scoreSheetRows(rows: string[][]): number {
  if (rows.length < 2) return 0;
  let priceHits = 0;
  const sample = rows.slice(0, Math.min(rows.length, 40));
  for (const row of sample) {
    for (const cell of row) {
      const parsed = parseLocalizedPrice(String(cell ?? ''));
      if (parsed.value !== null && parsed.value > 0) {
        priceHits++;
        break;
      }
    }
  }
  return priceHits * 3 + Math.min(rows.length, 50);
}

function detectCurrencyFromRows(rows: string[][]): string {
  const counts = new Map<string, number>();
  for (const row of rows.slice(0, 40)) {
    for (const cell of row) {
      const { currency } = parseLocalizedPrice(String(cell ?? ''));
      if (currency) counts.set(currency, (counts.get(currency) ?? 0) + 1);
    }
  }
  let best = '';
  let max = 0;
  for (const [curr, count] of counts.entries()) {
    if (count > max) {
      max = count;
      best = curr;
    }
  }
  return best;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function parsePdfLocally(buffer: ArrayBuffer): Promise<{
  rows: string[][];
  needsAiFallback: boolean;
}> {
  const pdfjs = await import('pdfjs-dist');
  // Point worker to bundled module worker URL resolved by Vite
  const workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const maxPages = Math.min(pdf.numPages, 25);

  const allRows: string[][] = [];

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
    }

    const items: PositionedItem[] = [];
    for (const raw of textContent.items) {
      if ('str' in raw && raw.str.trim()) {
        const transform = raw.transform as number[];
        items.push({
          str: raw.str.trim(),
          x: transform[4] ?? 0,
          y: Math.round((transform[5] ?? 0) / 3) * 3,
        });
      }
    }

    // Group text tokens into lines by Y coordinate (top-down)
    const linesMap = new Map<number, PositionedItem[]>();
    for (const item of items) {
      const existing = linesMap.get(item.y) ?? [];
      existing.push(item);
      linesMap.set(item.y, existing);
    }

    const sortedYs = Array.from(linesMap.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const lineItems = (linesMap.get(y) ?? []).sort((a, b) => a.x - b.x);
      // Merge adjacent words that are close horizontally, split into columns on larger gaps
      const cells: string[] = [];
      let current = '';
      let prevX = -999;

      for (const item of lineItems) {
        if (!current) {
          current = item.str;
          prevX = item.x + item.str.length * 4.5;
        } else if (item.x - prevX > 16) {
          cells.push(current.trim());
          current = item.str;
          prevX = item.x + item.str.length * 4.5;
        } else {
          current += ` ${item.str}`;
          prevX = item.x + item.str.length * 4.5;
        }
      }
      if (current.trim()) cells.push(current.trim());
      if (cells.length >= 2) {
        allRows.push(cells);
      }
    }
  }

  // Evaluate local extraction quality: need at least 2 multi-column rows containing parseable prices
  let pricedRows = 0;
  for (const row of allRows) {
    const hasPrice = row.some((cell) => {
      const p = parseLocalizedPrice(cell);
      return p.value !== null && p.value > 0;
    });
    if (hasPrice && row.length >= 2) pricedRows++;
  }

  const needsAiFallback = allRows.length < 3 || pricedRows < 2;
  return { rows: allRows, needsAiFallback };
}

export async function parseUploadedFile(file: File): Promise<ParsedFile> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const buffer = await file.arrayBuffer();

  if (ext === 'pdf' || file.type === 'application/pdf') {
    const rawPdfBase64 = arrayBufferToBase64(buffer);
    try {
      const local = await parsePdfLocally(buffer);
      const headerRowIndex = detectHeaderRow(local.rows);
      const sheet: SheetOption = {
        name: 'PDF Extracted Table',
        rows: local.rows,
        score: scoreSheetRows(local.rows),
      };
      return {
        id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fileName: file.name,
        fileSize: file.size,
        sourceType: 'pdf-local',
        sheets: [sheet],
        activeSheetIndex: 0,
        headerRowIndex,
        detectedCurrency: detectCurrencyFromRows(local.rows),
        rawPdfBase64,
        needsAiPdfFallback: local.needsAiFallback,
      };
    } catch {
      return {
        id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fileName: file.name,
        fileSize: file.size,
        sourceType: 'pdf-local',
        sheets: [{ name: 'PDF Table', rows: [], score: 0 }],
        activeSheetIndex: 0,
        headerRowIndex: 0,
        detectedCurrency: '',
        rawPdfBase64,
        needsAiPdfFallback: true,
      };
    }
  }

  if (ext === 'csv' || ext === 'xlsx' || ext === 'xls' || ext === 'tsv') {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(buffer, { type: 'array', raw: false });
    const sheets: SheetOption[] = workbook.SheetNames.map((name) => {
      const worksheet = workbook.Sheets[name];
      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        defval: '',
        blankrows: false,
      });
      const rows: string[][] = rawMatrix.map((row) =>
        Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []
      );
      return {
        name,
        rows,
        score: scoreSheetRows(rows),
      };
    });

    if (sheets.length === 0) {
      throw new Error(`No readable sheets found inside ${file.name}.`);
    }

    let activeSheetIndex = 0;
    let maxScore = -1;
    sheets.forEach((s, idx) => {
      if (s.score > maxScore) {
        maxScore = s.score;
        activeSheetIndex = idx;
      }
    });

    const activeRows = sheets[activeSheetIndex].rows;
    const populatedRows = activeRows.filter((row) =>
      row.some((cell) => String(cell ?? '').trim().length > 0)
    );
    if (populatedRows.length < 2) {
      throw new Error(
        `No pricing data rows found in "${file.name}". Ensure the file contains a header row and at least one product line.`
      );
    }
    const headerRowIndex = detectHeaderRow(activeRows);

    return {
      id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      fileName: file.name,
      fileSize: file.size,
      sourceType: ext === 'csv' || ext === 'tsv' ? 'csv' : 'xlsx',
      sheets,
      activeSheetIndex,
      headerRowIndex,
      detectedCurrency: detectCurrencyFromRows(activeRows),
    };
  }

  throw new Error(`Unsupported file format ".${ext || 'unknown'}". Upload a .csv, .xlsx, .xls, or .pdf price list.`);
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses tabular text pasted directly from Excel, Google Sheets, emails, or CSV
 * into a standard ParsedFile ready for automatic column mapping and diffing.
 */
export function parseTabularPaste(rawText: string, label: string): ParsedFile {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const nonEmptyLines = normalized
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (nonEmptyLines.length < 2) {
    throw new Error(
      'Paste at least a header row and one product line (copied from Excel, Google Sheets, or CSV).'
    );
  }

  // Detect delimiter from first 5 lines: tab (Excel/Sheets), semicolon (EU CSV), or comma
  const sampleLines = nonEmptyLines.slice(0, 5);
  const tabScore = sampleLines.reduce((acc, l) => acc + (l.split('\t').length - 1), 0);
  const semiScore = sampleLines.reduce((acc, l) => acc + (l.split(';').length - 1), 0);
  const commaScore = sampleLines.reduce((acc, l) => acc + (l.split(',').length - 1), 0);

  const delimiter =
    tabScore >= sampleLines.length
      ? '\t'
      : semiScore > commaScore && semiScore >= sampleLines.length
        ? ';'
        : ',';

  const rows = nonEmptyLines
    .map((line) => splitDelimitedLine(line, delimiter))
    .filter((row) => row.some((cell) => cell.length > 0));

  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols < 2) {
    throw new Error(
      'Could not detect multiple columns. Copy a table with at least SKU/Product and Price columns.'
    );
  }

  const paddedRows = rows.map((r) =>
    r.length < maxCols ? [...r, ...Array<string>(maxCols - r.length).fill('')] : r
  );
  const headerRowIndex = detectHeaderRow(paddedRows);
  const cleanLabel = label.trim() || 'Pasted Price List';
  const fileName = `${cleanLabel.replace(/\s+/g, '_')}.csv`;

  return {
    id: `paste_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fileName,
    fileSize: new TextEncoder().encode(normalized).length,
    sourceType: 'csv',
    sheets: [
      {
        name: 'Pasted Table',
        rows: paddedRows,
        score: scoreSheetRows(paddedRows),
      },
    ],
    activeSheetIndex: 0,
    headerRowIndex,
    detectedCurrency: detectCurrencyFromRows(paddedRows),
  };
}

export async function extractPdfWithAi(parsedFile: ParsedFile): Promise<ParsedFile> {
  if (!parsedFile.rawPdfBase64) {
    throw new Error('Original PDF payload is unavailable. Re-upload the PDF file to run AI extraction.');
  }

  const headers = await getOptionalAuthHeaders();
  const response = await fetch('/api/extract-pdf', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({
      filename: parsedFile.fileName,
      base64Data: parsedFile.rawPdfBase64,
    }),
    signal: AbortSignal.timeout(30000),
  });

  const data = (await response.json()) as {
    error?: string;
    supplierName?: string;
    detectedCurrency?: string;
    items?: Array<{
      sku: string;
      name: string;
      price: string;
      currency: string;
      packQty: string;
      unit: string;
    }>;
    diagnostics?: {
      model?: string;
      durationMs?: number;
      rowCount?: number;
      missingSkuCount?: number;
      warnings?: string[];
    };
  };

  if (!response.ok) {
    throw new Error(data.error || `AI PDF extraction failed (HTTP ${response.status}).`);
  }

  const items = data.items ?? [];
  const rows: string[][] = [
    ['SKU', 'Product Name', 'Price', 'Pack Qty', 'Unit', 'Currency'],
    ...items.map((item) => [
      item.sku || '',
      item.name || '',
      item.price || '',
      item.packQty || '1',
      item.unit || 'ea',
      item.currency || data.detectedCurrency || 'USD',
    ]),
  ];

  const missingSkuCount =
    typeof data.diagnostics?.missingSkuCount === 'number'
      ? data.diagnostics.missingSkuCount
      : items.filter((item) => !String(item.sku ?? '').trim()).length;
  const durationMs =
    typeof data.diagnostics?.durationMs === 'number' ? data.diagnostics.durationMs : 0;

  return {
    ...parsedFile,
    sourceType: 'pdf-ai',
    sheets: [
      {
        name: data.supplierName ? `${data.supplierName} (AI Extracted)` : 'AI Extracted PDF',
        rows,
        score: rows.length * 4,
      },
    ],
    activeSheetIndex: 0,
    headerRowIndex: 0,
    detectedCurrency: data.detectedCurrency || detectCurrencyFromRows(rows) || 'USD',
    needsAiPdfFallback: false,
    aiNote: `Extracted ${items.length} pricing rows via AI table parser${durationMs ? ` in ${(durationMs / 1000).toFixed(1)}s` : ''}`,
    extractionDiagnostics: {
      model: data.diagnostics?.model || 'gemini-4-hydrogen',
      durationMs,
      rowCount: items.length,
      missingSkuCount,
      warnings: Array.isArray(data.diagnostics?.warnings) ? data.diagnostics?.warnings : [],
    },
  };
}
