import { useEffect, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { motion } from 'motion/react';
import {
  computeTimelineSummary,
  type ProcessTimelineItem,
  type TimelineStepState,
} from '../lib/processTimeline';
import { InitialsAvatar } from './InitialsAvatar';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (ev: MediaQueryListEvent) => setReduced(ev.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

export interface ProcessTimelineProps {
  title: string;
  subtitle?: string;
  items: ReadonlyArray<ProcessTimelineItem>;
  footerText?: string;
  footerAction?: ReactNode;
  compact?: boolean;
  forceReducedLayout?: boolean;
  className?: string;
  testId?: string;
}

const TRUST_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

function StatePill({
  state,
  label,
}: {
  state: TimelineStepState | 'verified';
  label: string;
}) {
  if (state === 'done' || state === 'verified') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1 font-editorial-sans text-[11px] font-semibold text-[#15803D] whitespace-nowrap shrink-0">
        <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (state === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 py-1 font-editorial-sans text-[11px] font-semibold text-[#4F46E5] max-w-full">
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
          <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-[#4F46E5] opacity-65" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-[#4F46E5]" />
        </span>
        <span className="leading-snug sm:truncate sm:max-w-[260px]">{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1 font-editorial-sans text-[11px] font-medium text-[#71717A] whitespace-nowrap shrink-0">
      {label}
    </span>
  );
}

export function ProcessTimeline({
  title,
  subtitle,
  items,
  footerText = 'Deterministic row verification · Zero AI estimation',
  footerAction,
  compact = false,
  forceReducedLayout = false,
  className = '',
  testId = 'process-timeline',
}: ProcessTimelineProps) {
  const prefersReduced = usePrefersReducedMotion();
  const isReducedLayout = Boolean(prefersReduced || forceReducedLayout);
  const summary = computeTimelineSummary(items);
  const overallPillState: TimelineStepState | 'verified' =
    summary.total > 0 && summary.doneCount === summary.total
      ? 'verified'
      : summary.liveCount > 0
        ? 'live'
        : 'pending';

  return (
    <div
      data-testid={testId}
      data-layout={isReducedLayout ? 'reduced-list' : 'connected-rail'}
      className={`rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] font-editorial-sans shadow-[0_1px_2px_rgba(9,9,11,0.04)] overflow-hidden ${className}`}
    >
      {/* Top Header: Summary Count + Status Pill */}
      <div
        className={`${
          compact ? 'px-4 py-3.5 sm:px-5' : 'px-5 py-4 sm:px-6'
        } border-b border-[#E4E4E7] bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3
              className={`${
                compact ? 'text-[15px]' : 'text-base'
              } font-editorial-sans font-bold tracking-[-0.015em] text-[#09090B]`}
            >
              {title}
            </h3>
            <span
              data-testid={`${testId}-top-count`}
              className="font-mono tabular-nums text-[11px] font-medium text-[#71717A]"
            >
              {summary.doneCount}/{summary.total} steps verified
            </span>
          </div>
          {subtitle && (
            <p className="text-xs text-[#71717A] mt-0.5 leading-relaxed">{subtitle}</p>
          )}
        </div>

        <div className="self-start sm:self-center shrink-0">
          <StatePill state={overallPillState} label={summary.statusLabel} />
        </div>
      </div>

      {/* Body: Full Connected Vertical Rail OR Plain Accessible List under prefers-reduced-motion */}
      {isReducedLayout ? (
        <ol
          aria-label={title}
          className="divide-y divide-[#E4E4E7] bg-[#FFFFFF]"
        >
          {items.map((item, idx) => {
            const isPending = item.state === 'pending';
            const isLive = item.state === 'live';
            const isDone = item.state === 'done';

            return (
              <li
                key={item.id}
                data-testid={`${testId}-row-${item.id}`}
                data-state={item.state}
                className={`${
                  compact ? 'px-4 py-3 sm:px-5' : 'px-5 py-3.5 sm:px-6'
                } flex flex-col sm:flex-row sm:items-start justify-between gap-2.5`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`mt-0.5 inline-flex items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                      isDone
                        ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                        : isLive
                          ? 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5]'
                          : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#71717A]'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')} ·{' '}
                    {isDone ? 'Done' : isLive ? 'Active' : 'Queued'}
                  </span>

                  <div className="min-w-0">
                    <div
                      className={`text-sm font-semibold leading-snug ${
                        isPending ? 'text-[#71717A]' : 'text-[#09090B]'
                      }`}
                    >
                      {item.title}
                    </div>
                    <p
                      className={`text-xs mt-0.5 leading-relaxed ${
                        isPending ? 'text-[#71717A]/80' : 'text-[#71717A]'
                      }`}
                    >
                      {item.detail}
                    </p>
                  </div>
                </div>

                {(item.actor || item.metric || item.timestamp) && (
                  <div className="flex items-center gap-2 sm:justify-end shrink-0 pl-12 sm:pl-0">
                    {item.metric && (
                      <span
                        className={`font-mono tabular-nums text-[11px] font-semibold ${
                          isLive
                            ? 'text-[#4F46E5]'
                            : isDone
                              ? 'text-[#09090B]'
                              : 'text-[#71717A]'
                        }`}
                      >
                        {item.metric}
                      </span>
                    )}
                    {item.actor && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] text-[#71717A]">
                        <InitialsAvatar name={item.actor.name} size="xs" />
                        <span className="font-semibold text-[#09090B] truncate max-w-[120px]">
                          {item.actor.name}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <ul
          aria-label={title}
          className={`${compact ? 'px-4 pt-4 pb-2 sm:px-5' : 'px-5 pt-5 pb-2.5 sm:px-6'} bg-[#FFFFFF]`}
        >
          {items.map((item) => {
            const isDone = item.state === 'done';
            const isLive = item.state === 'live';
            const isPending = item.state === 'pending';

            return (
              <motion.li
                key={item.id}
                layout="position"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: TRUST_EASE }}
                data-testid={`${testId}-row-${item.id}`}
                data-state={item.state}
                className="group relative flex items-stretch gap-3.5"
              >
                {/* Self-Contained Marker & Per-Row Downward Connector */}
                <div className="flex flex-col items-center shrink-0">
                  <div className="relative flex h-7 w-7 items-center justify-center shrink-0">
                    {isDone ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]">
                        <Check className="h-3.5 w-3.5 stroke-[2.25]" aria-hidden="true" />
                      </span>
                    ) : isLive ? (
                      <span className="relative flex h-6 w-6 items-center justify-center rounded-full border border-[#C7D2FE] bg-[#EEF2FF]">
                        <span
                          aria-hidden="true"
                          className="motion-safe:animate-ping absolute inline-flex h-4 w-4 rounded-full bg-[#4F46E5]/35"
                        />
                        <span
                          aria-hidden="true"
                          className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#4F46E5]"
                        />
                      </span>
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#E4E4E7] bg-[#FAFAFA]">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-[#A1A1AA]"
                        />
                      </span>
                    )}
                  </div>

                  {/* Self-contained row connector: hidden automatically on the last row */}
                  <span
                    aria-hidden="true"
                    className={`w-[2px] flex-1 min-h-[18px] my-1 rounded-full transition-colors duration-300 group-last:hidden ${
                      isDone ? 'bg-[#16A34A]' : 'bg-[#E4E4E7]'
                    }`}
                  />
                </div>

                {/* Row Content */}
                <div className={`flex-1 min-w-0 ${compact ? 'pb-4' : 'pb-5'} group-last:pb-2.5`}>
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm font-semibold leading-snug ${
                            isPending ? 'text-[#71717A]' : 'text-[#09090B]'
                          }`}
                        >
                          {item.title}
                        </span>
                        {isLive && (
                          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#4F46E5]">
                            In Progress
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-xs mt-1 leading-relaxed ${
                          isPending ? 'text-[#71717A]/80' : 'text-[#71717A]'
                        }`}
                      >
                        {item.detail}
                      </p>
                    </div>

                    {(item.metric || item.timestamp) && (
                      <div className="flex sm:flex-col items-center sm:items-end gap-2 sm:gap-0.5 shrink-0">
                        {item.metric && (
                          <span
                            className={`font-mono tabular-nums text-xs font-semibold ${
                              isLive
                                ? 'text-[#4F46E5]'
                                : isDone
                                  ? 'text-[#09090B]'
                                  : 'text-[#71717A]'
                            }`}
                          >
                            {item.metric}
                          </span>
                        )}
                        {item.timestamp && (
                          <span className="font-mono tabular-nums text-[11px] text-[#71717A]">
                            {item.timestamp}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {item.actor && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <InitialsAvatar name={item.actor.name} size="xs" />
                      <span
                        className={`font-semibold ${
                          isPending ? 'text-[#71717A]' : 'text-[#09090B]'
                        }`}
                      >
                        {item.actor.name}
                      </span>
                      {item.actor.role && (
                        <>
                          <span className="text-[#D4D4D8]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[#71717A]">{item.actor.role}</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}

      {/* Bottom Summary Footer: Count + Status Pill */}
      <div
        className={`${
          compact ? 'px-4 py-3 sm:px-5' : 'px-5 py-3.5 sm:px-6'
        } border-t border-[#E4E4E7] bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs`}
      >
        <div className="flex flex-wrap items-center gap-2 text-[#71717A]">
          <span className="font-mono tabular-nums font-semibold text-[#09090B]">
            {summary.progressPct}% complete
          </span>
          <span className="text-[#D4D4D8]" aria-hidden="true">
            ·
          </span>
          <span>{footerText}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
          {footerAction}
          <span
            data-testid={`${testId}-bottom-pill`}
            className={`inline-flex items-center rounded-xl border px-2.5 py-0.5 font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap ${
              summary.doneCount === summary.total
                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                : summary.liveCount > 0
                  ? 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4F46E5]'
                  : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#71717A]'
            }`}
          >
            {summary.doneCount} Done · {summary.liveCount} Live · {summary.pendingCount} Queued
          </span>
        </div>
      </div>
    </div>
  );
}

export default ProcessTimeline;
