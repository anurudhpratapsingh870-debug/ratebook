import { useMemo, useState } from 'react';
import { ArrowRight, Check, RotateCcw } from 'lucide-react';
import { motion } from 'motion/react';
import { AnimatedStepper, Step } from './AnimatedStepper';

export interface DemoScenarioConfig {
  id: 'shrinkflation' | 'overbill' | 'surcharge';
  stepNum: string;
  shortLabel: string;
  sku: string;
  itemTitle: string;
  supplier: string;
  baselineSpec: string;
  rawLabel: string;
  normalizedLabel: string;
  slider1Label: string;
  slider1Min: number;
  slider1Max: number;
  slider1Step: number;
  slider1Default: number;
  slider1Unit: string;
  slider2Label: string;
  slider2Min: number;
  slider2Max: number;
  slider2Step: number;
  slider2Default: number;
  slider2Unit: string;
  outputTarget: string;
}

export const DEMO_SCENARIOS: DemoScenarioConfig[] = [
  {
    id: 'shrinkflation',
    stepNum: '01',
    shortLabel: 'Pack Shrinkflation',
    sku: 'NSF-0014',
    itemTitle: 'Cold-Brew Concentrate 32oz',
    supplier: 'NorthStar Specialty Wholesale',
    baselineSpec: '$24.00 / 12 pk · $2.00 / unit',
    rawLabel: 'Raw Case Price',
    normalizedLabel: 'Pack-Normalized Unit Cost',
    slider1Label: 'Updated Pack Count',
    slider1Min: 8,
    slider1Max: 14,
    slider1Step: 1,
    slider1Default: 10,
    slider1Unit: 'units/case',
    slider2Label: 'Monthly Volume',
    slider2Min: 20,
    slider2Max: 400,
    slider2Step: 10,
    slider2Default: 120,
    slider2Unit: 'cases/mo',
    outputTarget: '1-Page CFO Brief & Rate Card Lock',
  },
  {
    id: 'overbill',
    stepNum: '02',
    shortLabel: 'QBO Invoice Drift',
    sku: 'INV-8841',
    itemTitle: 'Ceremonial Matcha Tin 100g',
    supplier: 'Kyoto Botanicals Direct (QBO #4409)',
    baselineSpec: '$6.25 / unit · Contract Approved',
    rawLabel: 'Invoice Line Rate',
    normalizedLabel: 'Approved Contract Audit',
    slider1Label: 'Billed Unit Rate',
    slider1Min: 6.0,
    slider1Max: 8.5,
    slider1Step: 0.05,
    slider1Default: 7.1,
    slider1Unit: 'USD/unit',
    slider2Label: 'Monthly Billed Qty',
    slider2Min: 100,
    slider2Max: 1200,
    slider2Step: 20,
    slider2Default: 480,
    slider2Unit: 'units/mo',
    outputTarget: 'QuickBooks Online VendorCredit',
  },
  {
    id: 'surcharge',
    stepNum: '03',
    shortLabel: 'Unapproved Fee',
    sku: 'QBO-4409',
    itemTitle: 'Q4 Fuel & Handling Clause',
    supplier: 'EuroTech & Midwest Logistics',
    baselineSpec: '$0.00 / bill · Excluded by FOB Clause',
    rawLabel: 'Total Bill Summary',
    normalizedLabel: 'Contract & ECB FX Guard',
    slider1Label: 'Billed Surcharge / Invoice',
    slider1Min: 0,
    slider1Max: 320,
    slider1Step: 5,
    slider1Default: 145,
    slider1Unit: 'USD/bill',
    slider2Label: 'Invoices / Month',
    slider2Min: 4,
    slider2Max: 36,
    slider2Step: 1,
    slider2Default: 12,
    slider2Unit: 'bills/mo',
    outputTarget: 'Itemized Pushback Memo + Approval',
  },
];

interface LandingInteractiveDemoProps {
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onRunFullAudit: () => void;
}

export function PipelineSchematicSvg({ activeStage }: { activeStage: number }) {
  const stages = [
    { x: 18, label: '01 INGEST', sub: 'XLSX · CSV · PDF' },
    { x: 196, label: '02 NORMALIZE', sub: 'PACK · WT · ECB FX' },
    { x: 374, label: '03 RECOVER', sub: 'BRIEF · QBO CREDIT' },
  ];

  return (
    <svg
      viewBox="0 0 540 84"
      className="w-full h-auto block"
      role="img"
      aria-label="RateBook pipeline schematic: ingest catalogs, normalize pack weight and FX, recover AP credits"
    >
      <defs>
        <pattern id="rb-schematic-dots" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.8" fill="#CBD2DE" opacity="0.55" />
        </pattern>
      </defs>

      <rect x="0" y="0" width="540" height="84" rx="8" fill="#F8FAFC" />
      <rect x="0" y="0" width="540" height="84" rx="8" fill="url(#rb-schematic-dots)" />

      {/* Connecting precision rails */}
      <line x1="166" y1="42" x2="196" y2="42" stroke="#CBD5E1" strokeWidth="1.5" />
      <line x1="344" y1="42" x2="374" y2="42" stroke="#CBD5E1" strokeWidth="1.5" />

      {/* Active signal rail highlight */}
      {activeStage >= 1 && (
        <line x1="166" y1="42" x2="196" y2="42" stroke="#0f172a" strokeWidth="2" />
      )}
      {activeStage >= 2 && (
        <line x1="344" y1="42" x2="374" y2="42" stroke="#0f172a" strokeWidth="2" />
      )}

      <polygon points="193,38 198,42 193,46" fill={activeStage >= 1 ? '#0f172a' : '#94A3B8'} />
      <polygon points="371,38 376,42 371,46" fill={activeStage >= 2 ? '#0f172a' : '#94A3B8'} />

      {stages.map((st, idx) => {
        const isActive = idx === activeStage;
        const isPassed = idx < activeStage;
        return (
          <g key={st.label}>
            <rect
              x={st.x}
              y="14"
              width="148"
              height="56"
              rx="6"
              fill={isActive ? '#0f172a' : '#FFFFFF'}
              stroke={isActive ? '#0f172a' : isPassed ? '#334155' : '#CBD5E1'}
              strokeWidth={isActive ? '1.75' : '1.2'}
            />
            <text
              x={st.x + 14}
              y="36"
              fill={isActive ? '#FFFFFF' : '#0f172a'}
              fontSize="10"
              fontWeight="700"
              fontFamily="'IBM Plex Mono', monospace"
            >
              {st.label}
            </text>
            <text
              x={st.x + 14}
              y="54"
              fill={isActive ? '#CBD5E1' : '#475569'}
              fontSize="10"
              fontWeight="500"
              fontFamily="'IBM Plex Mono', monospace"
            >
              {st.sub}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function computeScenarioMath(scenario: DemoScenarioConfig, val1: number, val2: number) {
  if (scenario.id === 'shrinkflation') {
    const baseCasePrice = 24.0;
    const basePack = 12;
    const baseUnit = baseCasePrice / basePack;
    const newUnit = baseCasePrice / val1;
    const unitDelta = newUnit - baseUnit;
    const pctDelta = ((newUnit - baseUnit) / baseUnit) * 100;
    const monthlyLeak = Math.max(0, unitDelta * val1 * val2);
    const annualLeak = monthlyLeak * 12;
    return {
      rawSummary: '$24.00 vs $24.00 (0.0% case change)',
      rawFlag: 'Missed by raw case diff',
      normalizedSummary: `$${baseUnit.toFixed(2)} → $${newUnit.toFixed(2)} / unit`,
      pctDisplay: `${pctDelta >= 0 ? '+' : ''}${pctDelta.toFixed(1)}%`,
      monthlyImpact: unitDelta * val1 * val2,
      annualImpact: annualLeak,
      isAlert: pctDelta > 0.01,
      isSavings: pctDelta < -0.01,
      memoSnippet: `Unit cost rose ${pctDelta.toFixed(1)}% via pack cut (${basePack} → ${val1} units/case). Request rate hold at $2.00/unit.`,
    };
  }

  if (scenario.id === 'overbill') {
    const approvedRate = 6.25;
    const unitDelta = val1 - approvedRate;
    const pctDelta = ((val1 - approvedRate) / approvedRate) * 100;
    const monthlyImpact = unitDelta * val2;
    const annualImpact = monthlyImpact * 12;
    return {
      rawSummary: `$${(val1 * val2).toFixed(2)} total invoice line`,
      rawFlag: 'Approved by 3-way PO header match',
      normalizedSummary: `$${approvedRate.toFixed(2)} → $${val1.toFixed(2)} / unit`,
      pctDisplay: `${pctDelta >= 0 ? '+' : ''}${pctDelta.toFixed(1)}%`,
      monthlyImpact,
      annualImpact,
      isAlert: unitDelta > 0.005,
      isSavings: unitDelta < -0.005,
      memoSnippet: `Draft QBO VendorCredit for $${Math.max(0, monthlyImpact).toFixed(2)} (${val2} units × $${Math.max(0, unitDelta).toFixed(2)} variance).`,
    };
  }

  const monthlyImpact = val1 * val2;
  const annualImpact = monthlyImpact * 12;
  return {
    rawSummary: `${val2} supplier bills auto-coded to Freight`,
    rawFlag: 'Buried in header-level shipping fees',
    normalizedSummary: `$0.00 clause → $${val1.toFixed(2)} / bill`,
    pctDisplay: val1 > 0 ? 'UNAUTHORIZED' : 'COMPLIANT',
    monthlyImpact,
    annualImpact,
    isAlert: val1 > 0,
    isSavings: false,
    memoSnippet: `Flag ${val2} QBO bills citing Section 4.2 FOB clause; hold $${monthlyImpact.toFixed(0)}/mo until credit posts.`,
  };
}

export function LandingInteractiveDemo({
  activeIndex,
  onSelectIndex,
  onRunFullAudit,
}: LandingInteractiveDemoProps) {
  const safeIndex = Math.max(0, Math.min(DEMO_SCENARIOS.length - 1, activeIndex));
  const activeScenario = DEMO_SCENARIOS[safeIndex];

  const [normalizedView, setNormalizedView] = useState(true);
  const [slider1ByScenario, setSlider1ByScenario] = useState<Record<string, number>>({
    shrinkflation: DEMO_SCENARIOS[0].slider1Default,
    overbill: DEMO_SCENARIOS[1].slider1Default,
    surcharge: DEMO_SCENARIOS[2].slider1Default,
  });
  const [slider2ByScenario, setSlider2ByScenario] = useState<Record<string, number>>({
    shrinkflation: DEMO_SCENARIOS[0].slider2Default,
    overbill: DEMO_SCENARIOS[1].slider2Default,
    surcharge: DEMO_SCENARIOS[2].slider2Default,
  });

  const handleReset = () => {
    setSlider1ByScenario((prev) => ({
      ...prev,
      [activeScenario.id]: activeScenario.slider1Default,
    }));
    setSlider2ByScenario((prev) => ({
      ...prev,
      [activeScenario.id]: activeScenario.slider2Default,
    }));
    setNormalizedView(true);
  };

  return (
    <div data-testid="landing-interactive-demo" className="font-editorial-sans">
      <AnimatedStepper
        variant="editorial"
        currentStep={safeIndex + 1}
        onStepChange={(step) => onSelectIndex(step - 1)}
        onFinalStepCompleted={onRunFullAudit}
        backButtonText="Previous step"
        nextButtonText="Next forensic step"
        completeButtonText="Open live audit"
        stepCircleContainerClassName="rounded-xl border border-[#E2E8F0] shadow-[0_24px_60px_-24px_rgba(15,23,42,0.08)]"
        stepContainerClassName="flex-wrap gap-2 justify-between"
        contentClassName="px-5 sm:px-6"
        footerClassName="px-5 sm:px-6"
        renderStepIndicator={({ step, currentStep, onStepClick }) => {
          const item = DEMO_SCENARIOS[step - 1];
          const isCurrent = currentStep === step;
          const isDone = currentStep > step;
          return (
            <motion.button
              type="button"
              role="tab"
              aria-selected={isCurrent}
              data-testid={`demo-scenario-tab-${item.id}`}
              onClick={() => onStepClick(step)}
              whileTap={{ scale: 0.97 }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-[#000000] text-white'
                  : isDone
                    ? 'bg-[#0f172a]/10 text-[#0f172a] hover:bg-[#0f172a]/15'
                    : 'bg-white text-[hsl(215,25%,32%)] border border-[#E2E8F0] hover:text-[#0f172a] hover:border-[#CBD5E1]'
              }`}
            >
              {isDone ? (
                <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <span className="font-mono text-[11px] opacity-75">{item.stepNum}.</span>
              )}
              <span>{item.shortLabel}</span>
            </motion.button>
          );
        }}
      >
        {DEMO_SCENARIOS.map((scenario) => {
          const val1 = slider1ByScenario[scenario.id] ?? scenario.slider1Default;
          const val2 = slider2ByScenario[scenario.id] ?? scenario.slider2Default;
          const computation = computeScenarioMath(scenario, val1, val2);

          return (
            <Step key={scenario.id} label={scenario.shortLabel}>
              <div className="space-y-4">
                {/* Custom SVG Architectural Flow Schematic + Reset Control */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[hsl(215,25%,32%)]">
                    Pipeline Stage {scenario.stepNum} of 03
                  </span>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[hsl(215,25%,32%)] hover:text-[#0f172a] transition-colors cursor-pointer"
                    title="Reset live scenario inputs"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset values
                  </button>
                </div>

                <PipelineSchematicSvg activeStage={safeIndex} />

                {/* Interactive Forensic Math Body */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#0f172a]">
                        {scenario.sku}
                      </span>
                      <span className="text-xs text-[#94A3B8]">·</span>
                      <span className="text-xs text-[hsl(215,25%,32%)]">{scenario.supplier}</span>
                    </div>
                    <h3 className="font-editorial text-[26px] leading-[1.15] tracking-[0em] font-normal text-[#0f172a] mt-1">
                      {scenario.itemTitle}
                    </h3>
                  </div>

                  {/* Toggle Raw ERP View vs RateBook Normalized View */}
                  <div
                    role="group"
                    aria-label="Comparison calculation mode"
                    className="inline-flex p-0.5 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] self-start"
                  >
                    <button
                      type="button"
                      data-testid="demo-mode-raw"
                      onClick={() => setNormalizedView(false)}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        !normalizedView
                          ? 'bg-white text-[#0f172a] shadow-xs'
                          : 'text-[hsl(215,25%,32%)] hover:text-[#0f172a]'
                      }`}
                    >
                      {scenario.rawLabel}
                    </button>
                    <button
                      type="button"
                      data-testid="demo-mode-normalized"
                      onClick={() => setNormalizedView(true)}
                      className={`px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        normalizedView
                          ? 'bg-[#000000] text-white'
                          : 'text-[hsl(215,25%,32%)] hover:text-[#0f172a]'
                      }`}
                    >
                      {scenario.normalizedLabel}
                    </button>
                  </div>
                </div>

                {/* Interactive Parameter Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <label className="block space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0f172a]">{scenario.slider1Label}</span>
                      <span className="font-mono tabular-nums font-semibold text-[#0f172a]">
                        {scenario.slider1Step < 1 ? `$${val1.toFixed(2)}` : val1} {scenario.slider1Unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label={scenario.slider1Label}
                      data-testid="demo-slider-primary"
                      min={scenario.slider1Min}
                      max={scenario.slider1Max}
                      step={scenario.slider1Step}
                      value={val1}
                      onChange={(e) =>
                        setSlider1ByScenario((prev) => ({
                          ...prev,
                          [scenario.id]: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#0f172a] cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#0f172a]">{scenario.slider2Label}</span>
                      <span className="font-mono tabular-nums font-semibold text-[#0f172a]">
                        {val2} {scenario.slider2Unit}
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label={scenario.slider2Label}
                      data-testid="demo-slider-secondary"
                      min={scenario.slider2Min}
                      max={scenario.slider2Max}
                      step={scenario.slider2Step}
                      value={val2}
                      onChange={(e) =>
                        setSlider2ByScenario((prev) => ({
                          ...prev,
                          [scenario.id]: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[#0f172a] cursor-pointer"
                    />
                  </label>
                </div>

                {/* Hairline Readout Strip */}
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] grid grid-cols-1 sm:grid-cols-3">
                  <div className="p-3.5">
                    <div className="text-[11px] font-medium text-[hsl(215,25%,32%)]">
                      {normalizedView ? 'Approved Baseline' : 'Raw Spreadsheet Line'}
                    </div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-[#0f172a] mt-1">
                      {normalizedView ? scenario.baselineSpec : computation.rawSummary}
                    </div>
                  </div>

                  <div className="p-3.5">
                    <div className="text-[11px] font-medium text-[hsl(215,25%,32%)]">
                      {normalizedView ? 'True Unit Variance' : 'Standard ERP Status'}
                    </div>
                    <div
                      data-testid="demo-variance-readout"
                      className={`font-mono tabular-nums text-xs font-bold mt-1 ${
                        !normalizedView
                          ? 'text-[#64748B]'
                          : computation.isAlert
                            ? 'text-[#BE123C]'
                            : computation.isSavings
                              ? 'text-[#15803D]'
                              : 'text-[#0f172a]'
                      }`}
                    >
                      {normalizedView
                        ? `${computation.normalizedSummary} (${computation.pctDisplay})`
                        : computation.rawFlag}
                    </div>
                  </div>

                  <div className="p-3.5">
                    <div className="text-[11px] font-medium text-[hsl(215,25%,32%)]">
                      Annualized Recovery
                    </div>
                    <div
                      data-testid="demo-annual-impact"
                      className={`font-mono tabular-nums text-base font-bold mt-0.5 ${
                        !normalizedView
                          ? 'text-[#64748B]'
                          : computation.annualImpact > 0
                            ? 'text-[#BE123C]'
                            : 'text-[#15803D]'
                      }`}
                    >
                      {!normalizedView
                        ? '$0 flagged'
                        : computation.annualImpact >= 0
                          ? `$${Math.round(computation.annualImpact).toLocaleString('en-US')}/yr`
                          : `-$${Math.round(Math.abs(computation.annualImpact)).toLocaleString('en-US')}/yr`}
                    </div>
                  </div>
                </div>

                {/* Action Memo Footer */}
                <div className="pt-2 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-[hsl(215,25%,32%)]">
                    <span className="font-semibold text-[#0f172a]">{scenario.outputTarget}:</span>{' '}
                    {normalizedView
                      ? computation.memoSnippet
                      : 'Switch to Pack-Normalized audit to expose unit-cost shrinkflation and surcharge drift.'}
                  </div>
                  <button
                    type="button"
                    onClick={onRunFullAudit}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f172a] hover:opacity-70 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open Full Audit in Workbench
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </Step>
          );
        })}
      </AnimatedStepper>
    </div>
  );
}
