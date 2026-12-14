import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ColumnMapping, ParsedFile } from '../lib/types';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';

interface ColumnMappingDrawerProps {
  isOpen: boolean;
  oldFile: ParsedFile | null;
  newFile: ParsedFile | null;
  oldMapping: ColumnMapping;
  newMapping: ColumnMapping;
  onUpdateHeaderRow: (side: 'old' | 'new', headerIdx: number) => void;
  onUpdateMapping: (side: 'old' | 'new', field: keyof ColumnMapping, colIdx: number | null) => void;
  onClose: () => void;
}

const FIELDS: Array<{ key: keyof ColumnMapping; label: string; required?: boolean }> = [
  { key: 'sku', label: 'SKU / Item Code' },
  { key: 'name', label: 'Product Name / Description' },
  { key: 'price', label: 'Line Price / Wholesale Cost', required: true },
  { key: 'packQty', label: 'Pack Size / Case Qty' },
  { key: 'unit', label: 'Unit of Measure' },
  { key: 'currency', label: 'Currency' },
];

export function ColumnMappingDrawer({
  isOpen,
  oldFile,
  newFile,
  oldMapping,
  newMapping,
  onUpdateHeaderRow,
  onUpdateMapping,
  onClose,
}: ColumnMappingDrawerProps) {
  const [activeSide, setActiveSide] = useState<'old' | 'new'>('old');
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  if (!isOpen) return null;

  const file = activeSide === 'old' ? oldFile : newFile;
  const mapping = activeSide === 'old' ? oldMapping : newMapping;
  const rows = file ? file.sheets[file.activeSheetIndex]?.rows ?? [] : [];
  const headerRow = file ? rows[file.headerRowIndex] ?? [] : [];
  const previewRows = file ? rows.slice(file.headerRowIndex + 1, file.headerRowIndex + 6) : [];
  const maxHeaderChoices = Math.min(rows.length, 20);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#111318]/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mapping-drawer-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#F8F9FB] h-full border-l border-[#E2E6EE] flex flex-col overflow-hidden shadow-2xl rb-slide-in-right"
      >
        <div className="px-6 py-4 bg-white border-b border-[#E2E6EE] flex items-center justify-between gap-4">
          <div>
            <h2
              id="mapping-drawer-title"
              className="font-display text-base font-semibold text-[#111318]"
            >
              Column Mapping &amp; Header Detection
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Override auto-detected header rows or column assignments — diff recalculates
              instantly.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close column mapping"
            className="p-1.5 text-[#475569] hover:text-[#111318] rounded-lg hover:bg-[#F1F4F8] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-4 pb-3 border-b border-[#E2E6EE] bg-[#F8F9FB]">
          <div className="inline-flex items-center gap-1 p-1 bg-[#E2E6EE]/70 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveSide('old')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeSide === 'old'
                  ? 'bg-white text-[#111318] shadow-xs'
                  : 'text-[#475569] hover:text-[#111318]'
              }`}
            >
              Baseline (Old)
            </button>
            <button
              type="button"
              onClick={() => setActiveSide('new')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeSide === 'new'
                  ? 'bg-white text-[#111318] shadow-xs'
                  : 'text-[#475569] hover:text-[#111318]'
              }`}
            >
              Updated (New)
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {!file ? (
            <p className="text-sm text-[#475569]">
              Upload a {activeSide === 'old' ? 'baseline' : 'updated'} file to configure its
              columns.
            </p>
          ) : (
            <>
              <div className="text-xs text-[#475569] font-mono truncate">{file.fileName}</div>

              <div>
                <label
                  htmlFor="header-row-select"
                  className="block text-xs font-semibold text-[#111318] mb-1.5"
                >
                  Header Row (skips vendor logos &amp; terms above this row)
                </label>
                <select
                  id="header-row-select"
                  value={file.headerRowIndex}
                  onChange={(e) => onUpdateHeaderRow(activeSide, Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                >
                  {Array.from({ length: maxHeaderChoices }, (_, idx) => {
                    const preview = (rows[idx] ?? [])
                      .filter(Boolean)
                      .slice(0, 4)
                      .join(' · ');
                    return (
                      <option key={idx} value={idx}>
                        Row {idx + 1}: {preview || '(blank row)'}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {FIELDS.map((field) => (
                  <div key={field.key}>
                    <label
                      htmlFor={`map-${activeSide}-${field.key}`}
                      className="block text-xs font-medium text-[#111318] mb-1"
                    >
                      {field.label}
                      {field.required && <span className="text-[#BE123C] ml-0.5">*</span>}
                    </label>
                    <select
                      id={`map-${activeSide}-${field.key}`}
                      value={mapping[field.key] === null ? '' : String(mapping[field.key])}
                      onChange={(e) => {
                        const val = e.target.value === '' ? null : Number(e.target.value);
                        onUpdateMapping(activeSide, field.key, val);
                      }}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E2E6EE] rounded-lg text-[#111318] focus:outline-none focus:border-[#0D6E66] focus:ring-1 focus:ring-[#0D6E66]/20"
                    >
                      <option value="">Not mapped</option>
                      {headerRow.map((colName, idx) => (
                        <option key={idx} value={idx}>
                          Col {idx + 1}: {colName || '(Untitled)'}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div>
                <div className="text-xs font-semibold text-[#111318] mb-2">
                  First 5 Data Rows Preview
                </div>
                <div className="overflow-x-auto bg-white border border-[#E2E6EE] rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#F8F9FB] border-b border-[#E2E6EE]">
                        {headerRow.map((h, i) => (
                          <th
                            key={i}
                            className="px-2.5 py-2 font-medium text-[#475569] whitespace-nowrap"
                          >
                            {h || `Col ${i + 1}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F4F8] font-mono tabular-nums">
                      {previewRows.map((r, rIdx) => (
                        <tr key={rIdx}>
                          {headerRow.map((_, cIdx) => (
                            <td
                              key={cIdx}
                              className="px-2.5 py-1.5 text-[#111318] whitespace-nowrap max-w-[160px] truncate"
                            >
                              {r[cIdx] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-3.5 bg-white border-t border-[#E2E6EE] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rb-btn-ink px-5 py-2 text-xs font-medium rounded-lg cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
