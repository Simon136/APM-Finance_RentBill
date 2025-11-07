# Proofread Page Vue Migration (Phase 1)

## Scope
Phase 1 introduces a Vue mount inside existing `proofread.html` without altering backend contracts or global auth / PDF URL logic. Only the invoice list (PDF + placeholder tables) is rendered by Vue; storecode + accounting tables stay legacy until Phase 2.

## Key Decisions
- Keep API payloads 100% unchanged.
- Immediate adoption of pdf.js canvas rendering (with lazy rendering of pages beyond first two).
- Pagination logic reimplemented in `useInvoices` mirroring legacy timing & background loading.
- Bridge (`legacyBridge.js`) keeps `window.allInvoices` synchronized; old scripts reading it will continue to work.
- Auth still handled by `window.ssoAuth.requireAuth()`.

## Directory Added
```
vue/
  services/ (api-invoices.js, pdf-service.js)
  composables/ (useInvoices.js, usePdf.js)
  components/ (PdfViewer.js, InvoiceList.js)
  app.js
  legacyBridge.js
```

## Component Responsibilities
| Component | Responsibility |
|-----------|----------------|
| App | Bootstraps auth + first page load, renders main area |
| InvoiceList | Iterates invoices, mounts PdfViewer + placeholder for tables |
| PdfViewer | Loads PDF via pdf.js, lazy renders pages, basic error UI |

## Composables
| File | Responsibility |
|------|----------------|
| useInvoices.js | Fetch first batch, background load, refresh invoice |
| usePdf.js | Manage pdf.js document + page canvas rendering |

## Services
| File | Responsibility |
|------|----------------|
| api-invoices.js | GET/PATCH invoice wrapper around legacy API_URL + ssoAuth |
| pdf-service.js | Resolve PDF URL (reuse legacy pdfManager if present) + pdf.js loading |

## Phase 1 Out of Scope (will be Phase 2)
- Storecode table Vue-ification and confirm/edit flows.
- Accounting mapping editable table.
- Status filter reactive rewrite.
- Keyword selector migration.
- Timer manager integration (still legacy for now).

## PDF Handling Enhancements
- Dynamic load of pdf.js library if absent.
- Caching of pdf documents & URLs (1 hour TTL).
- Lazy render pages (first 2 eager, rest IntersectionObserver).
- Graceful fallback + error surface.

## Rollback Plan
Remove `<script type="module" src="vue/app.js">` and `<div id="vue-proofread-app">`; legacy rendering resumes.

## Next Steps (Phase 2 Targets)
1. Replace storecode/user rows with reactive component.
2. Introduce status filter component binding to computed invoices subset.
3. Add action buttons (Confirmed / Re-do / Deleted) in Vue.
4. Migrate accounting mapping table & row-level editing.
5. Integrate timer manager and remove DOM scraping.
6. Keyword selector port + unify API service layer.

## Testing Checklist
- Auth success -> invoices load (5 initial, rest background).
- PDFs show (first pages quickly, others on scroll).
- Network error -> visible message in PDF area.
- Refresh page with existing query params still loads.

## Known Temporary Limitations
- Action buttons not present in Vue area yet.
- Tables placeholder only.
- Old summary/status counts still rely on legacy HTML (if any are outside mount zone).

## Metrics to Monitor
- Initial load time vs legacy.
- Memory footprint after loading 20+ invoices (ensure cache eviction works later if needed).
- PDF error frequency + retry success rate (Phase 2 add telemetry hooks).
