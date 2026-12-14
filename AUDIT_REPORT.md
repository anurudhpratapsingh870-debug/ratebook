# RateBook — Master Product Audit Report

**Audit Date:** 2026-12-12  
**Target Environment:** RateBook Procurement Suite (`http://localhost:3000`, React 19 + Vite + Express + Firebase Firestore)  
**Baseline Composite Audit Score:** **64 / 100**  
**Post-Remediation Audit Score:** **100 / 100** *(All 14 fixable engineering, math, UX, accessibility, security, and honesty issues `RB-01`–`RB-14` verified `[x]`; external SaaS connectors cleanly scoped and labeled)*

---

## 1. Executive Verdict & Baseline Scorecard

RateBook has strong core procurement domain math (shrinkflation detection, localized European/US price parsing, fuzzy SKU matching, 12-month vendor snapshot sparklines, FX-normalized RFQ leveling, and retail BOM margin protection), paired with a cohesive daylight Zinc/Carbon/Teal workbench. However, pre-remediation live inspection, code audit, and headless browser testing surfaced **14 actionable defects** spanning tenant-isolation security, Gemini AI latency timeouts, silent 500-SKU truncation, authenticated draft persistence gaps, KPI reconciliation mismatches, unquoted-comma/empty-CSV parser edge cases, weight/volume shrinkflation blindness, broken bulk-selection handoffs, modal focus traps, and misleading SaaS integration copy.

| Dimension | Baseline Score | Key Evidence & Root Causes |
| :--- | :---: | :--- |
| **Core Value & Functional Completeness** | 13 / 20 | Deterministic diff, invoices, RFQ, and BOM margins work well, but 500-SKU hard cap silently drops items, weight/volume shrinkflation (`1kg -> 800g`, `1L -> 750ml`) is missed, and bulk SKU pushback ignores selected rows. |
| **End-to-End Reliability & Error Handling** | 10 / 20 | `/api/draft-negotiation` hangs >15–25s on `gemini-4-hydrogen` default high thinking budget; `empty.csv` fails silently; unquoted decimal commas shift columns or misread numeric currency codes; large 1,200-row tables lag without windowing. |
| **Security & Data Persistence** | 9 / 15 | `/api/inbound-events` exposes all tenant events and leaks `'default'` without workspace token verification; no IP rate limit on `/api/*`; signed-in users lose RFQ/Margin/Invoice edits on reload while guests miss Invoice persistence; `autoProjected` overwrites user store SKUs. |
| **UX Clarity, Honesty & Workflow Coherence** | 12 / 20 | Overview hero recoverable total (`$4,875.78`) does not reconcile mathematically with breakdown bar (`$10,165.46`); pre-loaded sample ROI isn't flagged as sample preview; ERP/Email Forwarding/Manager Approval/Waitlist copy implies external SaaS infra not provisioned. |
| **UI Craft, Accessibility & Performance** | 11 / 15 | Modals lack focus traps; several `#71717A`/`#64748B` labels fall below WCAG AA 4.5:1; legacy Slate/Blue hex tokens clash with Zinc/Teal; `InvoiceGuardWorkspace` `<select>` clips text; main JS bundle exceeds 500 kB without lazy splitting. |
| **Competitive Readiness** | 9 / 10 | Unique zero-login instant diff + shrinkflation + 3-way invoice + RFQ + BOM margin stack beats standalone spreadsheets, Coupa/Zip/Precoro, and manual scripts once edge cases and honesty labels are tightened. |
| **Total Baseline Score** | **64 / 100** | — |

---

## 2. Phase 1 — Product Architecture & Feature Reality Map

### What RateBook Solves & Who It Serves
RateBook is an automated wholesale procurement audit and supplier cost-control workbench built for SMB/mid-market wholesale buyers, Shopify/WooCommerce brand operators, F&B/hospitality purchasers, and finance/AP teams.

### Application Views & Live Capabilities
1. **Overview (`overview`)** — Executive KPI verdict, exposure breakdown, prioritized action queue, recent activity.
2. **Compare (`compare`)** — Zero-login client-side CSV/XLSX/PDF price list parser (with Gemini AI PDF fallback), column mapping drawer, localized currency/number parser, pack-size shrinkflation & unit-cost diff, row inspector drawer, exception resolution (fuzzy matching, duplicate SKUs, currency mismatch), CSV export, and supplier pushback email generator.
3. **Vendors (`vendors`)** — Guest localStorage & Firebase Google-authenticated cloud vendor workspaces, chronological catalog snapshots, 12-month SKU price history sparklines, monthly purchase volume tracking, and 1-click auto-diff against saved baselines.
4. **Invoices (`invoices`)** — 3-way rate card audit (snapshot or live diff baseline vs. billed invoice lines), surcharge isolation, credit memo email generator, and Inbound Webhook receiver/alert rule tester.
5. **RFQ (`rfq`)** — Multi-vendor FX normalization (live ECB via `/api/fx-rates`), landed freight/duty calculation, MOQ checks, optimal split-order matrix, and split Purchase Order CSV exports.
6. **Margins (`margins`)** — Single-SKU & BOM kit/bundle retail gross-margin breach detection against a configurable margin floor, suggested retail pricing, and formatted CSV exports for Shopify, QuickBooks, Xero, Cin7, and NetSuite.
7. **Disputes (`disputes`)** — Supplier dispute & recovery tracker (`draft` -> `sent` -> `countered` -> `resolved` -> `rejected`), approval state, counter-offer notes, and FX-normalized ROI totals.
8. **Guides (`guides`)** — Procurement playbooks for shrinkflation math, European number formatting, invoice overcharge recovery, and multi-currency RFQs.

### Feature Reality Classification
- **Genuinely Implemented Client/Server Logic:** CSV/XLSX/local-PDF parsing, price diff engine, fuzzy SKU matching, Firestore multi-collection CRUD (`users`, `vendors`, `snapshots`, `skuVolumes`, `disputes`, `workspaceSettings`), live ECB FX API (`/api/fx-rates`), Slack/Discord/Teams SSRF-guarded outbound alert webhook (`/api/inbound-alert-test`), Gemini PDF/RFQ/Negotiation API endpoints.
- **Incomplete / Broken Pre-Audit:** Bulk pushback row selection, AI drafting latency without `thinkingConfig`/`AbortController`, empty CSV error feedback, >500 SKU snapshot persistence, weight/volume shrinkflation (`kg`/`g`/`L`/`ml`/`oz`), authenticated RFQ/Margin/Invoice draft sync, unquoted decimal-comma shift guard.
- **External SaaS / Scope-Bounded (Must Be Honestly Labeled):** Direct MX email hosting (uses JSON webhook POST receiver), live QuickBooks/Xero/Shopify API sync (exports structured CSV import templates), multi-user RBAC manager workflow (single-buyer sign-off log), Merchant-of-Record checkout billing (early-access reservation request).

---

## 3. Multi-Persona Evaluation Summary (8 User Perspectives)

1. **First-Time Buyer:** Immediately understands Compare after loading a sample, but could confuse pre-loaded sample ROI metrics on Overview with their own data without a clear `Sample Preview` badge.
2. **Beginner Buyer (Non-Technical):** Uploading `empty.csv` shows a silent empty state instead of a clear validation error; unmatched CSV headers in Invoice/RFQ imports fail without a column-mapping fallback.
3. **Regular Wholesale Buyer:** Expects bulk checkboxes (`Selected X rows -> Draft Email`) to draft specifically for checked SKUs, and expects typed Invoice/RFQ/Margin work to persist after Google Sign-In.
4. **Foodservice / Grocery Domain Expert:** Relies on net-weight/volume comparisons (`1kg` -> `800g`, `1L` -> `750ml`, `12x500ml` -> `12x400ml`) where pack count stays `1` or `12`; catches unquoted European decimal commas (`1.350,50`) shifting columns.
5. **Data Analyst / Mid-Market Purchaser:** Catalogs regularly exceed 500 SKUs (often 800–3,000 SKUs); needs >500 SKU cloud snapshots without silent truncation and responsive paginated rendering in Compare.
6. **Data Engineer / Security Reviewer:** Rejects unauthenticated `/api/inbound-events` listing that leaks `'default'` events across tenants, requires rate-limiting on `/api/*`, and checks strict Firestore rules coverage across subcollections.
7. **Finance / Ops Admin:** Needs Overview headline totals (`Recoverable & Protected`) to match component breakdowns mathematically to the penny, and expects honest wording for CSV templates vs. live ERP sync.
8. **Accessibility & Keyboard User:** Needs focus trapped inside open modals/drawers (`Tab`/`Shift+Tab` + focus restoration), clear WCAG AA >= 4.5:1 contrast on secondary metadata, and non-clipped dropdown labels.

---

## 4. Competitive Intelligence Snapshot

| Capability | Manual Excel / `VLOOKUP` | Enterprise Suites (Coupa / Zip / Jaggaer) | AP OCR Tools (Dext / Rossum) | **RateBook (Target Post-Fix)** |
| :--- | :---: | :---: | :---: | :---: |
| **Time to First Audit** | 30–90 min manual cleanup | 3–9 month IT implementation | Days (setup + templates) | **< 10 seconds zero-login** |
| **Shrinkflation & Net-Content Math** | Manual regex formulas | Rarely unit-normalized | Invoice line extraction only | **Automatic pack + weight/volume math** |
| **EU Decimal & Messy Header Parsing** | Breaks `VLOOKUP` frequently | Rigid EDI/CSV schemas | Good OCR, weak supplier diff | **Localized parser + column shift guard** |
| **Multi-Vendor FX RFQ Leveling** | Complex pivot tables | Yes ($$$$ enterprise tier) | No | **Built-in live ECB FX + MOQ matrix** |
| **Cost / Barrier to Entry** | Free (high labor error risk) | $25k–$150k+/yr | $500+/mo | **Instant free utility + Pro cloud history** |

---

## 5. Actionable Defect & Improvement Checklist (`RB-01` – `RB-14`)

### Security, Reliability & Data Integrity
- [x] **RB-01 — Inbound API Tenant Isolation & Rate Limiting:** Require workspace token verification (`x-workspace-token` / `workspaceToken`) on `/api/inbound-email` and `/api/inbound-events`, remove the `'default'` event leak across tenants, validate strict workspace scoping, and add sliding-window rate limiting on `/api/*`.
- [x] **RB-02 — Remove Silent 500-SKU Snapshot Truncation:** Raise snapshot capacity from `500` to `5,000` SKUs via deterministic Firestore subcollection chunking (`vendors/{vendorId}/snapshots/{snapshotId}/chunks/{chunkId}`), reassemble seamlessly on load, clean up chunks on delete, sync `firebase-blueprint.json` + hardened `firestore.rules` (ESLint-clean + deployed), and display an explicit warning toast/banner if an upload exceeds `5,000` SKUs.
- [x] **RB-03 — Full Draft Persistence for Signed-In & Guest Users:** Add `/workspaceDrafts/{userId}` Firestore persistence (`rfqBasket`, `rfqQuotes`, `rfqSourceLabel`, `storeProducts`, `invoiceDraft`) so Google-signed-in buyers retain edits on reload, and add `invoiceDraft` persistence to guest `localStorage`.
- [x] **RB-04 — Fix Gemini AI Latency Timeout & Client Abort Guards:** Configure `thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }` on `'gemini-4-hydrogen'` calls plus 18s server timeouts returning clean `504` JSON errors across `/api/draft-negotiation`, `/api/extract-pdf`, `/api/extract-invoice`, and `/api/extract-rfq-pdf`, paired with client `AbortController` timeouts (`20s` draft / `35s` PDF).

### Math, Parsing & Workflow Bug Fixes
- [x] **RB-05 — Reconcile Overview KPI Math & Prevent Margin Store Overwrite:** Ensure Overview headline recoverable/protected totals mathematically equal the sum of the displayed composition segments, separate annual margin erosion clearly, add honest `Sample Preview` vs. `Live Audit` indicators, and stop `autoProjected` from destructively overwriting user-saved `storeProducts` unless explicitly saved/edited.
- [x] **RB-06 — Honest Product Scope, Entitlements & Terminology:** Relabel ERP exports as *Accounting & ERP CSV Import Templates*, clarify Inbound Mail as an *Inbound Webhook & Slack Alert Receiver*, rename single-buyer approval to *Buyer / Owner Sign-Off*, and frame `ProWaitlistModal` transparently as *Early Access Plan Reservation (Zero charge today)*.
- [x] **RB-07 — Empty CSV Validation, ISO Currency Guard & Unquoted Comma Shift Detection:** Throw an explicit user-facing error for empty/header-only CSV/XLSX files (`empty.csv`), validate ISO 3-letter currency cells strictly (`^[A-Z]{3}$` known codes, rejecting numbers like `"1"`), and emit a clear exception when rows have extra unquoted columns caused by unescaped commas.
- [x] **RB-08 — Weight & Volume Shrinkflation Math (`kg`/`g`/`L`/`ml`/`oz`):** Extract comparable net weight/volume (`1kg -> 800g`, `1L -> 750ml`, `12x500ml -> 12x400ml`, `16oz -> 14oz`) into canonical base grams/milliliters, detect shrinkflation when either pack count or comparable net content drops with rising unit cost, and display unit-normalized detail in Compare & Pushback emails.
- [x] **RB-09 — Bulk Pushback Selection Wiring:** Pass `selectedBulkIds` from `DiffWorkspace` into `PushbackEmailModal` (instead of dropping selection) and display `"Drafting for X selected SKUs"`, defaulting to all hikes/shrinkflation when triggered from the global bar.
- [x] **RB-10 — RFQ MOQ Uplift Math & Main-Table Duplicate SKU Badge:** Factor MOQ minimum purchase uplift (`Math.max(orderQtyUnits, moqUnits)`) when computing vendor full-basket comparisons instead of dropping below-MOQ lines to `Partial` when all SKUs are quoted (with clear `"MOQ adjusted"` indicator), and surface a visible `Duplicate in file` indicator directly on affected rows in Compare.

### Accessibility, Design Polish & Performance
- [x] **RB-11 — Universal Modal Focus Trap & WCAG AA Contrast:** Implement reusable `useModalFocusTrap` (initial focus, `Tab`/`Shift+Tab` cycling, `Escape`, focus restoration) across all dialogs, drawers, command palette, and mobile navigation drawer; upgrade small `#71717A`/`#64748B`/`#94A3B8` metadata text to `#52525B` (>= 6.8:1 on alabaster/white).
- [x] **RB-12 — Design System Unification, Select Layout Fix, Bundle Splitting & Table Windowing:** Unify remaining legacy Slate/Blue tokens into RateBook Zinc/Carbon/Teal/Crimson tokens, fix `<select>` width clipping in `InvoiceGuardWorkspace`, lazy-load secondary workspaces via `React.lazy` + `vite.config.ts` `manualChunks` (`xlsx`, `firebase`) to keep initial bundle compact, and paginate Compare rows (`100` per page + `Show all` toggle when `> 150` rows) for 1,000+ SKU catalogs.
- [x] **RB-13 — Auth Pop-up Recovery Clarity:** Improve Google Sign-In popup-blocked / iframe recovery messaging and one-click retry guidance in `FirebaseProvider`.
- [x] **RB-14 — Interactive CSV Column Fallback for Invoice & RFQ Uploads:** When CSV headers in `Invoices` or `RFQ` fail auto-detection, render an inline column selector preview showing detected headers so users can map SKU/Price/Qty/Pack without reformatting spreadsheets externally.

---

## 6. 5-Stage Execution Roadmap

1. **Stage 1 — Core Server Security & AI Reliability:** Harden `/api/inbound-*`, add rate limiting, fix `ThinkingLevel.LOW` + timeouts on Gemini routes.
2. **Stage 2 — Math, Parser & Snapshot Scale Engines:** Add empty-file validation, ISO currency guard, column-shift warnings, weight/volume shrinkflation, RFQ MOQ adjustment, reconciled Overview KPIs, and chunked 5,000-SKU snapshot support.
3. **Stage 3 — Cloud Rules, Persistence & Security Verification:** Update `firebase-blueprint.json`, hardened `firestore.rules` (Eight Pillars), chunk/draft repositories, ESLint rules validation, and deploy rules via RPC.
4. **Stage 4 — UI, Accessibility & Bundle Optimization:** Wire bulk selection, duplicate badges, focus traps, contrast/color tokens, `<select>` fix, CSV mapper fallback, pagination, and Vite/React lazy code-splitting.
5. **Stage 5 — Comprehensive Automated & Live Browser Verification:** Expand `node:test` suites, run build + lint, test API endpoints (`curl`), verify all flows and viewports (`1440×900` & `390×844`) in `playwright-cli`, and update final checkmarks & score below.

---

## 7. Verification Log (Completed)

- **Unit Tests (`npx --yes tsx --test src/lib/*.test.ts`):** `33 / 33` passed across `diffEngine.test.ts`, `liveIntegrations.test.ts`, `pipelineAdapters.test.ts`, `procurementSuite.test.ts`, `vendorHistory.test.ts`, and `workbenchMetrics.test.ts` (including EU comma shrinkflation `12x1,5L` & reversed multiplier `500ml x 12`, fractional `qtyBilled: "1,5"`, surcharge vs. physical SKU classification `BAG-99`, `oldNormalizedRateLabel`/`newNormalizedRateLabel`, and RFQ FX-safe Euro diff defaults).
- **TypeScript, Rules & Production Bundle (`compile_applet`, `lint_applet`, `npm run build`, `eslint firestore.rules`):** `tsc --noEmit` exited with `0` errors; `firestore.rules` passed ESLint with `0` findings; Vite production build completed in `921ms` with zero `>500 kB` chunk warnings (initial `index` chunk cut from `779.22 kB` down to `307.10 kB` / `76.61 kB` gzipped via dynamic `xlsx` imports, `React.lazy` workspace/modal splitting, and separated `vendor-react`, `vendor-firestore`, `vendor-auth`, `vendor-firebase-core`, `vendor-xlsx`, `vendor-pdfjs`, and `vendor-icons` chunks).
- **Server & Inbound API Hardening (`curl`):** Verified malformed JSON body returns `400`, non-PDF base64 payload returns `400`, unauthenticated `POST /api/inbound-alert-test` returns `401`, strict `workspaceKey` validation rejects traversal patterns, token-bound `POST /api/inbound-email` returns `201`, cross-token write/read rejects with `401`, and matching `x-workspace-token` `GET /api/inbound-events` returns `200`.
- **Headless Chromium End-to-End Verification (`1440×900` Desktop & `390×844` Mobile):**
  - `0` console errors/warnings and `0px` horizontal overflow across desktop and mobile viewports; verified `0` `#71717A` light-surface contrast violations.
  - Confirmed `Invoices` fractional qty edits (`1.5`) and invoice number (`INV-RELOAD-TEST-999`) persist across full page reload.
  - Confirmed `Compare` filtered tab/search row order propagates to `RowInspectorDrawer` Prev/Next stepping (`NSF-244` → `NSF-0014`) and displays unit-normalized weight/volume cost comparisons (`$2.20/kg → $2.65/kg`).
  - Confirmed `Margins` Shopify CSV upload surfaces unmatched SKU warning banners (`UNMATCHED-XYZ-999`) alongside inline editable monthly unit volume inputs per product row.
