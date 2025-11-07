import { ref, computed, watch } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { mergeAccountingData, computeAmountComparison } from '../utils/accounting.js';

export function useAccountingMapping(invoiceRef) {
  const rows = ref([]);
  const byUserMeta = ref(null);
  const comparison = ref(null);

  function recompute() {
    if (!invoiceRef.value) {
      rows.value = []; byUserMeta.value = null; comparison.value = null; return;
    }
    const { rows: merged, byUserObj } = mergeAccountingData(invoiceRef.value);
    rows.value = merged;
    byUserMeta.value = byUserObj;
    comparison.value = computeAmountComparison(invoiceRef.value, merged);
  }

  watch(invoiceRef, recompute, { immediate: true, deep: false });

  return { rows, comparison, byUserMeta, recompute };
}
