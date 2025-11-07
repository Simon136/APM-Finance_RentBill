// Root Vue app bootstrap (Phase 1)
import { createApp, ref, h, onMounted, computed } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import InvoiceList from './components/InvoiceList.js';
import KeywordSelectorDialog from './components/KeywordSelectorDialog.js';
import StatusFiltersBar from './components/StatusFiltersBar.js';
import { useInvoices } from './composables/useInvoices.js';

const App = {
  name: 'ProofreadApp',
  setup() {
    const { invoices, loading, error, loadFirstPage, streaming, loadedCount } = useInvoices();
    const filters = ref({ region_country: null, year_month: null });
    const selectedStatus = ref('all');

    function readQuery() {
      const params = new URLSearchParams(window.location.search);
      filters.value.region_country = params.get('region_country');
      filters.value.year_month = params.get('year_month');
    }

    async function init() {
      readQuery();
      await ensureAuth();
      await loadFirstPage(filters.value);
    }

    async function ensureAuth() {
      if (window.ssoAuth && window.ssoAuth.requireAuth) {
        const ok = await window.ssoAuth.requireAuth();
        if (!ok) throw new Error('Auth failed or redirected');
      }
    }

    onMounted(init);

    // Status classification (mirrors legacy simplified logic)
    function classify(inv) {
      const hasItemlist = !!inv.llm_itemlist_accounting_mapping_response_by_user;
      const hasStore = !!inv.llm_storecode_response_by_user;
      const hasCustomText = !!inv.llm_customtext_by_user;
      const deleted = (inv.status === 'Deleted' || inv.status === 'deleted');
      const purged = (inv.status === 'Purged' || inv.status === 'purged');
      const duplicated = !!inv.duplicated_file;
      const duplicatedStatus = (inv.status === 'duplicated_file');
      if (deleted || purged || duplicated || duplicatedStatus) return 'delete';
      if ((hasItemlist && hasStore) || hasCustomText) return 'confirm';
      if (!hasItemlist && !hasStore) return 'wait-confirm';
      return 'wait-confirm';
    }

    const filteredInvoices = computed(() => {
      if (selectedStatus.value === 'all') return invoices.value;
      return invoices.value.filter(inv => classify(inv) === selectedStatus.value);
    });

    const statusLabels = { all:'ALL', confirm:'Done Confirm', delete:'Duplicated Or Deleted', 'wait-confirm':'To be Confirmed' };
    const showingLine = computed(() => {
      if (!invoices.value.length) return '';
      const total = invoices.value.length;
      const current = filteredInvoices.value.length;
      const label = statusLabels[selectedStatus.value] || selectedStatus.value;
      return `Showing ${current} / ${total} invoices (filtered by ${label})`;
    });

    // ----- Region / Year dynamic change (Strategy B: no full reload) -----
    const filterSwitching = ref(false); // prevent overlapping reloads (not disabling selects per user preference)

    function updateUrlQueryNoReload(region, yearMonth) {
      try {
        const params = new URLSearchParams(window.location.search);
        params.set('region_country', region);
        params.set('year_month', yearMonth);
        history.replaceState({}, '', '?' + params.toString());
      } catch(e) { console.warn('[Filters] updateUrlQueryNoReload failed', e); }
    }

    function showFilterToast(message, type='success') {
      if (window.ElementPlus && window.ElementPlus.ElMessage) {
        try { window.ElementPlus.ElMessage({ message, type, grouping:true, duration:2200 }); return; } catch(e) { /* fallback */ }
      }
      console.log('[FilterToast]', type.toUpperCase(), message);
    }

    async function handleFilterChange(newRegion, newYearMonth) {
      const prevRegion = filters.value.region_country;
      const prevYear = filters.value.year_month;
      const changed = (newRegion && newRegion !== prevRegion) || (newYearMonth && newYearMonth !== prevYear);
      if (!changed) return;
      if (filterSwitching.value) return; // ignore rapid re-entry
      filterSwitching.value = true;
      const t0 = performance.now();
      try {
        // Cancel background streaming & reset state indicators
        if (typeof cancelStreaming === 'function') cancelStreaming();
        selectedStatus.value = 'all'; // reset status filter per requirement
        filters.value.region_country = newRegion;
        filters.value.year_month = newYearMonth;
        updateUrlQueryNoReload(newRegion, newYearMonth);
        await loadFirstPage(filters.value);
        // Sync keyword selector region
        if (window.keywordSelector && typeof window.keywordSelector.setRegion === 'function') {
          try { window.keywordSelector.setRegion(newRegion); } catch(e){ console.warn('[Filters] keywordSelector.setRegion failed', e); }
        }
        // Smooth scroll to top so user sees new list head
        try { window.scrollTo({ top:0, behavior:'smooth' }); } catch(e) { window.scrollTo(0,0); }
        const dt = (performance.now()-t0).toFixed(0);
        showFilterToast(`Reloaded ${newRegion} / ${newYearMonth} (${dt}ms)`,'success');
      } catch(e) {
        // rollback
        filters.value.region_country = prevRegion;
        filters.value.year_month = prevYear;
        updateUrlQueryNoReload(prevRegion, prevYear);
        showFilterToast(`Failed to reload ${newRegion}/${newYearMonth}: ${e.message || e}`,'error');
        // Attempt to restore selects' visual value
        const regionEl = document.getElementById('region_country');
        const yearEl = document.getElementById('year_month');
        if (regionEl) regionEl.value = prevRegion || 'HK';
        if (yearEl) yearEl.value = prevYear || '';
      } finally {
        filterSwitching.value = false;
      }
    }

    function attachFilterListeners() {
      const regionEl = document.getElementById('region_country');
      const yearEl = document.getElementById('year_month');
      if (regionEl) {
        regionEl.addEventListener('change', () => handleFilterChange(regionEl.value, yearEl ? yearEl.value : filters.value.year_month));
      }
      if (yearEl) {
        yearEl.addEventListener('change', () => handleFilterChange(regionEl ? regionEl.value : filters.value.region_country, yearEl.value));
      }
    }

    // Attach after initial mount
    onMounted(() => { attachFilterListeners(); });

    return () => {
      const children = [];
      // Loading / streaming message logic per spec:
      // - 首批尚未到达: show "Loading first invoices..."
      // - 首批完成且仍在流式: show "Loaded X invoices (loading more...)"
      // - 完全完成: no loading banner
      if (loading.value) {
        if (loadedCount.value === 0) {
          children.push(h('div', { class: 'loading' }, 'Loading first invoices...'));
        } else if (streaming.value) {
          children.push(h('div', { class: 'loading' }, `Loaded ${loadedCount.value} invoices (loading more...)`));
        }
      } else if (streaming.value) {
        // Edge case: first load very fast so loading=false but streaming true
        children.push(h('div', { class: 'loading' }, `Loaded ${loadedCount.value} invoices (loading more...)`));
      }
      if (error.value) {
        children.push(h('div', { class: 'error' }, error.value.message));
      }
      // Status filters bar (Vue component)
      children.push(h(StatusFiltersBar, { invoices: invoices.value, selected: selectedStatus.value, onChange: s => selectedStatus.value = s }));
      if (showingLine.value) children.push(h('div', { class:'status-showing-line', style:'margin:8px 0 12px 4px;font-size:12px;color:#444;' }, showingLine.value));
      if (!error.value) {
        children.push(h(InvoiceList, { invoices: filteredInvoices.value }));
      }
      return h('div', { class: 'vue-app-container' }, children);
    };
  }
};

export function mountProofreadVueApp() {
  const el = document.getElementById('vue-proofread-app');
  if (!el) {
    console.warn('Vue mount element #vue-proofread-app not found');
    return;
  }
  const app = createApp(App);
  // 安装 Element Plus （如果已通过全局脚本加载）
  if (window.ElementPlus) {
    try { app.use(window.ElementPlus); } catch(e){ console.warn('[Vue] ElementPlus use failed', e); }
  } else {
    console.warn('[Vue] ElementPlus global not found when mounting - buttons will fallback');
  }
  app.mount(el);
  // Mount KeywordSelectorDialog to existing legacy placement (#keywordSelector) if present
  try {
    const ksEl = document.getElementById('keywordSelector');
    if (ksEl) {
      const regionSelect = document.getElementById('region_country');
      const region = regionSelect ? regionSelect.value : 'HK';
      const ksApp = createApp({
        render() { return h(KeywordSelectorDialog, { region }); }
      });
      if (window.ElementPlus) { try { ksApp.use(window.ElementPlus); } catch(e){ /* ignore */ } }
      ksApp.mount(ksEl);
      console.log('[Vue] KeywordSelectorDialog mounted at existing placeholder');
    } else {
      console.warn('[Vue] #keywordSelector placeholder not found; keyword dialog not mounted');
    }
  } catch(e) { console.warn('[Vue] Failed mounting KeywordSelectorDialog', e); }
  // Vue Only Mode: 隐藏旧 #main / legacy pdf 区域（如果仍然存在），防止重复滚动/渲染
  try {
    const legacyMain = document.getElementById('main');
    if (legacyMain) { legacyMain.style.display='none'; legacyMain.innerHTML=''; }
    const status = document.getElementById('status');
    if (status) status.textContent='';
    console.log('[VueProofread] Vue-only mode active: legacy main cleared');
  } catch(e){ console.warn('[VueProofread] Cleanup legacy main failed', e); }
}

window.mountProofreadVueApp = mountProofreadVueApp;
