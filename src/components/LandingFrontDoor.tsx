import { useRef, useState } from 'react';
import { ArrowRight, Check, Upload } from 'lucide-react';
import { motion } from 'motion/react';
import heroBackdropImg from '../assets/images/ratebook_editorial_hero_1797224512450.jpg';
import {
  RATEBOOK_PLANS,
  getAnnualSavingsUsd,
  getEffectiveMonthlyPrice,
  type BillingCadence,
} from '../lib/billingPlans';
import { SAMPLE_DATASETS, type SampleDataset } from '../lib/sampleData';
import {
  DUAL_SIGNOFF_INSERT_ROW,
  LANDING_TRUST_WORKFLOWS,
} from '../lib/processTimeline';
import type { ParsedFile } from '../lib/types';
import { CatalogComparisonFlowGraphic, CatalogDropSchematic } from './CraftIcons';
import { LandingInteractiveDemo } from './LandingInteractiveDemo';
import { ProcessTimeline } from './ProcessTimeline';
import type { TrustLegalTab } from './TrustLegalModal';

const HERO_VIDEO_SRC =
  'https://designerstephen.github.io/public-assets/videos/serene-art-hero.mp4';

interface LandingFrontDoorProps {
  oldFile: ParsedFile | null;
  newFile: ParsedFile | null;
  parsingSide: 'old' | 'new' | null;
  errorMessage: string | null;
  authBusy: boolean;
  onSelectFile: (side: 'old' | 'new', file: File) => void;
  onRunSampleCompare: (dataset: SampleDataset) => void;
  onEnterWorkbench: (targetView?: 'overview' | 'billing') => void;
  onRunQboAudit: () => void;
  onSignIn: () => void;
  onOpenLegalModal: (tab: TrustLegalTab) => void;
}

const AUDIT_CHAPTERS: Array<{
  num: string;
  title: string;
  desc: string;
}> = [
  {
    num: '01.',
    title: 'Pack-Size Shrinkflation & Weight Math',
    desc: 'Divides line prices by case counts, net weight (oz, g, kg, ml), and live ECB FX rates. Catches vendors holding case prices flat while shrinking pack quantities from 12 to 10.',
  },
  {
    num: '02.',
    title: '90-Day QuickBooks Online Bill Guard',
    desc: 'Syncs QuickBooks bills or forwarded PDF invoices against your approved supplier rate card. Flags unit-rate drift and SKU code variations automatically.',
  },
  {
    num: '03.',
    title: 'Contract Clauses & VendorCredit Sync',
    desc: 'Isolates unauthorized fuel, pallet, or handling surcharges, routes threshold approvals cleanly, and prepares verified QuickBooks VendorCredits and pushback emails.',
  },
];

export function LandingFrontDoor({
  oldFile,
  newFile,
  parsingSide,
  errorMessage,
  authBusy,
  onSelectFile,
  onRunSampleCompare,
  onEnterWorkbench,
  onRunQboAudit,
  onSignIn,
  onOpenLegalModal,
}: LandingFrontDoorProps) {
  const oldInputRef = useRef<HTMLInputElement | null>(null);
  const newInputRef = useRef<HTMLInputElement | null>(null);

  const [draggingSide, setDraggingSide] = useState<'old' | 'new' | null>(null);
  const [activeScenarioIdx, setActiveScenarioIdx] = useState<number>(0);
  const [activeTrustPresetId, setActiveTrustPresetId] = useState<string>(
    LANDING_TRUST_WORKFLOWS[0].id
  );
  const [insertGateRow, setInsertGateRow] = useState<boolean>(false);
  const [plainListPreview, setPlainListPreview] = useState<boolean>(false);
  const [billingCadence, setBillingCadence] = useState<BillingCadence>('monthly');
  const [videoReady, setVideoReady] = useState(false);
  const [videoError, setVideoError] = useState(false);

  const activeTrustPreset =
    LANDING_TRUST_WORKFLOWS.find((w) => w.id === activeTrustPresetId) ??
    LANDING_TRUST_WORKFLOWS[0];
  const trustTimelineItems = insertGateRow
    ? [
        ...activeTrustPreset.items.slice(0, 2),
        DUAL_SIGNOFF_INSERT_ROW,
        ...activeTrustPreset.items.slice(2),
      ]
    : activeTrustPreset.items;

  return (
    <div id="top" className="min-h-screen bg-[#FFFFFF] text-[#0f172a] font-editorial-sans flex flex-col">
      {/* Full-Bleed Editorial Cinematic Hero + Integrated 3-Column Navigation */}
      <section
        aria-label="RateBook Editorial Hero"
        className="relative min-h-screen flex flex-col overflow-hidden bg-[#002c42]"
      >
        {/* Bespoke Nano Banana Architectural Still-Life Backdrop (instant paint & offline fallback) */}
        <img
          src={heroBackdropImg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
        />

        {/* Full-Bleed Serene Editorial Video Background */}
        {!videoError && (
          <video
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            poster={heroBackdropImg}
            aria-hidden="true"
            onCanPlay={() => setVideoReady(true)}
            onError={() => setVideoError(true)}
            className={`absolute inset-0 w-full h-full object-cover object-center pointer-events-none transition-opacity duration-700 ${
              videoReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <source src={HERO_VIDEO_SRC} type="video/mp4" />
          </video>
        )}

        {/* Radial Gallery Veil: preserves luminous outer video motion while guaranteeing >10:1 navy text legibility at center */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 68% 58% at 50% 48%, rgba(255,255,255,0.74) 0%, rgba(255,255,255,0.36) 62%, rgba(255,255,255,0.18) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none bg-gradient-to-b from-white/45 via-transparent to-white/40"
        />

        {/* 3-Column Distributed Navigation Bar */}
        <header className="relative z-20 w-full">
          <div className="max-w-[1280px] mx-auto px-6 sm:px-8 py-6 grid grid-cols-2 lg:grid-cols-[1fr_auto_1fr] items-center gap-6">
            {/* Left Col: Instrument Serif 30px Brand Wordmark with Superscript Registered Symbol */}
            <div className="justify-self-start">
              <a
                href="#top"
                className="font-editorial text-[30px] leading-none font-normal tracking-[-0.02em] text-[#0f172a] whitespace-nowrap inline-flex items-baseline hover:opacity-80 transition-opacity"
              >
                RateBook
                <sup className="font-editorial-sans text-[12px] font-medium ml-0.5 align-super">
                  ®
                </sup>
              </a>
            </div>

            {/* Center Col: Hidden on mobile/compact tablets, 4 single-line links spaced 40px apart */}
            <nav
              aria-label="Landing navigation"
              className="hidden lg:flex items-center justify-center gap-[40px] justify-self-center font-editorial-sans text-[14px] font-medium text-[#0f172a]"
            >
              <a
                href="#demo"
                className="hover:opacity-65 transition-opacity whitespace-nowrap shrink-0"
              >
                Live Engine
              </a>
              <a
                href="#audit-trail"
                className="hover:opacity-65 transition-opacity whitespace-nowrap shrink-0"
              >
                Audit Trail
              </a>
              <a
                href="#checker"
                className="hover:opacity-65 transition-opacity whitespace-nowrap shrink-0"
              >
                Price Checker
              </a>
              <a
                href="#pricing"
                className="hover:opacity-65 transition-opacity whitespace-nowrap shrink-0"
              >
                Pricing
              </a>
              <button
                type="button"
                onClick={() => onOpenLegalModal('security')}
                className="hover:opacity-65 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                Security
              </button>
            </nav>

            {/* Right Col: Pill-Shaped CTA Button */}
            <div className="justify-self-end">
              <button
                type="button"
                data-testid="landing-open-workbench-btn"
                onClick={() => onEnterWorkbench('overview')}
                className="rb-pill-action px-[24px] py-[10px] font-editorial-sans text-[14px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open workbench
              </button>
            </div>
          </div>
        </header>

        {/* Vertically & Horizontally Centered Staggered Hero Content */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center max-w-[1280px] w-full mx-auto px-6 sm:px-8 pt-6 pb-20">
          <h1 className="rb-fade-rise rb-delay-0 font-editorial font-normal text-[48px] md:text-[80px] leading-[0.95] tracking-[-2.46px] text-[#0f172a] max-w-[920px] text-balance">
            Catch hidden <em className="not-italic text-[#1e3a5f]">supplier hikes</em> before cash
            leaves AP
          </h1>

          <p className="rb-fade-rise rb-delay-200 mt-7 font-editorial-sans text-[18px] font-normal leading-[1.625] text-[hsl(215,25%,32%)] max-w-[670px] mx-auto">
            Drop baseline and updated supplier price lists in Excel, CSV, or PDF—zero login.
            RateBook normalizes pack-size shrinkflation, audits 90 days of QuickBooks bills, and
            drafts verified VendorCredits.
          </p>

          <div className="rb-fade-rise rb-delay-400 mt-[48px] flex flex-col items-center gap-6">
            <button
              type="button"
              data-testid="landing-live-audit-btn"
              onClick={() => onRunSampleCompare(SAMPLE_DATASETS[0])}
              className="rb-pill-action px-9 py-[18px] sm:px-[56px] sm:py-[20px] font-editorial-sans text-[16px] font-medium whitespace-nowrap cursor-pointer inline-flex items-center gap-2.5"
            >
              <span>See 30-second live audit</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2.5 font-editorial-sans text-[14px] font-medium text-[#0f172a]">
              <button
                type="button"
                onClick={onRunQboAudit}
                className="underline underline-offset-4 decoration-[#0f172a]/35 hover:decoration-[#0f172a] transition-colors whitespace-nowrap cursor-pointer"
              >
                Try 90-day Bill Guard
              </button>
              <span className="hidden sm:inline text-[hsl(215,25%,32%)]" aria-hidden="true">
                ·
              </span>
              <a
                href="#checker"
                className="underline underline-offset-4 decoration-[#0f172a]/35 hover:decoration-[#0f172a] transition-colors whitespace-nowrap"
              >
                Upload spreadsheets
              </a>
              <span className="hidden sm:inline text-[hsl(215,25%,32%)]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignIn}
                className="underline underline-offset-4 decoration-[#0f172a]/35 hover:decoration-[#0f172a] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {authBusy ? 'Signing in...' : 'Sign in'}
              </button>
            </div>
          </div>
        </div>

        {/* Quiet Editorial Provenance Strip Anchored at Hero Base */}
        <div className="relative z-10 border-t border-[#0f172a]/10 bg-white/40 backdrop-blur-[2px]">
          <div className="max-w-[1280px] mx-auto px-6 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4 font-editorial-sans text-[13px] text-[#0f172a]/85">
            <span>Browser-local spreadsheet parsing · Zero AI training on your pricing</span>
            <a
              href="#demo"
              className="font-medium text-[#0f172a] hover:opacity-70 transition-opacity whitespace-nowrap"
            >
              Inspect forensic unit math ↓
            </a>
          </div>
        </div>
      </section>

      <main className="flex-1">
        {/* Band 2: Interactive Forensic Engine */}
        <section
          id="demo"
          className="scroll-mt-8 bg-white border-b border-[#E2E8F0] py-20 sm:py-24"
        >
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-[1280px] mx-auto px-6 sm:px-8"
          >
            <div className="max-w-2xl mb-12">
              <div className="font-editorial-sans text-[13px] font-medium text-[hsl(215,25%,32%)]">
                Interactive Forensic Engine
              </div>
              <h2 className="font-editorial font-normal text-[38px] sm:text-[52px] leading-[1.04] tracking-[-0.015em] text-[#0f172a] mt-2">
                Adjust pack size, unit rate, or surcharges to inspect live AP recovery
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              {/* Left 5 Cols: Hairline Editorial Chapters */}
              <div className="lg:col-span-5 border-t border-b border-[#E2E8F0] divide-y divide-[#E2E8F0]">
                {AUDIT_CHAPTERS.map((chapter, idx) => {
                  const active = activeScenarioIdx === idx;
                  return (
                    <button
                      key={chapter.num}
                      type="button"
                      onClick={() => setActiveScenarioIdx(idx)}
                      className={`w-full text-left py-6 px-5 transition-colors cursor-pointer border-l-2 ${
                        active
                          ? 'bg-[#F8FAFC] border-l-[#0f172a]'
                          : 'border-l-transparent hover:bg-[#F8FAFC]/70'
                      }`}
                    >
                      <div className="flex items-baseline gap-3">
                        <span
                          className={`font-mono tabular-nums text-xs font-semibold ${
                            active ? 'text-[#0f172a]' : 'text-[hsl(215,25%,32%)]'
                          }`}
                        >
                          {chapter.num}
                        </span>
                        <h3 className="font-editorial text-[26px] leading-[1.15] tracking-[0em] font-normal text-[#0f172a]">
                          {chapter.title}
                        </h3>
                      </div>
                      <p className="font-editorial-sans text-[15px] text-[hsl(215,25%,32%)] leading-relaxed pl-8 mt-2">
                        {chapter.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Right 7 Cols: Interactive Product Demo */}
              <div className="lg:col-span-7">
                <LandingInteractiveDemo
                  activeIndex={activeScenarioIdx}
                  onSelectIndex={setActiveScenarioIdx}
                  onRunFullAudit={() => onRunSampleCompare(SAMPLE_DATASETS[0])}
                />
              </div>
            </div>
          </motion.div>
        </section>

        {/* Band 2.5: Deterministic Non-AI Audit Provenance Timeline */}
        <section
          id="audit-trail"
          className="scroll-mt-8 bg-[#FAFAFA] border-b border-[#E4E4E7] py-20 sm:py-24 font-editorial-sans"
        >
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-[1280px] mx-auto px-6 sm:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start"
          >
            <div className="lg:col-span-5 space-y-6">
              <div>
                <div className="text-[13px] font-semibold text-[#4F46E5]">
                  Deterministic Audit Provenance
                </div>
                <h2 className="mt-2 font-editorial-sans text-3xl sm:text-[38px] leading-[1.1] tracking-[-0.025em] font-bold text-[#09090B]">
                  Every dollar verified by spreadsheet math, never AI guesswork
                </h2>
                <p className="mt-3 text-[15px] leading-relaxed text-[#71717A]">
                  RateBook treats pricing as accounting, not text generation. Unit rates, pack
                  divisors, ECB currency conversions, and supplier approvals flow through a clear
                  step-by-step chain your CFO can inspect down to the cell.
                </p>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold text-[#09090B]">
                  Inspect a live verification workflow
                </div>
                <div
                  role="tablist"
                  aria-label="Deterministic audit workflow presets"
                  className="flex flex-wrap gap-2"
                >
                  {LANDING_TRUST_WORKFLOWS.map((preset) => {
                    const active = preset.id === activeTrustPreset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-testid={`landing-trust-tab-${preset.id}`}
                        onClick={() => setActiveTrustPresetId(preset.id)}
                        className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-[#4F46E5] bg-[#EEF2FF] text-[#4F46E5]'
                            : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] hover:border-[#D4D4D8]'
                        }`}
                      >
                        {preset.tabLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(9,9,11,0.04)] space-y-3">
                <div className="text-xs font-semibold text-[#09090B]">
                  Self-contained step rails &amp; accessible fallback
                </div>
                <p className="text-xs text-[#71717A] leading-relaxed">
                  Each step draws its own connector, so approval rules insert inline without
                  recomputing state—and under <span className="font-mono">prefers-reduced-motion</span>{' '}
                  the rail automatically becomes a plain scannable list.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="landing-insert-timeline-step"
                    onClick={() => setInsertGateRow((v) => !v)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      insertGateRow
                        ? 'border-[#4F46E5] bg-[#4F46E5] text-[#FFFFFF]'
                        : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] hover:border-[#09090B]'
                    }`}
                  >
                    {insertGateRow ? 'Remove Dual-Sign-Off Gate' : '+ Insert Dual-Sign-Off Gate'}
                  </button>
                  <button
                    type="button"
                    data-testid="landing-timeline-reduced-toggle"
                    onClick={() => setPlainListPreview((v) => !v)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      plainListPreview
                        ? 'border-[#09090B] bg-[#09090B] text-[#FFFFFF]'
                        : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#71717A] hover:text-[#09090B]'
                    }`}
                  >
                    {plainListPreview ? 'Show Connected Rail' : 'Preview Plain List'}
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <ProcessTimeline
                testId="landing-process-timeline"
                title={activeTrustPreset.heading}
                subtitle={activeTrustPreset.subtitle}
                items={trustTimelineItems}
                footerText={activeTrustPreset.footerTag}
                forceReducedLayout={plainListPreview}
              />
            </div>
          </motion.div>
        </section>

        {/* Band 3: Zero-Login Dropzone Audit Bench */}
        <section
          id="checker"
          className="scroll-mt-8 bg-[#F8FAFC] border-b border-[#E2E8F0] py-20 sm:py-24"
        >
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-[1080px] mx-auto px-6 sm:px-8 space-y-9"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-xl">
                <div className="font-editorial-sans text-[13px] font-medium text-[hsl(215,25%,32%)]">
                  Zero-Login Price Checker
                </div>
                <h2 className="font-editorial font-normal text-[36px] sm:text-[48px] leading-[1.04] tracking-[-0.015em] text-[#0f172a] mt-2">
                  Drop your baseline and updated supplier sheets right here
                </h2>
              </div>
              <div className="flex items-center gap-3 text-[13px] text-[hsl(215,25%,32%)]">
                <CatalogComparisonFlowGraphic className="w-12 h-4 shrink-0" />
                <span>Excel, CSV, TSV &amp; PDF catalogs parsed locally</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] overflow-hidden bg-white">
              {errorMessage && (
                <div
                  role="alert"
                  className="mx-6 mt-5 px-4 py-3 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#9F1239]"
                >
                  {errorMessage}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#E2E8F0]">
                {(['old', 'new'] as const).map((side) => {
                  const file = side === 'old' ? oldFile : newFile;
                  const inputRef = side === 'old' ? oldInputRef : newInputRef;
                  const isParsing = parsingSide === side;
                  const isDragging = draggingSide === side;

                  return (
                    <div
                      key={side}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDraggingSide(side);
                      }}
                      onDragLeave={() => setDraggingSide(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDraggingSide(null);
                        const dropped = e.dataTransfer.files?.[0];
                        if (dropped) onSelectFile(side, dropped);
                      }}
                      className={`p-7 sm:p-8 transition-colors flex flex-col justify-between min-h-[208px] ${
                        isDragging
                          ? 'bg-[#F1F5F9]'
                          : file
                            ? 'bg-[#F8FAFC]'
                            : 'bg-white hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <input
                        ref={inputRef}
                        type="file"
                        accept=".csv,.xlsx,.xls,.tsv,.pdf"
                        aria-label={
                          side === 'old'
                            ? 'Upload Baseline Price List'
                            : 'Upload Updated Price List'
                        }
                        className="sr-only"
                        onChange={(e) => {
                          const picked = e.target.files?.[0];
                          if (picked) onSelectFile(side, picked);
                          e.target.value = '';
                        }}
                      />

                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="font-mono text-[11px] font-medium text-[hsl(215,25%,32%)]">
                            {side === 'old' ? '01 · BASELINE' : '02 · UPDATED'}
                          </div>
                          <h3 className="font-editorial text-[26px] leading-tight tracking-[0em] font-normal text-[#0f172a] mt-1">
                            {side === 'old' ? 'Approved Price List (Old)' : 'New Quote or Catalog'}
                          </h3>
                          {file ? (
                            <div className="mt-2.5 text-xs text-[#0D6E66] font-semibold break-all">
                              Loaded: {file.fileName}
                            </div>
                          ) : (
                            <p className="mt-2 text-sm text-[hsl(215,25%,32%)]">
                              {isParsing
                                ? 'Normalizing columns & headers...'
                                : 'Drag & drop .xlsx, .csv, .tsv, or .pdf'}
                            </p>
                          )}
                        </div>
                        <CatalogDropSchematic side={side} className="w-11 h-9 shrink-0" />
                      </div>

                      <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        className="mt-6 w-full inline-flex items-center justify-center gap-2 px-6 py-2.5 text-[14px] font-medium rounded-full border border-[#0f172a]/20 bg-white text-[#0f172a] hover:border-[#0f172a] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#0f172a]" aria-hidden="true" />
                        {file
                          ? 'Replace File'
                          : side === 'old'
                            ? 'Choose Baseline Sheet'
                            : 'Choose Updated Sheet'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="px-6 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px]">
                <span className="text-[hsl(215,25%,32%)]">
                  Load a verified procurement specimen instantly:
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onRunSampleCompare(SAMPLE_DATASETS[0])}
                    className="font-medium text-[#0f172a] underline underline-offset-4 hover:opacity-70 whitespace-nowrap cursor-pointer"
                  >
                    US Foodservice (USD)
                  </button>
                  <span className="text-[#CBD5E1]" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => onRunSampleCompare(SAMPLE_DATASETS[1])}
                    className="font-medium text-[#0f172a] underline underline-offset-4 hover:opacity-70 whitespace-nowrap cursor-pointer"
                  >
                    EU Components (EUR)
                  </button>
                  {SAMPLE_DATASETS[2] && (
                    <>
                      <span className="text-[#CBD5E1]" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => onRunSampleCompare(SAMPLE_DATASETS[2])}
                        className="font-medium text-[#0f172a] underline underline-offset-4 hover:opacity-70 whitespace-nowrap cursor-pointer"
                      >
                        Sysco Contract (USD)
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Band 4: Editorial Hairline Pricing Matrix */}
        <section
          id="pricing"
          className="scroll-mt-8 bg-white border-b border-[#E2E8F0] py-20 sm:py-24"
        >
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-[1280px] mx-auto px-6 sm:px-8 space-y-10"
          >
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl">
                <div className="font-editorial-sans text-[13px] font-medium text-[hsl(215,25%,32%)]">
                  Transparent Pricing
                </div>
                <h2 className="font-editorial font-normal text-[38px] sm:text-[52px] leading-[1.04] tracking-[-0.015em] text-[#0f172a] mt-2">
                  Free checker forever. Upgrade when you automate AP recovery.
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-4 self-start lg:self-end">
                <div
                  role="group"
                  aria-label="Billing cadence"
                  className="inline-flex p-1 rounded-full bg-[#F1F5F9] border border-[#E2E8F0]"
                >
                  <button
                    type="button"
                    data-testid="landing-billing-cadence-monthly"
                    onClick={() => setBillingCadence('monthly')}
                    className={`px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      billingCadence === 'monthly'
                        ? 'bg-white text-[#0f172a] shadow-xs'
                        : 'text-[hsl(215,25%,32%)] hover:text-[#0f172a]'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    data-testid="landing-billing-cadence-annual"
                    onClick={() => setBillingCadence('annual')}
                    className={`px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      billingCadence === 'annual'
                        ? 'bg-[#000000] text-white'
                        : 'text-[hsl(215,25%,32%)] hover:text-[#0f172a]'
                    }`}
                  >
                    Annual (Save 20%)
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onEnterWorkbench('billing')}
                  className="px-5 py-2 rounded-full border border-[#0f172a]/20 bg-white text-xs font-medium text-[#0f172a] hover:border-[#0f172a] whitespace-nowrap transition-colors cursor-pointer"
                >
                  Calculate Your AP ROI →
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] overflow-hidden grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#E2E8F0] bg-white">
              {RATEBOOK_PLANS.map((plan) => {
                const monthlyPrice = getEffectiveMonthlyPrice(plan.id, billingCadence);
                const annualSavings = getAnnualSavingsUsd(plan.id);
                return (
                  <div
                    key={plan.id}
                    className={`p-6 flex flex-col justify-between bg-white ${
                      plan.recommended ? 'border-t-2 border-t-[#0f172a]' : ''
                    }`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-editorial text-[26px] leading-none font-normal text-[#0f172a]">
                          {plan.name}
                        </span>
                        {plan.recommended && (
                          <span className="font-mono text-[11px] font-medium text-[#0f172a]">
                            Recommended
                          </span>
                        )}
                      </div>

                      <div>
                        <div className="font-mono tabular-nums text-3xl font-semibold text-[#0f172a]">
                          ${monthlyPrice}
                          <span className="text-xs font-editorial-sans font-normal text-[hsl(215,25%,32%)]">
                            /mo
                          </span>
                        </div>
                        <div className="text-[12px] text-[hsl(215,25%,32%)] h-4 mt-1">
                          {billingCadence === 'annual' && annualSavings > 0
                            ? `Billed annually · Save $${annualSavings.toLocaleString('en-US')}/yr`
                            : monthlyPrice === 0
                              ? 'No credit card required'
                              : 'Cancel anytime'}
                        </div>
                      </div>

                      <p className="text-xs text-[hsl(215,25%,32%)] leading-relaxed">
                        {plan.audience}
                      </p>

                      <ul className="space-y-2 pt-3 border-t border-[#E2E8F0] text-xs text-[#0f172a]/85">
                        {plan.highlights.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-[#0f172a] shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => onEnterWorkbench('billing')}
                      className={`mt-6 w-full py-2.5 px-5 text-[13px] font-medium whitespace-nowrap cursor-pointer ${
                        plan.recommended
                          ? 'rb-pill-action'
                          : 'rounded-full border border-[#0f172a]/20 bg-white text-[#0f172a] hover:border-[#0f172a] transition-colors'
                      }`}
                    >
                      {monthlyPrice === 0 ? 'Use Free Checker' : `Explore ${plan.name}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </section>

        {/* Band 5: Minimalist Deep Navy Closing Call */}
        <section className="bg-[#0f172a] text-white py-16 sm:py-20">
          <div className="max-w-[1280px] mx-auto px-6 sm:px-8 flex flex-col md:flex-row md:items-center justify-between gap-8">
            <div className="max-w-xl">
              <h2 className="font-editorial font-normal text-[36px] sm:text-[48px] leading-[1.0] tracking-[-0.02em] text-white">
                Audit your next supplier price sheet in thirty seconds.
              </h2>
              <p className="font-editorial-sans text-[15px] text-white/75 mt-3">
                Run browser-local catalog diffs with zero signup, or launch QuickBooks Online
                90-Day Bill Guard.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={() => onRunSampleCompare(SAMPLE_DATASETS[0])}
                className="rounded-full bg-white text-[#0f172a] hover:bg-white/90 px-7 py-3.5 text-[14px] font-medium whitespace-nowrap transition-transform hover:scale-[1.03] cursor-pointer"
              >
                See live audit
              </button>
              <button
                type="button"
                onClick={() => onEnterWorkbench('overview')}
                className="rounded-full border border-white/25 text-white hover:border-white/60 px-7 py-3.5 text-[14px] font-medium whitespace-nowrap transition-colors cursor-pointer"
              >
                Open workbench
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Editorial Legal & Trust Footer */}
      <footer className="border-t border-white/10 bg-[#0f172a] text-white/70 py-7">
        <div className="max-w-[1280px] mx-auto px-6 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="font-editorial text-[20px] text-white leading-none">
            RateBook
            <sup className="font-editorial-sans text-[10px] ml-0.5 align-super">®</sup>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-6">
            <button
              type="button"
              onClick={() => onOpenLegalModal('privacy')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalModal('terms')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalModal('security')}
              className="hover:text-white font-medium transition-colors cursor-pointer"
            >
              Security &amp; Confidentiality
            </button>
            <a href="mailto:support@ratebook.app" className="hover:text-white transition-colors">
              support@ratebook.app
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
