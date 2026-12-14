/**
 * AnimatedStepper Component
 * Adapted for RateBook using motion/react (Power3 easing, spring dynamic height,
 * native accessible <button> step indicators, and editorial/workbench theme variants).
 */

import React, {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import { Check } from 'lucide-react';
import { clampStep, computeStepDirection } from '../lib/stepperState';

export type StepperVariant = 'editorial' | 'workbench';

const StepperContext = createContext<{ variant: StepperVariant; compact: boolean }>({
  variant: 'workbench',
  compact: false,
});

export interface StepProps {
  title?: string;
  label?: string;
  children: ReactNode;
}

export interface AnimatedStepperProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  initialStep?: number;
  currentStep?: number;
  onStepChange?: (step: number) => void;
  onFinalStepCompleted?: () => void;
  variant?: StepperVariant;
  compact?: boolean;
  hideFooter?: boolean;
  disableNext?: boolean;
  stepCircleContainerClassName?: string;
  stepContainerClassName?: string;
  contentClassName?: string;
  footerClassName?: string;
  backButtonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  nextButtonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  backButtonText?: string;
  nextButtonText?: string;
  completeButtonText?: string;
  disableStepIndicators?: boolean;
  renderStepIndicator?: (props: {
    step: number;
    currentStep: number;
    label?: string;
    onStepClick: (clicked: number) => void;
  }) => ReactNode;
}

const POWER3_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function AnimatedStepper({
  children,
  initialStep = 1,
  currentStep: controlledStep,
  onStepChange = () => {},
  onFinalStepCompleted = () => {},
  variant = 'workbench',
  compact = false,
  hideFooter = false,
  disableNext = false,
  stepCircleContainerClassName = '',
  stepContainerClassName = '',
  contentClassName = '',
  footerClassName = '',
  backButtonProps = {},
  nextButtonProps = {},
  backButtonText = 'Back',
  nextButtonText = 'Continue',
  completeButtonText = 'Complete',
  disableStepIndicators = false,
  renderStepIndicator,
  className = '',
  ...rest
}: AnimatedStepperProps) {
  const stepsArray = Children.toArray(children);
  const totalSteps = stepsArray.length;
  const isControlled = typeof controlledStep === 'number';

  const [internalStep, setInternalStep] = useState<number>(() =>
    clampStep(initialStep, totalSteps)
  );
  const currentStep = isControlled
    ? clampStep(controlledStep, totalSteps)
    : internalStep;

  const prevStepRef = useRef<number>(currentStep);
  const [direction, setDirection] = useState<number>(0);

  useEffect(() => {
    if (prevStepRef.current !== currentStep) {
      setDirection(computeStepDirection(prevStepRef.current, currentStep));
      prevStepRef.current = currentStep;
    }
  }, [currentStep]);

  const isCompleted = currentStep > totalSteps;
  const isLastStep = currentStep === totalSteps;

  const updateStep = (newStep: number, explicitDir?: number) => {
    const nextClamped = clampStep(newStep, totalSteps);
    const dir = explicitDir ?? computeStepDirection(currentStep, nextClamped);
    setDirection(dir);
    prevStepRef.current = nextClamped;
    if (!isControlled) {
      setInternalStep(nextClamped);
    }
    if (nextClamped > totalSteps) {
      onFinalStepCompleted();
    } else {
      onStepChange(nextClamped);
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      updateStep(currentStep - 1, -1);
    }
  };

  const handleNext = () => {
    if (!isLastStep && !disableNext) {
      updateStep(currentStep + 1, 1);
    }
  };

  const handleComplete = () => {
    if (disableNext) return;
    if (isControlled) {
      onFinalStepCompleted();
    } else {
      updateStep(totalSteps + 1, 1);
    }
  };

  const isEditorial = variant === 'editorial';

  const stepLabels = stepsArray.map((node, idx) => {
    if (isValidElement(node)) {
      const props = (node as ReactElement<StepProps>).props;
      return props.label || props.title || `Step ${idx + 1}`;
    }
    return `Step ${idx + 1}`;
  });

  const surfaceShellClasses = isEditorial
    ? 'rounded-2xl border border-[#E2E8F0] bg-white'
    : 'rb-surface rounded-xl bg-white';

  return (
    <StepperContext.Provider value={{ variant, compact }}>
      <div className={`w-full ${className}`} {...rest}>
        <div className={`w-full overflow-hidden ${surfaceShellClasses} ${stepCircleContainerClassName}`}>
        {/* Indicators */}
        <div
          className={`flex w-full items-center ${
            compact ? 'px-5 pt-4 pb-3' : 'px-6 sm:px-7 pt-5 pb-3.5'
          } border-b ${isEditorial ? 'border-[#E2E8F0] bg-[#F8FAFC]' : 'border-[#E2E6EE] bg-[#F8F9FB]'} ${stepContainerClassName}`}
        >
          {stepsArray.map((_, index) => {
            const stepNumber = index + 1;
            const isNotLastStep = index < totalSteps - 1;
            const label = stepLabels[index];
            return (
              <React.Fragment key={stepNumber}>
                {renderStepIndicator ? (
                  renderStepIndicator({
                    step: stepNumber,
                    currentStep,
                    label,
                    onStepClick: (clicked) => {
                      updateStep(clicked);
                    },
                  })
                ) : (
                  <StepIndicator
                    step={stepNumber}
                    label={label}
                    variant={variant}
                    compact={compact}
                    disableStepIndicators={disableStepIndicators}
                    currentStep={currentStep}
                    onClickStep={(clicked) => {
                      updateStep(clicked);
                    }}
                  />
                )}
                {isNotLastStep && (
                  <StepConnector isComplete={currentStep > stepNumber} variant={variant} />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Dynamic Height Slide Content Area */}
        <StepContentWrapper
          isCompleted={isCompleted}
          currentStep={currentStep}
          direction={direction}
          className={`${compact ? 'px-5' : 'px-6 sm:px-7'} ${contentClassName}`}
        >
          {stepsArray[currentStep - 1] ?? null}
        </StepContentWrapper>

        {/* Footer Actions */}
        {!isCompleted && !hideFooter && (
          <div
            className={`${
              compact ? 'px-5 pb-4 pt-3' : 'px-6 sm:px-7 pb-5 pt-3.5'
            } border-t ${isEditorial ? 'border-[#E2E8F0] bg-white' : 'border-[#E2E6EE] bg-[#F8F9FB]/60'} ${footerClassName}`}
          >
            <div className={`flex items-center gap-3 ${currentStep !== 1 ? 'justify-between' : 'justify-end'}`}>
              {currentStep !== 1 && (
                <button
                  type="button"
                  onClick={handleBack}
                  className={`text-xs font-medium transition-colors duration-200 cursor-pointer px-3 py-1.5 rounded-full ${
                    isEditorial
                      ? 'text-[hsl(215,25%,32%)] hover:text-[#0f172a] hover:bg-[#F1F5F9]'
                      : 'text-[#475569] hover:text-[#111318] hover:bg-[#F1F4F8]'
                  }`}
                  {...backButtonProps}
                >
                  {backButtonText}
                </button>
              )}
              <button
                type="button"
                disabled={disableNext}
                onClick={isLastStep ? handleComplete : handleNext}
                className={
                  isEditorial
                    ? 'rb-pill-action px-6 py-2.5 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-45'
                    : 'rb-btn-ink px-5 py-2 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-45 transition-transform active:scale-[0.98]'
                }
                {...nextButtonProps}
              >
                {isLastStep ? completeButtonText : nextButtonText}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
    </StepperContext.Provider>
  );
}

/**
 * Step Content Wrapper with ResizeObserver dynamic height and spring transition
 */
function StepContentWrapper({
  isCompleted,
  currentStep,
  direction,
  children,
  className = '',
}: {
  isCompleted: boolean;
  currentStep: number;
  direction: number;
  children: ReactNode;
  className?: string;
}) {
  const [parentHeight, setParentHeight] = useState<number>(0);

  return (
    <motion.div
      style={{ position: 'relative', overflow: 'hidden' }}
      animate={{ height: isCompleted ? 0 : parentHeight > 0 ? parentHeight : 'auto' }}
      transition={{ duration: 0.38, ease: POWER3_EASE }}
      className={className}
    >
      <AnimatePresence initial={false} mode="wait" custom={direction}>
        {!isCompleted && children && (
          <SlideTransition
            key={currentStep}
            direction={direction}
            onHeightReady={(h) => setParentHeight(h)}
          >
            {children}
          </SlideTransition>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function SlideTransition({
  children,
  direction,
  onHeightReady,
}: {
  children: ReactNode;
  direction: number;
  onHeightReady: (height: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    onHeightReady(el.offsetHeight);

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (containerRef.current) {
        onHeightReady(containerRef.current.offsetHeight);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [children, onHeightReady]);

  return (
    <motion.div
      ref={containerRef}
      custom={direction}
      variants={stepVariants}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{
        x: { duration: 0.32, ease: POWER3_EASE },
        opacity: { duration: 0.22 },
      }}
      className="w-full"
    >
      {children}
    </motion.div>
  );
}

const stepVariants: Variants = {
  enter: (dir: number) => ({
    x: dir >= 0 ? 22 : -22,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (dir: number) => ({
    x: dir >= 0 ? -22 : 22,
    opacity: 0,
  }),
};

/**
 * Step Sub-component for individual step content
 */
export function Step({ children, title }: StepProps) {
  const { variant, compact } = useContext(StepperContext);
  const isEditorial = variant === 'editorial';

  return (
    <div className={compact ? 'py-4' : 'py-5'}>
      {title && (
        <h3
          className={
            isEditorial
              ? 'mb-3 font-editorial text-[24px] sm:text-[26px] leading-[1.15] tracking-[0em] font-normal text-[#0f172a]'
              : 'mb-2.5 font-display text-base sm:text-[17px] leading-snug tracking-[-0.02em] font-semibold text-[#111318]'
          }
        >
          {title}
        </h3>
      )}
      <div className="leading-relaxed">{children}</div>
    </div>
  );
}

/**
 * Native Accessible Step Indicator Button
 */
function StepIndicator({
  step,
  label,
  currentStep,
  variant,
  compact,
  onClickStep,
  disableStepIndicators = false,
}: {
  step: number;
  label?: string;
  currentStep: number;
  variant: StepperVariant;
  compact: boolean;
  onClickStep: (clicked: number) => void;
  disableStepIndicators?: boolean;
}) {
  const status = currentStep === step ? 'active' : currentStep < step ? 'inactive' : 'complete';
  const isEditorial = variant === 'editorial';

  const activeBg = '#FFFFFF';
  const activeColor = isEditorial ? '#0f172a' : '#0D6E66';
  const activeBorder = isEditorial ? '#000000' : '#0D6E66';
  const completeBg = isEditorial ? '#000000' : '#0D6E66';
  const completeColor = '#FFFFFF';
  const completeBorder = isEditorial ? '#000000' : '#0D6E66';
  const inactiveBg = '#FFFFFF';
  const inactiveColor = '#64748B';
  const inactiveBorder = '#CBD5E1';

  return (
    <div className="flex items-center gap-2 shrink-0">
      <div className="relative flex items-center justify-center">
        <motion.button
          type="button"
          disabled={disableStepIndicators}
          aria-label={label ? `Step ${step}: ${label}` : `Go to step ${step}`}
          aria-current={status === 'active' ? 'step' : undefined}
          data-testid={`stepper-indicator-${step}`}
          onClick={() => !disableStepIndicators && onClickStep(step)}
          animate={status}
          variants={{
            inactive: {
              scale: 1,
              backgroundColor: inactiveBg,
              color: inactiveColor,
              borderColor: inactiveBorder,
            },
            active: {
              scale: 1,
              backgroundColor: activeBg,
              color: activeColor,
              borderColor: activeBorder,
            },
            complete: {
              scale: 1,
              backgroundColor: completeBg,
              color: completeColor,
              borderColor: completeBorder,
            },
          }}
          transition={{ duration: 0.25, ease: POWER3_EASE }}
          className={`flex items-center justify-center rounded-full border-2 font-mono font-semibold transition-shadow ${
            compact ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-xs'
          } ${!disableStepIndicators ? 'cursor-pointer' : 'cursor-default'}`}
        >
          {status === 'complete' ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <span>0{step}</span>
          )}
        </motion.button>

        {status === 'active' && (
          <motion.span
            layoutId={`rb-stepper-glow-${variant}`}
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-1 rounded-full ${
              isEditorial ? 'bg-[#0f172a]/10' : 'bg-[#0D6E66]/15'
            } blur-[3px]`}
            transition={{ duration: 0.3, ease: POWER3_EASE }}
          />
        )}
      </div>

      {label && (
        <button
          type="button"
          disabled={disableStepIndicators}
          onClick={() => !disableStepIndicators && onClickStep(step)}
          className={`hidden sm:inline-block text-left text-xs font-medium whitespace-nowrap transition-colors ${
            status === 'active'
              ? isEditorial
                ? 'text-[#0f172a] font-semibold'
                : 'text-[#111318] font-semibold'
              : status === 'complete'
                ? 'text-[#334155]'
                : 'text-[#64748B]'
          } ${!disableStepIndicators ? 'cursor-pointer hover:text-[#0f172a]' : 'cursor-default'}`}
        >
          {label}
        </button>
      )}
    </div>
  );
}

/**
 * Animated Connector Rail between Step Indicators
 */
function StepConnector({
  isComplete,
  variant,
}: {
  isComplete: boolean;
  variant: StepperVariant;
}) {
  return (
    <div
      aria-hidden="true"
      className="relative mx-2.5 sm:mx-3.5 h-[2px] flex-1 min-w-[16px] overflow-hidden rounded-full bg-[#E2E8F0]"
    >
      <motion.div
        className={`absolute inset-0 origin-left ${
          variant === 'editorial' ? 'bg-[#000000]' : 'bg-[#0D6E66]'
        }`}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: isComplete ? 1 : 0 }}
        transition={{ duration: 0.45, ease: POWER3_EASE }}
      />
    </div>
  );
}

export default AnimatedStepper;
