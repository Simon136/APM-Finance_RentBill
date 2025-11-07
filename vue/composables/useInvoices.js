// useInvoices composable - Phase 1
// Responsible for: first page load, background load (mirrors legacy), status filter integration (later), expose reactive state

import { reactive, ref, computed } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { fetchInvoicesPaginatedAPI, fetchInvoiceById, patchStorecode, patchAccountingMapping, patchStatus } from '../services/api-invoices.js';

export function useInvoices() {
  const invoices = ref([]); // master list
  const loading = ref(false);            // first page loading
  const error = ref(null);
  const lastKey = ref(null);             // pagination cursor
  const allLoaded = ref(false);          // no more data
  const streaming = ref(false);          // background streaming in progress
  const backgroundLoading = ref(false);  // legacy compatibility (mirror streaming)
  const streamVersion = ref(0);          // increments to invalidate old loops
  const loadedCount = computed(() => invoices.value.length);

  // Cancel any ongoing streaming loop
  function cancelStreaming() {
    streamVersion.value += 1; // invalidate current loop
    streaming.value = false;
    backgroundLoading.value = false;
  }

  async function loadFirstPage(filters) {
    // Abort previous streaming cycle (if any) and reset state
    cancelStreaming();
    loading.value = true; error.value = null; invoices.value = []; lastKey.value = null; allLoaded.value = false;
    try {
      const data = await fetchInvoicesPaginatedAPI({ ...filters, pageSize: 5 });
      const firstItems = data.items || [];
      invoices.value = firstItems;
      window.allInvoices = invoices.value; // legacy sync
      // Derive hasMore from lastKey if not provided (Option 1-A)
      const hasMore = (data.hasMore != null) ? data.hasMore : !!data.lastKey;
      lastKey.value = data.lastKey || null;
      allLoaded.value = !hasMore;
      if (hasMore) startStreaming(filters); // launch background streaming
    } catch (e) {
      error.value = e;
    } finally {
      loading.value = false;
    }
  }

  // Start streaming remaining pages in background (pageSize fixed to 10 as per user choice)
  async function startStreaming(filters) {
    if (streaming.value || allLoaded.value) return; // already running or nothing to do
    const version = ++streamVersion.value; // mark new loop
    streaming.value = true;
    backgroundLoading.value = true; // legacy flag
    try {
      while (lastKey.value && !allLoaded.value && version === streamVersion.value) {
        const data = await fetchInvoicesPaginatedAPI({ ...filters, pageSize: 10, lastKey: lastKey.value });
        const batchItems = data.items || [];
        const hasMore = (data.hasMore != null) ? data.hasMore : !!data.lastKey;
        if (batchItems.length) {
          invoices.value.push(...batchItems);
          window.allInvoices = invoices.value; // keep legacy mirror updated
        }
        lastKey.value = data.lastKey || null;
        allLoaded.value = !hasMore;
        // small delay to yield event loop & smooth UI
        await new Promise(r => setTimeout(r, 100));
      }
    } catch (e) {
      console.error('[useInvoices][streaming]', e);
    } finally {
      // Only clear flags if this loop still current
      if (version === streamVersion.value) {
        streaming.value = false;
        backgroundLoading.value = false;
      }
    }
  }

  // Backwards compatibility method name (maps to new streaming logic)
  async function loadBackground(filters) { return startStreaming(filters); }

  async function refreshInvoice(invoiceId) {
    try {
      const updated = await fetchInvoiceById(invoiceId);
      const idx = invoices.value.findIndex(i => i.invoice_id === invoiceId);
      if (idx !== -1) invoices.value[idx] = updated; else invoices.value.unshift(updated);
      window.allInvoices = invoices.value;
      return updated;
    } catch (e) {
      console.error('[useInvoices][refreshInvoice]', e);
      throw e;
    }
  }

  return {
    invoices,
    loading,
    error,
    allLoaded,
    streaming,
    backgroundLoading, // legacy alias
    loadedCount,
    loadFirstPage,
    startStreaming,
    loadBackground, // compatibility
    cancelStreaming,
    refreshInvoice,
    // patch helpers (used by actions later)
    patchStorecode: (id, payload) => patchStorecode(id, payload),
    patchAccountingMapping: (id, payload) => patchAccountingMapping(id, payload),
    patchStatus: (id, statusText) => patchStatus(id, statusText),
  };
}

window.useInvoices = useInvoices; // legacy access if needed
