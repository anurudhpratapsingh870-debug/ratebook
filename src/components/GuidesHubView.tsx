import { useState } from 'react';
import { ArrowRight, BookOpen, Check, Copy, Globe2, Layers, Sparkles } from 'lucide-react';
import { SEO_GUIDE_PAGES, type SeoGuidePage } from '../lib/seoGuides';

interface GuidesHubViewProps {
  selectedSlug: string | null;
  onSelectSlug: (slug: string) => void;
  onLaunchGuideTarget: (guide: SeoGuidePage) => void;
  onOpenPlans: () => void;
}

export function GuidesHubView({
  selectedSlug,
  onSelectSlug,
  onLaunchGuideTarget,
}: GuidesHubViewProps) {
  const activeGuide =
    SEO_GUIDE_PAGES.find((g) => g.slug === selectedSlug) ?? SEO_GUIDE_PAGES[0];
  const [openFaqIdx, setOpenFaqIdx] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyPlaybookLink = async () => {
    try {
      const shareUrl = `${window.location.origin}${window.location.pathname}?view=guides&guide=${activeGuide.slug}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <section className="py-7 space-y-6 rb-fade-in">
      {/* Header */}
      <div className="pb-5 border-b border-[#E2E6EE]">
        <div className="text-xs font-semibold text-[#0D6E66]">
          Buyer Guides, Templates &amp; Product Comparisons
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#111318] mt-1">
          Procurement Playbooks
        </h1>
        <p className="text-sm text-[#475569] mt-1.5 max-w-2xl">
          Shareable US &amp; EU buyer guides covering distributor price-list diffs, pack-size
          shrinkflation math, 3-way invoice audits, and multi-currency RFQ leveling.
        </p>
      </div>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Guide Directory List */}
        <aside className="lg:col-span-4 space-y-2.5">
          <div className="text-xs font-display font-semibold text-[#475569] px-1">
            Select Playbook ({SEO_GUIDE_PAGES.length})
          </div>
          {SEO_GUIDE_PAGES.map((guide) => {
            const isSelected = guide.slug === activeGuide.slug;
            return (
              <button
                key={guide.slug}
                type="button"
                data-testid={`guide-nav-${guide.slug}`}
                onClick={() => {
                  onSelectSlug(guide.slug);
                  setOpenFaqIdx(0);
                  setCopiedLink(false);
                }}
                className={`w-full p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-white border-[#0D6E66] ring-1 ring-[#0D6E66]/15 shadow-xs'
                    : 'bg-[#F1F4F8] border-[#E2E6EE] hover:bg-white hover:border-[#94A3B8]'
                }`}
              >
                <div className="text-[11px] font-medium text-[#0D6E66] truncate">
                  {guide.category}
                </div>
                <div className="font-display text-sm font-semibold text-[#111318] mt-1 leading-snug">
                  {guide.shortTitle}
                </div>
                <div className="text-[11px] text-[#475569] mt-1 truncate">
                  {guide.regionTag}
                </div>
              </button>
            );
          })}
        </aside>

        {/* Active Playbook Article & Interactive Launcher */}
        <article
          data-testid="guide-detail-article"
          className="lg:col-span-8 rb-surface rounded-xl overflow-hidden"
        >
          <div className="p-6 sm:p-7 bg-[#F1F4F8] border-b border-[#E2E6EE] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#0D6E66]">
                <Globe2 className="w-3.5 h-3.5 shrink-0" />
                <span>{activeGuide.regionTag}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleCopyPlaybookLink()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#111318] cursor-pointer whitespace-nowrap"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    <span className="text-[#15803D]">Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Shareable Link</span>
                  </>
                )}
              </button>
            </div>

            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#111318] leading-tight">
              {activeGuide.title}
            </h2>

            <p className="text-sm text-[#475569] leading-relaxed">{activeGuide.heroSummary}</p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="guide-launch-cta"
                onClick={() => onLaunchGuideTarget(activeGuide)}
                className="rb-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{activeGuide.launchTarget.label}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-6 sm:p-7 space-y-7">
            {/* Why Spreadsheets Fail */}
            <div className="space-y-2.5">
              <h3 className="font-display text-xs font-semibold text-[#111318] flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 text-[#BE123C] shrink-0" />
                <span>Why Standard Spreadsheets Miss This</span>
              </h3>
              <ul className="space-y-2">
                {activeGuide.painPoints.map((pt) => (
                  <li
                    key={pt}
                    className="px-3.5 py-2.5 bg-[#FFF1F2]/70 border border-[#FECDD3] rounded-lg text-xs text-[#111318]"
                  >
                    {pt}
                  </li>
                ))}
              </ul>
            </div>

            {/* 3-Step Workflow */}
            <div className="space-y-3">
              <h3 className="font-display text-xs font-semibold text-[#111318] flex items-center gap-2">
                <BookOpen className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                <span>Deterministic RateBook Workflow</span>
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 border border-[#E2E6EE] rounded-lg overflow-hidden divide-y md:divide-y-0 md:divide-x divide-[#E2E6EE]">
                {activeGuide.workflowSteps.map((step) => (
                  <div
                    key={step.title}
                    className="p-4 bg-[#F8F9FB] space-y-1.5"
                  >
                    <div className="font-display text-xs font-semibold text-[#111318]">
                      {step.title}
                    </div>
                    <p className="text-xs text-[#475569] leading-relaxed">{step.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Side-by-side comparison table */}
            <div className="border border-[#E2E6EE] rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8F9FB] border-b border-[#E2E6EE] text-xs font-semibold text-[#475569]">
                    <th className="py-2.5 px-4">Capability</th>
                    <th className="py-2.5 px-4">Excel / Legacy Tools</th>
                    <th className="py-2.5 px-4 text-[#15803D]">RateBook</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F4F8] text-xs">
                  {activeGuide.comparisonRows.map((row) => (
                    <tr key={row.criterion}>
                      <td className="py-3 px-4 font-medium text-[#111318]">{row.criterion}</td>
                      <td className="py-3 px-4 text-[#475569]">{row.manualOrLegacy}</td>
                      <td className="py-3 px-4 font-medium text-[#15803D]">
                        <span className="inline-flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          {row.ratebook}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Playbook FAQ */}
            <div className="space-y-2">
              <h3 className="font-display text-xs font-semibold text-[#111318]">
                Common Buyer Questions
              </h3>
              <div className="border border-[#E2E6EE] rounded-lg divide-y divide-[#E2E6EE]">
                {activeGuide.faqs.map((f, idx) => {
                  const open = openFaqIdx === idx;
                  return (
                    <div key={f.q}>
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(open ? -1 : idx)}
                        className="w-full px-4 py-3 text-left flex items-center justify-between gap-4 text-xs font-semibold text-[#111318] hover:bg-[#F8F9FB] cursor-pointer"
                      >
                        <span>{f.q}</span>
                        <span className="font-mono text-[#475569]">{open ? '−' : '+'}</span>
                      </button>
                      {open && (
                        <div className="px-4 pb-3 text-xs text-[#475569] leading-relaxed">
                          {f.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}
