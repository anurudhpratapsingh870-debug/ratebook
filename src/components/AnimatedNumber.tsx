import { useEffect, useRef, useState } from 'react';
import { formatCurrencyValue } from '../lib/diffEngine';

interface AnimatedCurrencyProps {
  value: number;
  currency: string;
  prefix?: string;
  className?: string;
  testId?: string;
  animateFromZero?: boolean;
}

/**
 * Smooth cubic-out tabular currency counter (300ms settling curve).
 * Respects prefers-reduced-motion and renders exact value on SSR / first frame.
 */
export function AnimatedCurrency({
  value,
  currency,
  prefix = '',
  className = '',
  testId,
  animateFromZero = false,
}: AnimatedCurrencyProps) {
  const [displayValue, setDisplayValue] = useState<number>(value);
  const prevRef = useRef<number>(animateFromZero ? 0 : value);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = value;
    prevRef.current = endVal;

    if (
      typeof window === 'undefined' ||
      Math.abs(endVal - startVal) < 0.01 ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      setDisplayValue(endVal);
      return;
    }

    const duration = 300;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayValue(startVal + (endVal - startVal) * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplayValue(endVal);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value]);

  return (
    <span data-testid={testId} className={`tabular-nums ${className}`}>
      {prefix}
      {formatCurrencyValue(displayValue, currency)}
    </span>
  );
}

interface AnimatedIntegerProps {
  value: number;
  className?: string;
  prefix?: string;
  suffix?: string;
  animateOnMount?: boolean;
}

/**
 * Crisp tabular integer count-up animation for comparison summary metrics.
 * Immediately renders exact target under prefers-reduced-motion.
 */
export function AnimatedInteger({
  value,
  className = '',
  prefix = '',
  suffix = '',
  animateOnMount = true,
}: AnimatedIntegerProps) {
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const [displayValue, setDisplayValue] = useState<number>(
    animateOnMount && !reduced && value > 0 ? 0 : value
  );
  const prevRef = useRef<number>(animateOnMount && !reduced && value > 0 ? 0 : value);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = value;
    prevRef.current = endVal;

    if (
      typeof window === 'undefined' ||
      startVal === endVal ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      setDisplayValue(endVal);
      return;
    }

    const duration = 340;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayValue(Math.round(startVal + (endVal - startVal) * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplayValue(endVal);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value]);

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {displayValue.toLocaleString('en-US')}
      {suffix}
    </span>
  );
}
