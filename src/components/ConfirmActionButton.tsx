import { useEffect, useState, type ReactNode } from 'react';

interface ConfirmActionButtonProps {
  onConfirm: () => void;
  confirmLabel?: string;
  idleContent: ReactNode;
  ariaLabel: string;
  title?: string;
  idleClassName?: string;
  confirmClassName?: string;
  disabled?: boolean;
}

/**
 * Two-click inline destructive guardrail button (Mercury/Linear pattern).
 * First click arms confirmation for 3.5 seconds; second click executes.
 */
export function ConfirmActionButton({
  onConfirm,
  confirmLabel = 'Confirm?',
  idleContent,
  ariaLabel,
  title,
  idleClassName = 'text-[#475569] hover:text-[#BE123C] transition-colors cursor-pointer',
  confirmClassName = 'px-2 py-0.5 text-[11px] font-semibold bg-[#BE123C] text-white rounded-md hover:bg-[#9F1239] transition-colors whitespace-nowrap cursor-pointer',
  disabled = false,
}: ConfirmActionButtonProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 3500);
    return () => window.clearTimeout(timer);
  }, [armed]);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={armed ? `${confirmLabel} (${ariaLabel})` : ariaLabel}
      title={armed ? 'Click again to confirm' : title ?? ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
      className={armed ? confirmClassName : idleClassName}
    >
      {armed ? confirmLabel : idleContent}
    </button>
  );
}
