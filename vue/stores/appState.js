// Global reactive state for progressive SPA migration (Phase 2)
// Lightweight, no external store library.
export const appState = Vue.reactive({
  auth: { user: null, ready: false },
  filters: { region: 'HK', yearMonth: null },
  invoices: { list: [], loading: false, loadedKey: '', error: null },
  keywords: { dict: [], loading: false, region: '', error: null },
  ui: { toasts: [], busy: false },
  voucher: { exporting: false, lastExport: null }
});

function pushToast(msg, type = 'info', duration = 2500) {
  const id = Date.now() + Math.random().toString(16).slice(2);
  appState.ui.toasts.push({ id, msg, type });
  setTimeout(() => {
    const idx = appState.ui.toasts.findIndex(t => t.id === id);
    if (idx >= 0) appState.ui.toasts.splice(idx, 1);
  }, duration);
}

export function setRegionYear(region, yearMonth) {
  const changed = appState.filters.region !== region || appState.filters.yearMonth !== yearMonth;
  appState.filters.region = region;
  appState.filters.yearMonth = yearMonth;
  if (changed) {
    // invalidate invoices and keywords
    appState.invoices.loadedKey = '';
    appState.keywords.region = '';
  }
}

export async function loadInvoices(force = false) {
  const key = appState.filters.region + '|' + appState.filters.yearMonth;
  if (!force && appState.invoices.loadedKey === key) return;
  if (!appState.filters.yearMonth) return;
  appState.invoices.loading = true;
  appState.invoices.error = null;
  try {
    // Placeholder: real fetch will be integrated later.
    // Simulate async load
    await new Promise(r => setTimeout(r, 300));
    appState.invoices.list = [];// will be replaced by API data
    appState.invoices.loadedKey = key;
  } catch (e) {
    appState.invoices.error = e;
    pushToast('Failed to load invoices: ' + (e.message || e), 'error');
  } finally {
    appState.invoices.loading = false;
  }
}

export async function ensureKeywords(region) {
  if (appState.keywords.region === region && appState.keywords.dict.length) return;
  appState.keywords.loading = true;
  appState.keywords.error = null;
  try {
    await new Promise(r => setTimeout(r, 200));
    appState.keywords.dict = [];// placeholder
    appState.keywords.region = region;
  } catch (e) {
    appState.keywords.error = e;
    pushToast('Failed to load keywords: ' + (e.message || e), 'error');
  } finally {
    appState.keywords.loading = false;
  }
}

export function classifyInvoice(inv) {
  // Placeholder classification - integrate with existing status logic later
  return inv.status || 'unknown';
}

export function addToast(msg, type='info') { pushToast(msg, type); }
