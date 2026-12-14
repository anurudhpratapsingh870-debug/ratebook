import { useRef } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useModalFocusTrap } from '../lib/useModalFocusTrap';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: {
  title: string;
  rows: { keys: string[]; label: string }[];
}[] = [
  {
    title: 'Global Navigation',
    rows: [
      { keys: ['⌘', 'K'], label: 'Open Quick Command & SKU Search' },
      { keys: ['G', 'O'], label: 'Jump to Overview Desk' },
      { keys: ['G', '1'], label: 'Jump to Compare Price Lists' },
      { keys: ['G', '2'], label: 'Jump to Vendor Workspaces' },
      { keys: ['G', '3'], label: 'Jump to Invoice Guard' },
      { keys: ['G', '4'], label: 'Jump to RFQ Bid Leveling' },
      { keys: ['G', '5'], label: 'Jump to Retail Margin Guard' },
      { keys: ['G', '6'], label: 'Jump to Disputes & Recovery' },
      { keys: ['G', 'T'], label: 'Jump to Team & Approvals' },
      { keys: ['G', 'B'], label: 'Jump to Billing & Plans' },
      { keys: ['G', 'S'], label: 'Jump to Settings & Integrations' },
    ],
  },
  {
    title: 'Ledger & Inspector Flow',
    rows: [
      { keys: ['J'], label: 'Highlight next SKU row in Compare Ledger' },
      { keys: ['K'], label: 'Highlight previous SKU row in Compare Ledger' },
      { keys: ['Enter'], label: 'Open Unit-Cost Inspector for focused row' },
      { keys: ['↑', '↓'], label: 'Cycle rows while Row Inspector is open' },
      { keys: ['?'], label: 'Toggle this Keyboard Shortcuts reference' },
      { keys: ['Esc'], label: 'Close active drawer, modal, or bulk selection' },
    ],
  },
];

export function ShortcutsModal({ isOpen, onClose }: ShortcutsModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap(isOpen, dialogRef, onClose);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#111318]/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white border border-[#E2E6EE] rounded-xl shadow-lg overflow-hidden rb-fade-in"
      >
        <div className="px-6 py-4 border-b border-[#E2E6EE] flex items-center justify-between gap-3 bg-[#F8F9FB]">
          <div className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-[#0D6E66]" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#111318]">
                Keyboard Workflows &amp; Accelerators
              </h2>
              <p className="text-xs text-[#475569]">
                Navigate procurement stages and audit SKU tables without leaving the keyboard.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="p-1.5 text-[#475569] hover:text-[#111318] hover:bg-[#E2E6EE]/60 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <div className="text-xs font-semibold text-[#111318] pb-2 mb-2.5 border-b border-[#E2E6EE]">
                {group.title}
              </div>
              <div className="space-y-2">
                {group.rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-[#475569]">{row.label}</span>
                    <span className="inline-flex items-center gap-1 shrink-0">
                      {row.keys.map((k, idx) => (
                        <kbd
                          key={`${row.label}-${idx}`}
                          className="font-mono text-[10px] font-medium text-[#111318] bg-[#F1F4F8] border border-[#CBD2DE] rounded px-1.5 py-0.5 min-w-[22px] text-center shadow-[0_1px_0_rgba(17,17,19,0.06)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-6 py-3 border-t border-[#E2E6EE] bg-[#F8F9FB] flex items-center justify-between text-[11px] text-[#475569]">
          <span>Shortcuts automatically pause while typing inside any text input or search box.</span>
          <span className="font-mono">Press Esc to close</span>
        </div>
      </div>
    </div>
  );
}
