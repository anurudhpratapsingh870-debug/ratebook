# RateBook — Complete Feature Inventory, Competitor Teardown & AI-Era Master Build Plan

This document is the permanent product, competitive intelligence, and phased engineering reference for **RateBook**. All reference UI screenshots captured from both RateBook and competitor websites are stored alongside this file in `docs/reference-screenshots/`.

---

## 1. Complete Feature Inventory (Built vs. Planned)

### A. Currently Built in RateBook v1 (Live Today)

| Category | Feature | How It Works |
| :--- | :--- | :--- |
| **Zero-Friction Ingestion** | Dual Drop-Zone Upload (Baseline vs. Updated) | Accepts `.csv`, `.xlsx`, `.xls`, and `.pdf` side-by-side with zero login required. |
| **Multi-Sheet Excel Support** | Automatic & Manual Sheet Selection | Parses workbooks client-side via SheetJS (`xlsx`) and lets buyers switch between worksheet tabs. |
| **Smart Header Detection** | Heuristic Header Row Scoring | Automatically skips supplier logos, metadata headers, and blank top rows to find the true table header row. |
| **Hybrid PDF Extraction** | Local `pdfjs-dist` + Gemini AI Fallback | Extracts text-based PDF tables in the browser first; falls back to `/api/extract-pdf` (`gemini-4-hydrogen` with strict JSON schema) for messy/multi-column/scanned supplier PDFs. |
| **International Number Parsing** | US & EU Currency/Decimal Normalization | Parses `$1,240.50`, `€1.240,50`, `£89.00`, and European comma-decimals without corrupting totals. |
| **Deterministic Diff Engine** | Normalized SKU Matching | Strips hyphens, spaces, and leading zeros (`NSF-0014` = `nsf0014`) to match items reliably across vendor formats. |
| **Hidden Shrinkflation Guard** | Effective Unit Cost (`Price ÷ Pack Size`) | Parses pack sizes from dedicated columns or inline titles (`12 x 500g`, `Case of 24`, `Pack of 6`) and flags flat-price pack reductions as real cost hikes. |
| **Exception & Edge-Case Handling** | Duplicate SKU Isolation | Quarantines repeated SKUs in an Exceptions queue instead of silently overwriting rows. |
| **Exception & Edge-Case Handling** | Fuzzy SKU Rename Suggestions | Surfaces 1-click "Approve Match" suggestions when suppliers rename a SKU code while keeping similar product names. |
| **Exception & Edge-Case Handling** | Extreme Typo / Anomaly Guard (`≥50%`) | Flags suspicious jumps (e.g., `+900%` decimal-point errors) and excludes them from distorting the portfolio average delta. |
| **Interactive Ledger & Filters** | Search, Filter Tabs & Sortable Columns | Filter by All SKUs, Hikes, Drops, Shrinkflation, New, Removed, Unchanged, or Exceptions; sort by price delta, % change, or SKU. |
| **Column Mapping Studio** | Slide-Over Column & Header Override | Lets users remap SKU, Product Name, Price, and Pack Size columns or shift header row index with live preview. |
| **Row Margin Inspector** | Annualized Financial Impact Drawer | Click any row to enter monthly unit volume and instantly calculate monthly & annual margin bleed. |
| **Supplier Pushback Workflow** | Pre-Filled Dispute Email Generator | Auto-drafts a structured, SKU-by-SKU pushback email citing exact baseline vs. new prices, shrinkflation math, and effective unit cost deltas. |
| **Export & Reporting** | Clean CSV Audit Export | Exports the complete diff ledger (deltas, effective unit costs, flags, anomalies) for Excel, ERP, or finance review. |
| **Instant Evaluation** | Built-In Realistic Sample Datasets | 1-click **US Wholesale (USD)** and **EU Electronics (EUR)** sample supplier catalogs with hidden hikes, shrinkflation, renames, duplicates, and typo anomalies. |
| **Demand Validation** | Pro ($29/mo) Waitlist Modal | Captures buyer email and top requested Pro feature (`POST /api/waitlist`) before investing months into backend infrastructure. |
| **Editorial Financial UI** | Warm Alabaster Ledger Design System | `#F5F1E9` gallery paper, `#141312` charcoal ink, `#C12D1C` vermilion alerts, `Outfit` + `DM Sans` + `IBM Plex Mono`, custom monoline sketch icons, and FAQ accordion. |

---

### B. Planned AI-Era Features (To Build Phase-by-Phase)

1. **Saved Vendor Workspaces & 12-Month Price History** — Store every supplier's historical catalogs so RateBook tracks cumulative inflation ("creeping 3% hikes every quarter = +12.6% YoY") instead of only comparing two files.
2. **Invoice-vs-Rate-Card Overcharge Guard ("3-Way Match Lite")** — Upload or forward an actual vendor invoice and automatically check every line item against the supplier's last approved price list to catch overbilling before paying.
3. **Dedicated Forwarding Inbox (`audit@ratebook...`)** — Buyers forward supplier price-update emails or PDF invoices straight from Gmail/Outlook; RateBook parses attachments automatically and sends a Slack/Email hike digest without manual uploads.
4. **Multi-Vendor RFQ Bid Leveling ("Cheapest Supplier Matrix")** — Drop 3–5 supplier quote sheets (Excel/PDF) for the same basket of goods; normalize currencies, pack sizes, MOQs, and shipping/VAT to show the lowest landed unit cost per SKU and optimal split-order basket.
5. **E-Commerce & Retail Margin Guard (Shopify / WooCommerce COGS Sync)** — Sync SKU cost baselines with store retail prices to immediately flag SKUs whose gross margin drops below a buyer's floor (e.g., `< 35%`), with 1-click suggested retail price updates.
6. **Accounting & ERP Connector (QuickBooks / Xero / NetSuite CSV Profiles)** — Push verified vendor bills or updated item costs directly into accounting software; export ERP-ready CSV templates (Shopify, Cin7, Unleashed, NetSuite, SAP).
7. **Recipe / Bundle / BOM Cost Impact** — Map raw supplier ingredients or kit components to finished products/bundles so a single supplier price hike shows exact margin erosion across every menu item or retail bundle.
8. **AI-Assisted Supplier Negotiation & Counter-Offer Loops** — Track open price disputes per vendor, suggest counter-prices anchored to historical rates or competing vendor quotes, and log accepted vs. rejected vendor concessions ("Saved $X this year" ROI tracker).
9. **Multi-Currency FX Normalization & Landed Cost Calculator** — Automatically convert EUR/GBP/CNY/INR quotes into base USD/EUR using live FX rates plus duty/freight % to compare overseas vs. domestic suppliers accurately.
10. **Team Approvals & Audit Trail** — Role-based sign-off (Buyer flags hike → Ops Manager approves or rejects → Finance gets locked approved rate card).
11. **Global Billing & Usage Metering** — Merchant-of-Record checkout (Lemon Squeezy / Paddle / Dodo Payments — works globally from India with zero US entity required) with Starter ($29/mo), Growth ($79/mo), and Team ($199/mo) tiers.

---

## 2. Related Companies: Deep Breakdown of Workings, Revenue & Costs

### Tier 1 — Direct Supplier Price List Diff & PDF Extraction Utilities

#### 1. SupplierDelta (`https://supplierdelta.com`)
- **Screenshot:** `docs/reference-screenshots/competitors/01-supplierdelta.png`
- **Target Customer:** Independent wholesale buyers, e-commerce ops managers, and small distributors receiving monthly Excel/CSV vendor price lists.
- **How It Works:**
  1. User drops old and new `.csv` / `.xlsx` price lists directly in the browser (client-side processing for privacy).
  2. Normalizes SKUs, detects unit/pack-size changes, and calculates price increases/decreases.
  3. Surfaces exceptions (new/removed SKUs) and exports clean change reports.
  4. Paid tier stores recurring vendor column mappings and ERP-ready export formats.
- **Revenue Model:** Freemium browser utility + low-ticket monthly subscription ($19–$49/mo range) for saved vendor profiles and recurring comparisons.
- **Cost Structure:** Very low COGS (static hosting + light database); primary cost is customer acquisition (SEO/content) and churn management.
- **AI-Era Vulnerability:** High if it stays a pure file-diff utility — buyers increasingly paste CSVs into ChatGPT/Claude. Survives only by locking into saved mappings, ERP export templates, and ongoing monitoring.

#### 2. SupplyDiff (`https://www.supplydiff.com`)
- **Screenshot:** `docs/reference-screenshots/competitors/02-supplydiff.png`
- **Target Customer:** Privacy-sensitive buyers who want an instant, no-signup browser price-list diff tool.
- **How It Works:**
  1. 100% browser-local CSV/XLSX ingestion (files never leave the user's machine).
  2. Auto-detects SKU, description, and cost columns; normalizes formatting differences.
  3. Outputs a color-coded diff table with % and absolute cost deltas plus CSV export.
- **Revenue Model:** Lead-gen / freemium utility targeting paid Pro upgrades or consulting/custom workflows.
- **Cost Structure:** Near-zero infrastructure cost (static CDN).
- **AI-Era Vulnerability:** Very high churn (users only need it once a quarter). Without persistent vendor history or invoice auditing, hard to command recurring revenue.

#### 3. TableDrip (`https://tabledrip.com`)
- **Screenshot:** `docs/reference-screenshots/competitors/03-tabledrip.png`
- **Target Customer:** Accountants, procurement analysts, and ops staff stuck converting messy PDF catalogs/statements into Excel/CSV/JSON.
- **How It Works:**
  1. User uploads PDFs; files are processed in memory (zero long-term storage positioned as privacy feature).
  2. Runs table-structure detection / OCR / LLM extraction to output structured CSV, Excel, or JSON.
  3. Handles multi-page tables and batch uploads on paid credit plans.
- **Revenue Model:** Freemium page limits + pay-as-you-go credits or $15–$49/mo subscription.
- **Cost Structure:** Medium variable COGS — every OCR/LLM page costs real compute/API money, meaning free-tier abuse destroys margins unless tightly metered.
- **AI-Era Vulnerability:** Extreme commoditization. Standalone PDF-to-CSV converters race to $0; PDF extraction should be a *feature inside a higher-value workflow* (like RateBook's margin/overcharge audit), not the whole product.

---

### Tier 2 — AI Procurement & Spreadsheet Copilot Tools

#### 4. PROCAI (`https://procai.world`)
- **Screenshot:** *(Timed out on headless Chromium screenshot capture due to stalled external assets; site verified via live web research.)*
- **Target Customer:** SMB procurement teams and sourcing buyers running frequent multi-vendor RFQs.
- **How It Works:**
  1. Buyer defines required items and optionally uses AI supplier discovery.
  2. Sends email-native RFQ blasts directly from the buyer's connected inbox.
  3. As suppliers reply with quotes in PDF, Excel, Word, or photos, PROCAI extracts and normalizes unit price, currency, VAT/tax, lead time, and MOQ into a side-by-side comparison matrix.
  4. Converts winning quote into Purchase Requisition (PR) → Approval → Purchase Order (PO).
- **Revenue Model:** Hybrid SaaS + usage credits (~$20/mo starter tier + pay-as-you-go credit wallet for AI quote parsing and supplier discovery).
- **Cost Structure:** Moderate AI inference costs + email API integration + customer support for messy real-world quotes.
- **AI-Era Lesson:** Email-native workflow (operating where quotes actually arrive) is a huge retention multiplier compared to manual drag-and-drop web tools.

#### 5. SheetXAI (`https://sheetxai.com`)
- **Screenshot:** *(Timed out on headless Chromium screenshot capture; site verified via live web research.)*
- **Target Customer:** Heavy Google Sheets and Microsoft Excel users automating bulk data cleaning, categorization, and PDF/image extraction.
- **How It Works:**
  1. Installs as an add-on inside Google Sheets / Excel.
  2. Users type natural-language commands (`=SAI(...)` or sidebar chat) to clean tables, extract text from PDFs/URLs, categorize SKUs, or trigger webhooks.
  3. Supports Bring-Your-Own-Key (BYOK) for OpenAI/Gemini/Claude to keep subscription pricing predictable.
- **Revenue Model:** ~$20/mo individual, ~$149/mo team seats, plus lifetime deal promotions.
- **Cost Structure:** Low if BYOK; margin-compressed if bundled AI tokens are heavily used.
- **AI-Era Vulnerability:** Directly squeezed by native **Microsoft Excel Copilot** and **Google Sheets Gemini**. Horizontal spreadsheet AI plugins are a dangerous arena; vertical domain logic (shrinkflation, overcharge audits, SKU history) is much safer.

---

### Tier 3 — Vertical F&B & Wholesale Supply Chain Platforms

#### 6. Supy (`https://supy.io`)
- **Screenshot:** `docs/reference-screenshots/competitors/06-supy.png`
- **Target Customer:** Multi-branch restaurants, cloud kitchens, and hospitality groups (5–100+ outlets).
- **How It Works:**
  1. Staff snap photos or forward supplier invoices; AI OCR extracts line items.
  2. Automatically compares billed invoice prices against each supplier's agreed rate card and flags overcharges.
  3. Maps ingredient price spikes directly to POS menu recipes to show live food-cost % and dish margin erosion.
  4. Manages mobile stock counts, central kitchen transfers, and supplier ordering.
- **Revenue Model:** High-ACV B2B SaaS — roughly **$250+/location/month** (annual contracts).
- **Cost Structure:** High onboarding, customer success, POS integrations, and human-in-the-loop OCR QA — offset by very strong retention and high LTV.
- **AI-Era Lesson:** Connecting **Supplier Price Hike → Exact Product Margin Impact** and **Invoice vs. Agreed Price Card** turns a $29 tool into a $250+/mo mission-critical system.

#### 7. Supplynote (`https://supplynote.in`)
- **Screenshot:** *(Timed out on headless Chromium screenshot capture; site verified via live web research.)*
- **Target Customer:** Restaurant chains, QSRs, and multi-outlet food businesses (strong in India, MENA, SEA).
- **How It Works:**
  1. Integrates with restaurant POS to track sales consumption.
  2. "Smart Cart" suggests auto-generated Purchase Orders based on par levels and vendor rate contracts.
  3. Tracks Goods Receipt Notes (GRN), central kitchen indents, vendor ledgers, and invoice discrepancies.
- **Revenue Model:** Outlet-based / modular annual SaaS (~$300/feature/year or per-outlet pricing).
- **Cost Structure:** Regional field sales, onboarding, and multi-POS integration maintenance.
- **AI-Era Lesson:** India SMB software requires very low per-outlet pricing and high-touch sales; global US/EU self-serve SaaS gives 5x–10x better unit economics for a bootstrapped solo founder.

#### 8. Choco (`https://choco.com`)
- **Screenshot:** `docs/reference-screenshots/competitors/08-choco.png`
- **Target Customer:** Two-sided network — restaurants (free ordering app) and food wholesalers/distributors (paying customers).
- **How It Works:**
  1. Restaurants place orders via chat-like mobile app instead of WhatsApp/voicemail/PDFs.
  2. **Choco AI** ingests messy email, voicemail, and text orders for distributors and converts them directly into distributor ERP sales orders (SAP, NetSuite, etc.).
  3. Syncs live distributor product catalogs and custom customer pricing.
- **Revenue Model:** Free for buyers; charges distributors SaaS subscription + AI order-entry volume fees / transaction commissions.
- **Cost Structure:** VC-backed heavy sales/distribution + ERP engineering + two-sided liquidity acquisition.
- **AI-Era Lesson:** Wholesalers pay real money when you eliminate manual data entry from messy emails/PDFs into their ERP.

---

### Tier 4 — Mid-Market Procure-to-Pay (P2P) Suites

#### 9. Precoro (`https://precoro.com`)
- **Screenshot:** `docs/reference-screenshots/competitors/09-precoro.png`
- **Target Customer:** Mid-market companies (50–500 employees) needing formal purchasing controls and AP automation.
- **How It Works:**
  1. Employee submits Purchase Request (PR) checked against department budgets.
  2. Multi-step approval routing auto-generates Purchase Orders (POs).
  3. Warehouse logs receipt; AI AP module parses incoming supplier invoice and runs **3-Way Match** (PO vs. Receipt vs. Invoice).
  4. Syncs approved bills two-way with NetSuite, QuickBooks Online, and Xero.
- **Revenue Model:** **$499/mo (Core)** and **$999/mo (Automation)** billed annually ($6k–$12k+/yr).
- **Cost Structure:** Mid-market sales reps, security compliance (SOC 2), ERP integration maintenance, and implementation specialists.
- **AI-Era Lesson:** Massive price gap exists between **$0 manual Excel diffing** and **$500–$1,000/mo enterprise P2P suites**. RateBook owns the underserved **$29–$199/mo SMB buyer** tier!

#### 10. Procurify (`https://procurify.com`)
- **Screenshot:** `docs/reference-screenshots/competitors/10-procurify.png`
- **Target Customer:** Mid-market & scaling enterprises managing decentralized spend across teams.
- **How It Works:**
  1. Unified Intake-to-Pay: requests, catalog purchasing, vendor management, live budget guardrails, and AP bill pay.
  2. Issues virtual/physical corporate spend cards tied directly to approved POs.
  3. Two-way ERP synchronization and spend analytics dashboards.
- **Revenue Model:** Custom annual enterprise contracts ($15k–$50k+/yr) + fintech interchange revenue from spend cards.
- **Cost Structure:** Enterprise sales, fintech compliance, deep ERP connectors, and dedicated account managers.
- **AI-Era Lesson:** Once you control the vendor/pricing ledger, expanding into invoice verification and payment workflows unlocks dramatically higher LTV and near-zero churn.

---

## 3. AI-Era Viability Strategy (Why Most Tools Die & How RateBook Wins)

### What Gets Killed in the AI Era
- **One-shot file converters / diff utilities:** Users can upload two Excel sheets to ChatGPT/Claude and ask "what changed?"
- **Generic spreadsheet AI wrappers:** Native Excel Copilot and Google Sheets Gemini crush standalone plugins.
- **Unmetered free AI PDF tools:** Heavy users burn your LLM API bill without paying.

### How RateBook Becomes Defensible & Profitable
1. **Deterministic Math + Zero Hallucination:** LLMs routinely miscalculate row totals, drop rows on 2,000-SKU sheets, or miss European comma-decimal shrinkflation. RateBook uses AI *only* for unstructured PDF extraction (strict JSON schema), while running 100% deterministic TypeScript financial math verified by automated tests.
2. **Longitudinal Price Memory (Data Moat):** General AI chats are stateless. Once a buyer saves 6–12 months of supplier catalogs inside RateBook, they can see cumulative price creep, seasonal patterns, and vendor negotiation history that no one-off prompt can replicate.
3. **Passive Zero-Effort Ingestion (Workflow Moat):** Instead of remembering to visit a website, buyers forward vendor price-list emails and PDF invoices to `vendor@inbox.ratebook.app` and get instant Slack/Email alerts: *"Alert: Sysco raised 14 SKUs (+$8,420/yr impact) and overbilled $312 on Invoice #8841."*
4. **Actionable Dollar ROI (Anti-Churn Moat):** A tool that charges **$49–$79/mo** and sends a monthly banner saying *"RateBook caught $1,840 in vendor overcharges and prevented $6,200 in annual shrinkflation"* never gets cancelled.
5. **Zero-Capital Solo Founder Economics (India → Global US/EU):**
   - Browser-first Excel/CSV parsing = **$0 compute cost** per audit.
   - Strict free-tier limits on AI PDF extraction (e.g., 2 PDFs/month free, unlimited on Pro) keeps LLM bills tiny.
   - Sell globally in USD/EUR via Merchant of Record (**Dodo Payments / Lemon Squeezy / Paddle**) — handles US/EU VAT/sales tax automatically and settles directly to an Indian bank account without incorporating in the US.

---

## 4. Reference Screenshot Catalog (`docs/reference-screenshots/`)

### A. RateBook Application Screens (`docs/reference-screenshots/ratebook/`)

| File | Screen / State Captured | What It Shows |
| :--- | :--- | :--- |
| `01-hero-upload.png` | Landing & Upload Studio | Editorial header, dual Baseline/Updated drop zones, sample data triggers |
| `02-ledger-diff-usd.png` | USD Sample Audit Ledger | 4-KPI summary strip, filter bar, color-coded price hike/drop/shrinkflation table |
| `03-row-margin-inspector.png` | Row Margin Inspector Drawer | Shrinkflation item (`NSF-0014`) unit-cost math + monthly (`50` units) & annual dollar impact |
| `04-exceptions-fuzzy-match.png` | Exceptions & Fuzzy Rename Queue | Duplicate SKU quarantine + 1-click fuzzy match approval for renamed SKU |
| `05-column-mapping-drawer.png` | Column Mapping Studio | Manual column reassignment and header-row override with live data preview |
| `06-supplier-pushback-email.png` | Supplier Pushback Modal | Auto-generated vendor dispute email with exact SKU deltas & copy-to-clipboard |
| `07-pro-waitlist-modal.png` | Pro ($29/mo) Waitlist Modal | Email + top requested Pro feature capture for demand validation |
| `08-ledger-diff-eur.png` | EU Electronics Diff Ledger | European comma-decimal (`€1.240,50`) parsing and EUR currency formatting |
| `09-edge-cases-sketch-grid.png` | Editorial Capabilities Grid | 3-column hand-drawn sketch-icon section explaining real-world edge cases |
| `10-comparison-matrix-band.png` | Vermilion Comparison Band | RateBook vs. manual Excel VLOOKUP / generic AI chat matrix |
| `11-faq-and-footer.png` | FAQ Accordion & Footer | Interactive hairline accordion answering privacy, PDF, and pricing questions |
| `12-vendor-workspace-history.png` | Saved Vendor Workspaces | Multi-quarter vendor timeline, cumulative inflation, and SKU price history |
| `13-sku-12mo-sparkline-drawer.png` | 12-Month SKU Sparkline | Historical SKU price & pack trajectory with annualized impact |
| `14-invoice-guard.png` | Invoice Audit & Email Inbox | 3-way rate-card verification, credit memo draft, and Slack/email alert simulator |
| `15-rfq-leveling.png` | Multi-Vendor RFQ Matrix | USD/EUR/GBP landed cost normalization, MOQ checks, and split-PO export |
| `16-margin-erp.png` | Margin Floor & ERP Exports | Retail & bundle BOM margin erosion plus Shopify/QuickBooks/Xero/Cin7/NetSuite CSVs |
| `17-disputes-roi.png` | Disputes & Recovery ROI | Supplier negotiation tracker, manager sign-off, and Total Dollars Recovered |
| `18-seo-comparison-guides.png` | Procurement Playbooks & SEO Guides | Shareable US/EU buyer comparison guides and live sample audit launchers |

### B. Competitor Reference Screens (`docs/reference-screenshots/competitors/`)

| File | Company | URL | Capture Status |
| :--- | :--- | :--- | :--- |
| `01-supplierdelta.png` | SupplierDelta | `https://supplierdelta.com` | Captured (1440×900) |
| `02-supplydiff.png` | SupplyDiff | `https://www.supplydiff.com` | Captured (1440×900) |
| `03-tabledrip.png` | TableDrip | `https://tabledrip.com` | Captured (1440×900) |
| — | PROCAI | `https://procai.world` | Timed out on headless capture (documented above) |
| — | SheetXAI | `https://sheetxai.com` | Timed out on headless capture (documented above) |
| `06-supy.png` | Supy | `https://supy.io` | Captured (1440×900) |
| — | Supplynote | `https://supplynote.in` | Timed out on headless capture (documented above) |
| `08-choco.png` | Choco | `https://choco.com` | Captured (1440×900) |
| `09-precoro.png` | Precoro | `https://precoro.com` | Captured (1440×900) |
| `10-procurify.png` | Procurify | `https://procurify.com` | Captured (1440×900) |

---

## 5. Step-by-Step Master Build Plan (All Phases Implemented & Verified)

### Phase 1 — Core Zero-Login Price List Diff Engine *(COMPLETED)*
- Live with deterministic diff engine, unit tests, local + Gemini PDF fallback, US/EU decimals, and sample audits.

### Phase 2 — Saved Vendor Workspaces, Auth & 12-Month Price History *(COMPLETED)*
- Live with Google Sign-In, Cloud Firestore workspaces (`vendors`, `catalogSnapshots`, `skuVolumes`), 12-month sparkline inspector, and remembered column mappings.

### Phase 3 — Invoice-vs-Rate-Card Overcharge Guard ("3-Way Match Lite") *(COMPLETED)*
- Live inside `Invoices` tab with `/api/extract-invoice`, line-by-line rate card matching, surcharge flags, credit memo drafts, and 1-click logging to Disputes.

### Phase 4 — Passive Email Forwarding & Automated Hike Alerts *(COMPLETED)*
- Live with workspace forwarding alias, configurable hike/overcharge/shrinkflation/surcharge thresholds, SSRF-safe Slack/Discord/Teams webhook delivery (`/api/inbound-alert-test`), and digest simulation.

### Phase 5 — Multi-Vendor RFQ Bid Leveling & Optimal Split-Order Matrix *(COMPLETED)*
- Live inside `RFQ` tab normalizing USD/EUR/GBP/CAD/AUD quotes with freight %, import duty/VAT %, MOQs, and per-vendor PO CSV exports.

### Phase 6 — Store & Accounting Integrations (Shopify COGS, Margin Floor & QuickBooks/Xero) *(COMPLETED)*
- Live inside `Margins` tab evaluating single-SKU and multi-ingredient BOM bundles against gross margin floors and exporting Shopify COGS, QuickBooks Bills, Xero Bills, Cin7, and NetSuite CSVs.

### Phase 7 — Autonomous Negotiation Tracking, Global Pricing & SEO Playbooks *(COMPLETED)*
- Live inside `Disputes`, `Plans`, and `Guides` (`?view=guides&guide=...`) with manager approval sign-off, Total Dollars Recovered KPI, transparent 4-tier USD/EUR self-serve plans, Schema.org JSON-LD, and programmatic US/EU buyer comparison playbooks.
