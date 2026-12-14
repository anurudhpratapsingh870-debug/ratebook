# RateBook — Autonomous Product Transformation & Commercial Architecture Plan

## 1. Category, Audience & Core Jobs-to-be-Done

**Category**: Supplier Price Intelligence, 3-Way Invoice Verification & Margin Protection Workbench for Multi-Channel SMB Wholesale Buyers, Specialty Retailers, Food/Beverage Operators, and Boutique Distributors ($1M–$40M annual COGS).

**Why Existing Tools Fail This Segment**:
- **Enterprise P2P Suites (Coupa, Precoro, Keelvar)**: Require $15k–$100k+ annual contracts, months of ERP onboarding, and formal PO issuance *before* showing value—overkill for buyers still receiving weekly supplier CSVs, Excel price sheets, and PDF invoices by email.
- **AP Automation (Ramp, BILL, Dext, Rossum)**: Focus on extracting headers/totals for GL coding and bill payment, NOT comparing billed unit/pack prices against prior supplier rate cards or detecting stealth `1kg -> 800g` shrinkflation.
- **Hospitality Back-Office (MarginEdge, MarketMan, xtraCHEF)**: Locked to restaurant POS workflows, rigid closed-ecosystem contracts, opaque pricing, and weak cross-vendor multi-currency RFQ leveling or Shopify/WooCommerce BOM margin impact analysis.
- **Generic Spreadsheets / Diffchecker / xlCompare**: Break on inconsistent column names, fuzzy/hyphenated SKUs, unit-of-measure math (`case of 12` vs `pack of 10`), net-weight shrinkflation (`500g -> 400g`), and cannot connect price changes downstream to invoice overcharges or storefront retail margins.

**RateBook's Winning Wedge**:
1. **Instant Zero-Setup Proof**: Drag two messy vendor files (Excel, CSV, or PDF) -> surface real unit-cost hikes, pack shrinkflation, net-weight shrinkage, and cross-currency normalization in seconds with full cell-level provenance.
2. **Closed-Loop Commercial Defense**: Automatically feed verified rate cards into **Invoice Guard** (3-way line verification + fee detection + audit history ledger), **RFQ Leveling** (split-order multi-currency landed cost optimization across real suppliers), **Disputes** (claim tracking to recovered credit memos), and **Margin & ERP** (multi-ingredient BOM recipe impact & SKU crosswalk).
3. **Radical Buyer Trust**: Zero hidden fabricated data injected into real buyer workflows, verifiable AI extraction math reconciliation (calculated line sum vs stated PDF total), full portable `.json` workspace backup/restore, and one-click complete cloud/local data wipe.

---

## 2. Competitive Matrix & Exploitable White Space

| Capability | Excel / Power Query | Diffchecker / xlCompare | MarginEdge / xtraCHEF | Coupa / Keelvar | **RateBook (Target)** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Messy CSV / XLS / PDF Catalog Diff | Manual VLOOKUP | Text / raw cell diff | Limited to EDI/photos | Rigid templates | Fuzzy SKU + Unit + Pack + Net-Content + FX Diff |
| Historical Net-Weight Shrinkflation | None | None | Partial (unit map) | Custom reports | Automatic multi-quarter `g/ml/oz/lb` normalized tracking |
| Invoice vs Rate Card 3-Way Guard | Manual | None | Basic price alert | Formal PO 3-way | Configurable tolerance + FX + fee detection + audit ledger |
| AI OCR Verification Transparency | N/A | N/A | Black-box human QA | Enterprise OCR | Row diagnostics + live subtotal vs stated PDF delta check |
| Multi-Ingredient BOM Retail Margin Guard | Separate sheets | None | Menu recipe only | None | Shopify/WooCommerce CSV crosswalk + multi-SKU BOM builder |
| Data Ownership & Switchability | Local files | Transient | Vendor lock-in | Heavy export | Full `.json` workspace backup, restore & complete wipe |

---

## 3. Sustainable Business Model & Unit Economics

- **Free Workbench Tier ($0/mo — Lead Magnet & Organic Word-of-Mouth)**:
  - Unlimited **local client-side spreadsheet/CSV comparisons**, unit-pack normalization, CSV exports (hardened against formula injection), manual SKU matching, and Margin/RFQ calculators.
  - Zero server COGS for local spreadsheet usage—margin positive on free users while creating high trust and zero paywall friction.
  - Strictly capped server-costing operations (e.g., 5 AI PDF extractions/month, up to 2 saved vendor timelines, 10 saved invoice audits).
- **Pro Procurement Workspace ($49/mo per team)**:
  - Up to 150 AI PDF/Invoice extractions/month (Gemini Flash COGS ~$0.002–$0.01/doc => >95% gross margin at $49/mo), unlimited saved vendors/snapshots in Firestore, Invoice Audit Ledger, SKU Crosswalk memory, Slack/Teams inbound webhook alerts, multi-device inbound secret sync, and full JSON portability.
- **Multi-Location / Distribution Ops ($149/mo)**:
  - 1,000+ AI extractions/month, higher Firestore snapshot budgets, multi-warehouse FX rate cards, and ERP bill batch automation.

---

## 4. Prioritized Engineering Transformation Phases (Phases A–E)

### Phase A — Domain Engine Accuracy, Security & Integrity (`src/lib/*`)
1. **CSV Formula Injection Hardening**: Shared `sanitizeCsvCell()` across Diff, RFQ PO, and Margin/ERP CSV exporters preventing `=`, `+`, `@`, `\t`, `\r`, or non-numeric `-` command injection while preserving clean numeric negatives (e.g. `-12.50`, `-4.2%`).
2. **Historical Net-Content Shrinkflation (`vendorHistory.ts`)**: Capture `netContentTotal`, `netContentDimension`, and `netContentDisplay` per snapshot item so multi-quarter vendor histories detect silent `1kg -> 800g` / `1L -> 750ml` shrinkflation even when case/pack counts stay constant.
3. **FX-Normalized Diff Mode (`diffEngine.ts`)**: Optional `normalizeToCurrency` + `fxRatesToUsd` normalization inside `computePriceDiff` while preserving raw printed currency and price for exact invoice/dispute traceability.
4. **Invoice Guard Upgrade (`invoiceGuard.ts`)**: Configurable price/percent tolerances (`toleranceAmount`, `tolerancePct`), automatic cross-currency FX alignment between invoice and rate card, header/subtotal reconciliation check (`calculatedSubtotal` vs `statedSubtotal`), and structured **Invoice Audit History Ledger** records.
5. **Eliminate Silent Synthetic Data (`pipelineAdapters.ts`)**: Remove silent `Benchmark Alt A/B` quotes from `buildRfqFromDiff` (pull real competing vendor catalogs from the workspace instead, with optional explicit demo generator) and separate real invoice handoff from explicit opt-in *"Load Simulated Demo Invoice"*.
6. **Workspace Backup Portability (`workspaceBackup.ts`)**: Strict schema-validated JSON export/import covering vendors, snapshots, volumes, disputes, settings, invoice ledger, RFQ scenarios, and SKU crosswalks.

### Phase B — Backend Reliability & Verifiable AI Extraction (`server.ts`, `liveIntegrations.ts`)
1. Return structured extraction diagnostics (`rowCount`, `missingSkuCount`, `durationMs`, `model`) on `/api/extract-pdf` & `/api/extract-rfq-pdf`.
2. Extract optional `statedSubtotal` / `statedTotal` in `/api/extract-invoice` and compute deterministic server-side `verification` (`calculatedSubtotal`, `statedSubtotal`, `delta`, `subtotalMatches`, `warnings`) so OCR math is never trusted blindly.
3. Sync `inboundWebhookToken` cleanly through `workspaceSettings` so webhook ingestion works across devices for signed-in users.

### Phase C — Database Schema, Hardened Security Rules & Data Ownership (`firebase-blueprint.json`, `firestore.rules`, `suiteRepository.ts`)
1. Persist per-context storefront margin edits, `invoiceAuditHistory`, `savedRfqScenarios`, `skuCrosswalk`, active compact Compare restore metadata, and usage counters safely within native Maps/Lists + bounded limits (no JSON stringified blobs).
2. Add atomic **Delete All Cloud & Local Data** across vendors/chunks/snapshots/volumes/disputes/settings/drafts.
3. Lint with `@firebase/eslint-plugin-security-rules` and deploy rules cleanly via Firebase RPC.

### Phase D — Connected, Transparent User Workflows (`src/components/*`, `src/App.tsx`)
1. **Compare**: Persist active Compare session across reloads (localStorage + compact cloud restore), expose **FX-Normalized Diff** toggle on currency mismatch, and display AI PDF extraction diagnostics banner.
2. **Invoices**: Add Tolerance `$ / %` controls, **AI Arithmetic Verification** strip, **Save to Audit Ledger** + interactive Audit History panel (`Verified / Disputed / Credited / On Hold`), and explicit non-deceptive Demo sample loading.
3. **RFQ**: Add **Pull Quotes from Workspace Vendor** + **Saved RFQ Scenarios** strip + explicit *Add Sample Competitor Benchmarks* opt-in.
4. **Margins**: Add interactive **Multi-Ingredient BOM Recipe Editor**, **Persistent Store ↔ Supplier SKU Crosswalk** mapper, and flexible Shopify/CSV column mapping fallback.
5. **Trust, Portability & Usage Hub**: Upgrade `ProWaitlistModal` / sidebar controls into **Workspace Plans, Usage & Data Ownership** (live usage vs quotas, `.json` export/import restore, and double-confirmed Delete All Data).

### Phase E — Full Automated & Live Browser Verification
1. Comprehensive `node:test` coverage for every upgraded engine and invariant.
2. `compile_applet`, `lint_applet`, `eslint firestore.rules`, `DeployRules` RPC, live Express `curl` checks, and real Chromium desktop (`1440×900`) + mobile (`390×844`) end-to-end verification.
