import { AlertTriangle, ArrowRight, CheckCircle2, Info, RotateCcw, X } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'warning';

export interface ActionToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  detail?: string;
  actionLabel?: string;
  actionKind?: 'navigate' | 'undo';
  onAction?: () => void;
}

interface ActionToastStackProps {
  toasts: ActionToastItem[];
  onDismiss: (id: string) => void;
}

export function ActionToastStack({ toasts, onDismiss }: ActionToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Workspace notifications"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 w-[360px] max-w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'warning'
              ? AlertTriangle
              : Info;
        const iconColor =
          toast.tone === 'success'
            ? 'text-[#4ADE80]'
            : toast.tone === 'warning'
              ? 'text-[#FBBF24]'
              : 'text-[#2DD4BF]';

        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto rb-toast-in bg-[#111318] text-[#F8F9FB] border border-white/[0.12] rounded-xl shadow-2xl overflow-hidden"
          >
            <div className="px-3.5 py-3 flex items-start gap-3">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-white leading-snug">{toast.title}</div>
                {toast.detail && (
                  <p className="text-[11px] text-[#94A3B8] mt-0.5 leading-relaxed">
                    {toast.detail}
                  </p>
                )}
                {toast.actionLabel && toast.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      onDismiss(toast.id);
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-white/[0.1] hover:bg-white/[0.18] text-white border border-white/[0.14] rounded-md transition-colors cursor-pointer"
                  >
                    {toast.actionKind === 'undo' ? (
                      <RotateCcw className="w-3 h-3 text-[#2DD4BF]" />
                    ) : (
                      <ArrowRight className="w-3 h-3 text-[#2DD4BF]" />
                    )}
                    {toast.actionLabel}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 text-[#94A3B8] hover:text-white rounded transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-[2px] w-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full rb-toast-progress ${
                  toast.tone === 'success'
                    ? 'bg-[#22C55E]'
                    : toast.tone === 'warning'
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#14B8A6]'
                }`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
