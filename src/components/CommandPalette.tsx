import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CornerDownLeft, Search, X } from 'lucide-react';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';
import {
  filterCommandPaletteEntries,
  type CommandPaletteEntry,
  type WorkbenchView,
} from '../lib/workbenchMetrics';
import { WorkbenchStageIconVessel } from './CraftIcons';

function resolveEntryView(entry: CommandPaletteEntry): WorkbenchView | null {
  if (entry.payload.kind === 'navigate') return entry.payload.view;
  if (
    entry.payload.kind === 'load_sample' ||
    entry.payload.kind === 'inspect_diff_row' ||
    entry.payload.kind === 'open_pushback' ||
    entry.payload.kind === 'export_csv'
  ) {
    return 'compare';
  }
  if (
    entry.payload.kind === 'select_vendor' ||
    entry.payload.kind === 'open_new_vendor' ||
    entry.payload.kind === 'inspect_vendor_sku'
  ) {
    return 'vendors';
  }
  if (entry.payload.kind === 'handoff_invoices') return 'invoices';
  if (entry.payload.kind === 'handoff_margins') return 'margins';
  if (entry.payload.kind === 'handoff_rfq') return 'rfq';
  return null;
}

interface CommandPaletteProps {
  isOpen: boolean;
  entries: CommandPaletteEntry[];
  onSelect: (entry: CommandPaletteEntry) => void;
  onClose: () => void;
}

const GROUP_ORDER: CommandPaletteEntry['group'][] = [
  'Actions',
  'Navigation',
  'Suppliers',
  'SKUs',
];

export function CommandPalette({
  isOpen,
  entries,
  onSelect,
  onClose,
}: CommandPaletteProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  const visibleEntries = useMemo(
    () => filterCommandPaletteEntries(entries, query),
    [entries, query]
  );

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [isOpen]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((prev) =>
          visibleEntries.length === 0 ? 0 : (prev + 1) % visibleEntries.length
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((prev) =>
          visibleEntries.length === 0
            ? 0
            : (prev - 1 + visibleEntries.length) % visibleEntries.length
        );
      } else if (e.key === 'Enter' && visibleEntries[activeIdx]) {
        e.preventDefault();
        onSelect(visibleEntries[activeIdx]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, visibleEntries, activeIdx, onSelect]);

  if (!isOpen) return null;

  const grouped = GROUP_ORDER.map((group) => ({
    group,
    items: visibleEntries.filter((item) => item.group === group),
  })).filter((g) => g.items.length > 0);

  let runningIndex = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh] px-4 bg-[#111318]/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white border border-[#E2E6EE] rounded-xl shadow-lg overflow-hidden rb-fade-in"
      >
        {/* Search Header */}
        <div className="px-4 py-3.5 border-b border-[#E2E6EE] flex items-center gap-3">
          <Search className="w-4 h-4 text-[#475569] shrink-0" />
          <input
            ref={inputRef}
            data-autofocus="true"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to workspace, search any SKU (e.g. USB, Matcha), or run an action..."
            aria-label="Command search input"
            className="flex-1 text-sm text-[#111318] placeholder:text-[#475569] bg-transparent focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 text-[#475569] hover:text-[#111318] rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[56vh] overflow-y-auto py-2">
          {grouped.length === 0 ? (
            <div className="py-10 px-6 text-center text-xs text-[#475569]">
              No workspaces, suppliers, or SKUs match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            grouped.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <div className="px-4 py-1.5 text-[11px] font-medium text-[#475569]">
                  {section.group}
                </div>
                {section.items.map((entry) => {
                  runningIndex += 1;
                  const idx = runningIndex;
                  const isSelected = idx === activeIdx;
                  const entryView = resolveEntryView(entry);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => onSelect(entry)}
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#F1F4F8] text-[#111318]'
                          : 'text-[#111318] hover:bg-[#F8F9FB]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {entryView && <WorkbenchStageIconVessel view={entryView} size="sm" />}
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#111318] truncate">
                            {entry.title}
                          </div>
                          <div className="text-xs text-[#475569] truncate mt-0.5">
                            {entry.subtitle}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {entry.shortcut && (
                          <kbd className="font-mono text-[10px] text-[#475569]">
                            {entry.shortcut}
                          </kbd>
                        )}
                        <ArrowRight
                          className={`w-3.5 h-3.5 transition-opacity ${
                            isSelected ? 'text-[#0D6E66] opacity-100' : 'text-[#CBD2DE] opacity-0'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2.5 border-t border-[#E2E6EE] bg-[#F8F9FB] flex items-center justify-between text-[11px] text-[#475569]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono text-[#111318]">↑↓</kbd> Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3 text-[#111318]" /> Run
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="font-mono text-[#111318]">Esc</kbd> Close
            </span>
          </div>
          <span className="font-mono tabular-nums">{visibleEntries.length} results</span>
        </div>
      </div>
    </div>
  );
}
