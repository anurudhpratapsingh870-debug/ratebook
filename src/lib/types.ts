export type FileSourceType = 'csv' | 'xlsx' | 'pdf-local' | 'pdf-ai' | 'sample';

export interface SheetOption {
  name: string;
  rows: string[][];
  score: number;
}

export interface PdfExtractionDiagnostics {
  model: string;
  durationMs: number;
  rowCount: number;
  missingSkuCount: number;
  warnings?: string[];
}

export interface ParsedFile {
  id: string;
  fileName: string;
  fileSize: number;
  sourceType: FileSourceType;
  sheets: SheetOption[];
  activeSheetIndex: number;
  headerRowIndex: number;
  detectedCurrency: string;
  rawPdfBase64?: string;
  needsAiPdfFallback?: boolean;
  aiNote?: string;
  extractionDiagnostics?: PdfExtractionDiagnostics;
}

export interface ColumnMapping {
  sku: number | null;
  name: number | null;
  price: number | null;
  packQty: number | null;
  unit: number | null;
  currency: number | null;
}

export interface CatalogItem {
  rowId: string;
  sourceRowNumber: number;
  rawSku: string;
  normalizedSku: string;
  name: string;
  rawPrice: string;
  price: number;
  currency: string;
  packQty: number;
  packUnit: string;
  packSource: 'column' | 'description' | 'default';
  unitCost: number;
  netContentTotal?: number | null;
  netContentDimension?: 'mass' | 'volume' | null;
  netContentDisplay?: string;
}

export type DiffStatus =
  | 'shrinkflation'
  | 'hike'
  | 'drop'
  | 'pack_only'
  | 'added'
  | 'removed'
  | 'unchanged';

export type MatchMethod = 'exact_sku' | 'normalized_sku' | 'fuzzy_confirmed' | 'name_only' | 'unmatched';

export interface DiffRow {
  id: string;
  status: DiffStatus;
  matchMethod: MatchMethod;
  sku: string;
  oldSku: string | null;
  newSku: string | null;
  name: string;
  oldItem: CatalogItem | null;
  newItem: CatalogItem | null;
  priceDelta: number | null;
  priceDeltaPct: number | null;
  unitCostDelta: number | null;
  unitCostDeltaPct: number | null;
  packChanged: boolean;
  extremeAnomaly: boolean;
  currency: string;
  fxConvertedCurrency?: string;
  fxRateOldToTarget?: number;
  fxRateNewToTarget?: number;
  netContentShrinkNote?: string;
  oldNormalizedRateLabel?: string;
  newNormalizedRateLabel?: string;
  duplicateInSource?: boolean;
}

export type ExceptionType =
  | 'duplicate_sku'
  | 'fuzzy_candidate'
  | 'currency_mismatch'
  | 'unparseable_price'
  | 'unaligned_columns';

export interface DiffException {
  id: string;
  type: ExceptionType;
  side: 'old' | 'new' | 'both';
  title: string;
  detail: string;
  rowNumbers?: number[];
  oldItem?: CatalogItem;
  newItem?: CatalogItem;
  similarity?: number;
}

export interface DiffSummary {
  totalCompared: number;
  matchedCount: number;
  hikeCount: number;
  shrinkflationCount: number;
  dropCount: number;
  packOnlyCount: number;
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  exceptionCount: number;
  extremeAnomalyCount: number;
  avgUnitChangePct: number;
  maxUnitHikePct: number;
  primaryCurrency: string;
  oldCurrency: string;
  newCurrency: string;
  currencyMismatch: boolean;
  fxNormalizedToCurrency?: string;
}

export interface DiffResult {
  rows: DiffRow[];
  exceptions: DiffException[];
  summary: DiffSummary;
}

export type FilterTab =
  | 'all_changes'
  | 'hikes'
  | 'drops'
  | 'pack_changes'
  | 'added_removed'
  | 'exceptions'
  | 'all';

export type SortKey = 'unit_delta_pct' | 'price_delta_pct' | 'new_unit_cost' | 'sku' | 'name';
export type SortDir = 'asc' | 'desc';

export interface WaitlistSubmission {
  email: string;
  role: string;
  topFeature: string;
  monthlySuppliers: string;
}
