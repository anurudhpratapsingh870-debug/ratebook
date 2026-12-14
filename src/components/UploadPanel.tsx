import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ClipboardPaste,
  Cloud,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { DOWNLOADABLE_SAMPLE_FILES, SAMPLE_DATASETS, type SampleDataset } from '../lib/sampleData';
import { deriveCompareWorkflowStep } from '../lib/stepperState';
import type { ParsedFile } from '../lib/types';
import { AnimatedStepper, Step } from './AnimatedStepper';
import { CatalogDropSchematic } from './CraftIcons';

interface UploadPanelProps {
  oldFile: ParsedFile | null;
  newFile: ParsedFile | null;
  parsingSide: 'old' | 'new' | null;
  aiExtractingSide: 'old' | 'new' | null;
  errorMessage: string | null;
  onSelectFile: (side: 'old' | 'new', file: File) => void;
  onPasteTable?: (side: 'old' | 'new', rawText: string) => void;
  onOpenGoogleImport?: (side: 'old' | 'new') => void;
  onRemoveFile: (side: 'old' | 'new') => void;
  onSwapFiles: () => void;
  onChangeSheet: (side: 'old' | 'new', sheetIndex: number) => void;
  onTriggerAiPdf: (side: 'old' | 'new') => void;
  onLoadSample: (dataset: SampleDataset) => void;
  onDismissError: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface DropSlotProps {
  side: 'old' | 'new';
  label: string;
  sublabel: string;
  file: ParsedFile | null;
  compact?: boolean;
  isParsing: boolean;
  isAiExtracting: boolean;
  onSelectFile: (file: File) => void;
  onPasteTable?: (rawText: string) => void;
  onOpenGoogleImport?: () => void;
  onRemove: () => void;
  onChangeSheet: (idx: number) => void;
  onTriggerAiPdf: () => void;
}

function DropSlot({
  side,
  label,
  sublabel,
  file,
  compact = false,
  isParsing,
  isAiExtracting,
  onSelectFile,
  onPasteTable,
  onOpenGoogleImport,
  onRemove,
  onChangeSheet,
  onTriggerAiPdf,
}: DropSlotProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) onSelectFile(dropped);
  };

  const activeSheet = file ? file.sheets[file.activeSheetIndex] : null;
  const rowCount = activeSheet
    ? Math.max(0, activeSheet.rows.length - file!.headerRowIndex - 1)
    : 0;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`rounded-xl border transition-all duration-150 ${compact ? 'px-4 py-3' : 'p-5'} ${
        dragging
          ? 'border-[#0D6E66] bg-[#F0FAF8]'
          : file
            ? 'rb-surface border-[#E2E6EE]'
            : 'bg-white border border-dashed border-[#CBD2DE] hover:border-[#0D6E66]/60 shadow-[0_1px_2px_rgba(17,19,24,0.025)]'
      }`}
    >
      <input
        ref={inputRef}
        id={`file-input-${side}`}
        type="file"
        accept=".csv,.xlsx,.xls,.tsv,.pdf"
        aria-label={`Upload ${label}`}
        className="sr-only"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) onSelectFile(picked);
          e.target.value = '';
        }}
      />

      {!compact && (
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="font-display text-sm font-bold tracking-[-0.02em] text-[#111318]">
              {label}
            </span>
            <p className="text-xs text-[#475569] mt-0.5">{sublabel}</p>
          </div>

          {file && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Remove ${label} file`}
              className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#F1F4F8] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {isParsing || isAiExtracting ? (
        <div className="mt-5 py-6 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-5 h-5 text-[#0D6E66] animate-spin" />
          <p className="text-sm font-medium text-[#111318] mt-2.5">
            {isAiExtracting
              ? 'Extracting PDF pricing tables with AI...'
              : 'Reading rows and detecting columns...'}
          </p>
          <p className="text-xs text-[#475569] mt-1">
            {isAiExtracting
              ? 'Normalizing multi-column tables, currencies, and pack sizes'
              : 'Processing locally in your browser'}
          </p>
        </div>
      ) : file ? (
        <div className={compact ? 'space-y-2' : 'mt-4 pt-4 border-t border-[#E2E6EE] space-y-3'}>
          {compact && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#475569]">{label}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="text-xs font-medium text-[#475569] hover:text-[#0D6E66] underline underline-offset-4 whitespace-nowrap cursor-pointer"
                >
                  Replace
                </button>
                <button
                  type="button"
                  onClick={onRemove}
                  aria-label={`Remove ${label} file`}
                  className="p-1 text-[#475569] hover:text-[#111318] rounded-md hover:bg-[#F1F4F8] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2.5">
            {file.sourceType.startsWith('pdf') || file.fileName.toLowerCase().endsWith('.pdf') ? (
              <FileText className="w-4 h-4 text-[#BE123C] shrink-0" />
            ) : (
              <FileSpreadsheet className="w-4 h-4 text-[#0D6E66] shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium text-[#111318] truncate" title={file.fileName}>
                  {file.fileName}
                </div>
                {!compact && (
                  <div className="flex items-center gap-2.5 shrink-0">
                    {onOpenGoogleImport && (
                      <button
                        type="button"
                        onClick={onOpenGoogleImport}
                        className="text-xs font-medium text-[#0D6E66] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                      >
                        From Google
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="text-xs font-medium text-[#475569] hover:text-[#0D6E66] underline underline-offset-4 whitespace-nowrap cursor-pointer"
                    >
                      Replace
                    </button>
                  </div>
                )}
              </div>
              <div className="text-xs text-[#475569] mt-0.5 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{rowCount} rows</span>
                <span aria-hidden="true">·</span>
                <span>{formatFileSize(file.fileSize)}</span>
                {file.detectedCurrency && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{file.detectedCurrency}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>
                  {file.sourceType === 'pdf-ai'
                    ? 'AI PDF parsed'
                    : file.sourceType === 'pdf-local'
                      ? 'Local PDF'
                      : file.sourceType === 'sample'
                        ? 'Sample dataset'
                        : 'Parsed locally'}
                </span>
              </div>
            </div>
          </div>

          {file.sheets.length > 1 && (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor={`sheet-${side}`} className="text-[#475569] shrink-0">
                Worksheet:
              </label>
              <select
                id={`sheet-${side}`}
                value={file.activeSheetIndex}
                onChange={(e) => onChangeSheet(Number(e.target.value))}
                className="flex-1 min-w-0 rounded-lg border border-[#CBD2DE] bg-[#F8F9FB] px-2.5 py-1.5 text-xs text-[#111318]"
              >
                {file.sheets.map((s, idx) => (
                  <option key={s.name} value={idx}>
                    {s.name} ({s.rows.length} rows)
                  </option>
                ))}
              </select>
            </div>
          )}

          {file.rawPdfBase64 && file.sourceType !== 'pdf-ai' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E6EE]">
              <span className="text-xs text-[#B45309]">
                {file.needsAiPdfFallback
                  ? 'Complex or scanned PDF detected — use AI table extraction.'
                  : 'Columns misaligned? Run AI table extraction.'}
              </span>
              <button
                type="button"
                onClick={onTriggerAiPdf}
                className="rb-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Extract PDF with AI
              </button>
            </div>
          )}

          {file.aiNote && <p className="text-xs text-[#15803D]">{file.aiNote}</p>}
        </div>
      ) : pasteMode ? (
        <div className="mt-4 pt-3 border-t border-[#E2E6EE] space-y-2.5 text-left">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={`paste-input-${side}`}
              className="text-xs font-medium text-[#111318]"
            >
              Paste rows copied from Excel, Google Sheets, or CSV:
            </label>
            <button
              type="button"
              onClick={() => {
                setPasteMode(false);
                setPasteText('');
              }}
              className="text-xs text-[#475569] hover:text-[#111318] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <textarea
            id={`paste-input-${side}`}
            rows={5}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'SKU\tProduct\tPack\tPrice\nSKU-101\tCold Brew Concentrate\t12\t$24.00\nSKU-102\tMatcha Tin 100g\t10\t$62.50'}
            className="w-full px-3 py-2 text-xs font-mono bg-[#F8F9FB] border border-[#CBD2DE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:bg-white"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={!pasteText.trim()}
              onClick={() => {
                if (!pasteText.trim() || !onPasteTable) return;
                onPasteTable(pasteText);
                setPasteMode(false);
                setPasteText('');
              }}
              className="rb-btn-primary px-4 py-1.5 text-xs font-medium rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              Load Pasted Table
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 pt-2 pb-2 flex flex-col items-center justify-center text-center">
          <CatalogDropSchematic side={side} className="w-16 h-12" />
          <p className="text-sm text-[#475569] mt-2.5">
            Drop <span className="font-medium text-[#111318]">PDF, Excel, or CSV</span> here
          </p>
          <p className="text-xs text-[#64748B] mt-0.5 font-mono">.xlsx · .xls · .csv · .pdf</p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="rb-btn-secondary px-4 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
            >
              Choose {side === 'old' ? 'Baseline' : 'Updated'} File
            </button>
            {onPasteTable && (
              <button
                type="button"
                onClick={() => setPasteMode(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0D6E66] hover:bg-[#F0FAF8] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                Paste Table
              </button>
            )}
            {onOpenGoogleImport && (
              <button
                type="button"
                onClick={onOpenGoogleImport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#111318] bg-[#F8F9FB] hover:bg-[#F0FAF8] hover:text-[#0D6E66] border border-[#E2E6EE] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5 text-[#0D6E66]" />
                Import from Google
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function UploadPanel({
  oldFile,
  newFile,
  parsingSide,
  aiExtractingSide,
  errorMessage,
  onSelectFile,
  onPasteTable,
  onOpenGoogleImport,
  onRemoveFile,
  onSwapFiles,
  onChangeSheet,
  onTriggerAiPdf,
  onLoadSample,
  onDismissError,
}: UploadPanelProps) {
  const hasBothLoaded = Boolean(oldFile && newFile);
  const [guidedWizardMode, setGuidedWizardMode] = useState(false);
  const derivedStep = deriveCompareWorkflowStep({
    hasOldFile: Boolean(oldFile),
    hasNewFile: Boolean(newFile),
    hasDiffResult: hasBothLoaded,
  });
  const [wizardStep, setWizardStep] = useState<number>(derivedStep);

  useEffect(() => {
    setWizardStep(derivedStep);
  }, [derivedStep]);

  return (
    <section id="compare" className={hasBothLoaded ? 'pt-4 pb-3' : 'pt-8 pb-6'}>
      {hasBothLoaded ? (
        <div className="space-y-3 mb-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-[-0.03em] text-[#111318]">
                Active Price List Audit
              </h1>
              <p className="text-xs text-[#475569] mt-0.5">
                Unit-cost hikes, pack shrinkflation, and exceptions ready to push into Invoices,
                Margins, or RFQ.
              </p>
            </div>
            <button
              type="button"
              onClick={onSwapFiles}
              className="rb-btn-secondary inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#475569]" />
              Swap Baseline / Updated
            </button>
          </div>

          {/* Live 3-Stage Motion Progress Strip */}
          <div
            aria-label="Compare audit stages"
            className="px-4 py-2 rounded-lg bg-white border border-[#E2E6EE] flex items-center gap-2 sm:gap-3 text-[11px]"
          >
            {[
              { num: 1, label: '01 Baseline Sheet', done: Boolean(oldFile) },
              { num: 2, label: '02 Updated Quote', done: Boolean(newFile) },
              { num: 3, label: '03 Forensic Diff Ready', done: hasBothLoaded },
            ].map((st, idx) => (
              <div key={st.num} className="contents">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#111318] whitespace-nowrap">
                  <span className="w-4 h-4 rounded-full bg-[#0D6E66] text-white inline-flex items-center justify-center">
                    <Check className="w-2.5 h-2.5" aria-hidden="true" />
                  </span>
                  <span className="hidden sm:inline">{st.label}</span>
                  <span className="sm:hidden">0{st.num}</span>
                </span>
                {idx < 2 && (
                  <div className="h-[2px] flex-1 bg-[#E2E6EE] overflow-hidden rounded-full">
                    <motion.div
                      className="h-full bg-[#0D6E66] origin-left"
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: st.done ? 1 : 0 }}
                      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 mb-6 border-b border-[#E2E6EE]">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold text-[#0D6E66]">
              Price List Diff &amp; Shrinkflation Detector
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#111318] mt-1.5 leading-tight">
              Compare supplier price lists in seconds
            </h1>
            <p className="text-sm text-[#475569] mt-2 leading-relaxed">
              Catch hidden unit-cost hikes, pack-size shrinkflation, SKU drift, and vendor typos
              across PDF, Excel, and CSV catalogs — locally in your browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-end">
            <div
              role="group"
              aria-label="Upload layout mode"
              className="inline-flex p-0.5 rounded-lg bg-[#F1F4F8] border border-[#E2E6EE] text-xs"
            >
              <button
                type="button"
                onClick={() => setGuidedWizardMode(false)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  !guidedWizardMode
                    ? 'bg-white text-[#111318] shadow-xs'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                Side-by-Side
              </button>
              <button
                type="button"
                data-testid="compare-guided-stepper-toggle"
                onClick={() => setGuidedWizardMode(true)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  guidedWizardMode
                    ? 'bg-[#0D6E66] text-white'
                    : 'text-[#475569] hover:text-[#111318]'
                }`}
              >
                Guided 3-Step
              </button>
            </div>

            {(oldFile || newFile) && (
              <button
                type="button"
                onClick={onSwapFiles}
                className="rb-btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#475569]" />
                Swap Baseline / Updated
              </button>
            )}
          </div>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mb-5 px-4 py-3 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-sm text-[#9F1239] flex items-start justify-between gap-4"
        >
          <div>
            <span className="font-semibold">Unable to process file: </span>
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss error"
            className="text-[#BE123C] hover:text-[#9F1239] p-0.5 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!hasBothLoaded && guidedWizardMode ? (
        <div data-testid="compare-guided-stepper">
          <AnimatedStepper
            variant="workbench"
            currentStep={wizardStep}
            onStepChange={setWizardStep}
            onFinalStepCompleted={() => onLoadSample(SAMPLE_DATASETS[0])}
            backButtonText="Previous Step"
            nextButtonText={wizardStep === 1 ? 'Next: Updated Sheet' : 'Next: Run Audit'}
            completeButtonText="Load Sample Diff"
          >
            <Step
              label="Baseline (Old)"
              title="Step 1 · Upload Approved Baseline Price List"
            >
              <DropSlot
                side="old"
                label="Baseline Price List (Old)"
                sublabel="Your previous supplier catalog or approved rate sheet"
                file={oldFile}
                isParsing={parsingSide === 'old'}
                isAiExtracting={aiExtractingSide === 'old'}
                onSelectFile={(f) => onSelectFile('old', f)}
                onPasteTable={onPasteTable ? (text) => onPasteTable('old', text) : undefined}
                onOpenGoogleImport={onOpenGoogleImport ? () => onOpenGoogleImport('old') : undefined}
                onRemove={() => onRemoveFile('old')}
                onChangeSheet={(idx) => onChangeSheet('old', idx)}
                onTriggerAiPdf={() => onTriggerAiPdf('old')}
              />
            </Step>

            <Step
              label="Updated (New)"
              title="Step 2 · Upload Updated Supplier Catalog or Quote"
            >
              <DropSlot
                side="new"
                label="Updated Price List (New)"
                sublabel="The new vendor PDF, Excel workbook, or CSV update"
                file={newFile}
                isParsing={parsingSide === 'new'}
                isAiExtracting={aiExtractingSide === 'new'}
                onSelectFile={(f) => onSelectFile('new', f)}
                onPasteTable={onPasteTable ? (text) => onPasteTable('new', text) : undefined}
                onOpenGoogleImport={onOpenGoogleImport ? () => onOpenGoogleImport('new') : undefined}
                onRemove={() => onRemoveFile('new')}
                onChangeSheet={(idx) => onChangeSheet('new', idx)}
                onTriggerAiPdf={() => onTriggerAiPdf('new')}
              />
            </Step>

            <Step
              label="Run Audit"
              title="Step 3 · Run Live Diff or Load Verified Specimen"
            >
              <div className="space-y-3 text-xs text-[#475569]">
                <p>
                  {oldFile && !newFile
                    ? `Baseline "${oldFile.fileName}" is loaded. Go back one step to drop your updated catalog, or test instantly with a verified sample dataset:`
                    : !oldFile && newFile
                      ? `Updated file "${newFile.fileName}" is loaded. Go back to Step 1 to add your baseline sheet, or run a verified sample audit:`
                      : 'Select any procurement specimen below to inspect pack-size shrinkflation, SKU matching, and CFO brief export immediately:'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {SAMPLE_DATASETS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => onLoadSample(sample)}
                      className="p-3 rounded-lg border border-[#E2E6EE] bg-[#F8F9FB] hover:bg-white hover:border-[#0D6E66] text-left transition-colors cursor-pointer"
                    >
                      <div className="font-semibold text-[#111318]">{sample.label}</div>
                      <div className="text-[11px] text-[#475569] mt-0.5">{sample.subtitle}</div>
                    </button>
                  ))}
                </div>
              </div>
            </Step>
          </AnimatedStepper>
        </div>
      ) : (
        <div className={`grid grid-cols-1 md:grid-cols-2 items-stretch ${hasBothLoaded ? 'gap-3' : 'gap-4'}`}>
          <DropSlot
            side="old"
            label="Baseline Price List (Old)"
            sublabel="Your previous supplier catalog or approved rate sheet"
            file={oldFile}
            compact={hasBothLoaded}
            isParsing={parsingSide === 'old'}
            isAiExtracting={aiExtractingSide === 'old'}
            onSelectFile={(f) => onSelectFile('old', f)}
            onPasteTable={onPasteTable ? (text) => onPasteTable('old', text) : undefined}
            onOpenGoogleImport={onOpenGoogleImport ? () => onOpenGoogleImport('old') : undefined}
            onRemove={() => onRemoveFile('old')}
            onChangeSheet={(idx) => onChangeSheet('old', idx)}
            onTriggerAiPdf={() => onTriggerAiPdf('old')}
          />

          <DropSlot
            side="new"
            label="Updated Price List (New)"
            sublabel="The new vendor PDF, Excel workbook, or CSV update"
            file={newFile}
            compact={hasBothLoaded}
            isParsing={parsingSide === 'new'}
            isAiExtracting={aiExtractingSide === 'new'}
            onSelectFile={(f) => onSelectFile('new', f)}
            onPasteTable={onPasteTable ? (text) => onPasteTable('new', text) : undefined}
            onOpenGoogleImport={onOpenGoogleImport ? () => onOpenGoogleImport('new') : undefined}
            onRemove={() => onRemoveFile('new')}
            onChangeSheet={(idx) => onChangeSheet('new', idx)}
            onTriggerAiPdf={() => onTriggerAiPdf('new')}
          />
        </div>
      )}

      {/* Clean Sample Catalog Launcher */}
      {!hasBothLoaded ? (
        <div className="mt-4 space-y-3">
          <div className="rb-surface rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E2E6EE]">
            {SAMPLE_DATASETS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => onLoadSample(sample)}
                className="p-4 bg-white hover:bg-[#FAFBFD] text-left flex items-start justify-between gap-3 transition-colors cursor-pointer group"
              >
                <div className="min-w-0">
                  <div className="font-display text-sm font-semibold text-[#111318] group-hover:text-[#0D6E66] transition-colors leading-snug">
                    Load {sample.label}
                  </div>
                  <div className="text-xs text-[#475569] mt-1 leading-relaxed">
                    {sample.subtitle}
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0D6E66] group-hover:translate-x-0.5 shrink-0 mt-0.5 transition-all" />
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#475569]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Test real CSV upload:</span>
              <a
                href={DOWNLOADABLE_SAMPLE_FILES.compareOld}
                download="Sysco_Midwest_Q3_2026.csv"
                className="inline-flex items-center gap-1 font-medium text-[#111318] hover:text-[#0D6E66] underline underline-offset-4"
              >
                <Download className="w-3 h-3" />
                Sysco Q3 Baseline CSV
              </a>
              <a
                href={DOWNLOADABLE_SAMPLE_FILES.compareNew}
                download="Sysco_Midwest_Q4_2026.csv"
                className="inline-flex items-center gap-1 font-medium text-[#111318] hover:text-[#0D6E66] underline underline-offset-4"
              >
                <Download className="w-3 h-3" />
                Sysco Q4 Updated CSV
              </a>
            </div>
            <span>Excel &amp; CSV run locally in your browser · AI PDF stores zero files</span>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1">Switch comparison:</span>
            {SAMPLE_DATASETS.map((sample) => {
              const isActiveSample =
                oldFile?.fileName === sample.oldFile.fileName &&
                newFile?.fileName === sample.newFile.fileName;
              return (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => onLoadSample(sample)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActiveSample
                      ? 'bg-[#111318] text-white'
                      : 'bg-white border border-[#E2E6EE] text-[#111318] hover:border-[#0D6E66] hover:text-[#0D6E66]'
                  }`}
                >
                  {sample.label}
                </button>
              );
            })}
          </div>
          <span>Excel &amp; CSV run locally in your browser · AI PDF stores zero files</span>
        </div>
      )}
    </section>
  );
}
