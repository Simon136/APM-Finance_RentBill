// KeywordSelectorDialog - Vue migration of legacy keyword-selector.js
// Requirements confirmed:
// 1. Use Element Plus el-dialog (dynamically load if missing at app bootstrap)
// 2. Preserve original table / cell class names & structure for styling
// 3. Keep alert() for duplicate / confirm delete, toast for success/fail
// 4. Support setRegion / external control
// 5. Skip openWithPrefill for now
// 6. Enforce global unique keyword
// 7. Real-time search (auto filter as user types)
// 8. Expose full legacy API via window.keywordSelector
import { h, ref, reactive, watch, onMounted, nextTick } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';

// Static configured accounting item options (aligned with other dropdowns)
// NOTE: Table content still comes from API (fullData); this list ONLY drives Add-row select choices.
const ACCOUNTING_ITEM_OPTIONS = [
  '[419100]-[Deposit]',
  '[445660]-[VAT deductible on purchase]',
  '[445664]-[VAT deductible]',
  '[468700]-[TRADE RECEIVABLES]',
  '[480000]-[Prepayment]',
  '[481000]-[Amortize expense]',
  '[485000]-[Accrued rent]',
  '[600000]-[Exclude]',
  '[606110]-[Electricity]',
  '[606111]-[Water]',
  '[613200]-[Local rent]',
  '[614000]-[Service fee (rental expenses)]',
  '[615200]-[property maintenance]',
  '[615500]-[Repair and other maintenance expenses]',
  '[621100]-[Cleaning]',
  '[623000]-[publicity and marketing expenses]',
  '[626100]-[Telephone expenses]',
  '[627500]-[Bank charge]',
  '[635800]-[other taxes]',
  '[707100]-[Sales Discount]'
];

export default {
  name: 'KeywordSelectorDialog',
  props: {
    region: { type: String, required: false, default: 'HK' }
  },
  emits: ['select','added','deleted'],
  setup(props, { emit, expose }) {
    // ----- State -----
    const dialogVisible = ref(false);
    const loading = ref(false);
    const errorMsg = ref('');
    const patching = ref(false);
    const fullData = ref([]); // canonical list
    const searchQuery = ref('');
    const lastSearchQuery = ref('');
    const sortState = reactive({ column: null, order: 'asc' }); // column: 'keyword' | 'accounting'
    const selectedItem = ref(null);
    const addRowVisible = ref(false);
    const newKeyword = ref('');
    const newAccounting = ref('');
    const toast = reactive({ show:false, text:'', type:'info', timer:null });
    const regionRef = ref(props.region || 'HK');

    // Derived reactive lists (computed via functions to keep render-fn style minimal)
    function getTokens() {
      const q = searchQuery.value.trim();
      if (!q) return [];
      return q.toLowerCase().split(/\s+/).filter(Boolean);
    }
    function filteredData() {
      const tokens = getTokens();
      if (!tokens.length) return [...fullData.value];
      return fullData.value.filter(item => {
        const combined = `${(item.keyword||'').toLowerCase()} ${(item.accountingItem||'').toLowerCase()}`;
        return tokens.every(t => combined.includes(t));
      });
    }
    function sortedData(list) {
      if (!sortState.column) return list;
      const dir = sortState.order === 'asc' ? 1 : -1;
      return [...list].sort((a,b) => {
        const av = sortState.column === 'keyword' ? a.keyword : a.accountingItem;
        const bv = sortState.column === 'keyword' ? b.keyword : b.accountingItem;
        const cmp = av.localeCompare(bv, undefined, { sensitivity:'base' });
        return cmp * dir;
      });
    }
    function viewData() { return sortedData(filteredData()); }

    // ----- API Calls -----
    async function loadData() {
      loading.value = true; errorMsg.value='';
      try {
        const url = `${window.ENV_CONFIG.getApiBaseUrl()}/invoice-templates/${regionRef.value}/keyword_list`;
        const resp = await window.ssoAuth.apiCall(url, { method:'GET' });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = await resp.json();
        if (json.template_type !== 'keyword_list' || !json.templates_text) throw new Error('Invalid API response');
        parseTemplatesText(json.templates_text);
        applyExistingSort();
      } catch(e) {
        console.error('[KeywordSelectorDialog] loadData failed', e);
        errorMsg.value = e.message || 'Load failed';
      } finally { loading.value = false; }
    }

    function parseTemplatesText(text) {
      const lines = (text||'').split('\n').filter(l=>l.trim());
      const arr = [];
      for (let i=1;i<lines.length;i++) { // skip header
        const line = lines[i].trim(); if (!line) continue;
        const parts = parseCsvLine(line);
        if (parts.length >= 2) {
          arr.push({ keyword: parts[0].trim(), accountingItem: parts[1].trim().replace(/^"|"$/g,'') });
        }
      }
      fullData.value = arr;
    }
    function parseCsvLine(line) {
      const result=[]; let cur=''; let inQuotes=false;
      for (let ch of line) {
        if (ch==='"') inQuotes=!inQuotes; else if (ch===',' && !inQuotes) { result.push(cur); cur=''; } else cur+=ch;
      }
      result.push(cur); return result;
    }

    // ----- Sorting -----
    function toggleSort(column) {
      if (sortState.column === column) {
        sortState.order = sortState.order === 'asc' ? 'desc' : 'asc';
      } else {
        sortState.column = column; sortState.order = 'asc';
      }
    }
    function applyExistingSort() {
      if (!sortState.column) return; // sorting is applied dynamically in viewData
    }

    // ----- Add / Delete / Patch -----
    function showAddRow() { addRowVisible.value = true; newKeyword.value=''; newAccounting.value=''; nextTick(()=>{ const el=document.getElementById('addKeywordInput'); if (el) el.focus(); }); }
    // Public alias allowing external controlled show (kept separate in case internal logic diverges later)
    function showAddRowPublic(){ showAddRow(); }
    function prefillAndOpen(kw, accountingItem) {
      dialogVisible.value = true;
      showAddRow();
      nextTick(()=>{
        if (kw) newKeyword.value = kw;
        if (accountingItem) {
          // 如果下拉没有该项：允许先填充值（用户可手动改），不强行追加数据集
          newAccounting.value = accountingItem;
        }
        // 聚焦关键词输入框
        try { const el=document.getElementById('addKeywordInput'); if (el) el.focus(); } catch {}
      });
    }
    function hideAddRow() { addRowVisible.value = false; }

    async function submitNewItem() {
      const kw = newKeyword.value.trim();
      const acct = newAccounting.value.trim();
      if (!kw || !acct) { alert('Please fill in both Keyword and Accounting_Item_Number'); return; }
      // duplicate check (case-insensitive)
      if (fullData.value.some(i => (i.keyword||'').toLowerCase() === kw.toLowerCase())) { alert('Keyword already exists'); return; }
      const newItem = { keyword: kw, accountingItem: acct };
      // optimistic
      fullData.value.push(newItem);
      try {
        await submitUpdatedData();
        hideAddRow();
        showToast('Added successfully', 'success');
        emit('added', newItem);
        dispatchDomEvent('keywordSubmitted', { item: newItem });
      } catch(e) {
        // rollback
        const idx = fullData.value.indexOf(newItem); if (idx!==-1) fullData.value.splice(idx,1);
        alert('Failed to submit keyword to server: ' + (e.message||'Error'));
      }
    }

    async function deleteItem(item) {
      if (!item) return;
      const confirmDel = window.confirm('Confirm delete this keyword mapping?');
      if (!confirmDel) return;
      const idxFull = fullData.value.findIndex(i => i.keyword===item.keyword && i.accountingItem===item.accountingItem);
      if (idxFull === -1) return;
      const removed = fullData.value.splice(idxFull, 1)[0];
      try {
        await submitUpdatedData();
        showToast('Deleted successfully', 'success');
        emit('deleted', removed);
      } catch(e) {
        // rollback
        fullData.value.splice(idxFull, 0, removed);
        alert('Delete failed: '+ (e.message||'Error'));
      }
    }

    async function submitUpdatedData() {
      patching.value = true;
      try {
        const csv = convertDataToCSV(fullData.value);
        const url = `${window.ENV_CONFIG.getApiBaseUrl()}/invoice-templates/${regionRef.value}/keyword_list`;
        const resp = await window.ssoAuth.apiCall(url, { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ templates_text: csv }) });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        await resp.json().catch(()=>({}));
      } finally { patching.value = false; }
    }

    function convertDataToCSV(list) {
      if (!list || !list.length) return '';
      let csv = 'keyword,Accounting_Item_Number\n';
      list.forEach(item => {
        csv += `${escapeCsvField(item.keyword)},"${String(item.accountingItem||'').replace(/"/g,'\\"')}"\n`;
      });
      return csv;
    }
    function escapeCsvField(field) {
      if (field==null) return '';
      const s = String(field);
      if (/[",\n\r]/.test(s)) return '"'+ s.replace(/"/g,'""') +'"';
      return s;
    }

    // ----- Selection -----
    function selectRow(item) {
      selectedItem.value = item;
      showToast(`Selected: ${item.keyword}`, 'info');
      emit('select', { keyword: item.keyword, accountingItem: item.accountingItem });
      dispatchDomEvent('keywordSelected', { keyword: item.keyword, accountingItem: item.accountingItem });
      dialogVisible.value = false;
    }

    // ----- Search real-time -----
    watch(searchQuery, (v) => { lastSearchQuery.value = v.trim() ? v.trim() : ''; });

    // ----- Region change -----
    watch(() => props.region, (nv) => { if (nv && nv !== regionRef.value) { regionRef.value = nv; reloadRegion(); } });

    function reloadRegion() {
      selectedItem.value = null; // reset selection
      loadData();
    }

    // ----- Toast -----
    function showToast(text, type='info') {
      toast.text = text; toast.type = type; toast.show = true;
      if (toast.timer) clearTimeout(toast.timer);
      toast.timer = setTimeout(()=> { toast.show=false; }, 2500);
    }

    // ----- Public / Legacy API compatibility -----
    function open() { dialogVisible.value = true; }
    function close() { dialogVisible.value = false; }
    function toggle() { dialogVisible.value = !dialogVisible.value; }
    function getSelectedItem() { return selectedItem.value ? { ...selectedItem.value } : null; }
    function setRegion(r) { if (r && r !== regionRef.value) { regionRef.value = r; reloadRegion(); } }
    function refresh() { loadData(); }
    function clearSelection() { selectedItem.value = null; }
    async function addMapping(keyword, accountingItem, options={}) {
      const { persist=true, toast:toastOpt=false } = options;
      const kw = (keyword||'').trim(); const acct=(accountingItem||'').trim();
      if (!kw || !acct) return { success:false, reason:'validation' };
      if (fullData.value.some(i => (i.keyword||'').toLowerCase() === kw.toLowerCase())) { alert('Keyword already exists'); return { success:false, reason:'duplicate' }; }
      const newItem = { keyword: kw, accountingItem: acct };
      fullData.value.push(newItem);
      try {
        if (persist) await submitUpdatedData();
        if (toastOpt) showToast('Added successfully','success');
        dispatchDomEvent('keywordSubmitted', { item: newItem });
        return { success:true, item:newItem };
      } catch(e) {
        const idx = fullData.value.indexOf(newItem); if (idx!==-1) fullData.value.splice(idx,1);
        return { success:false, reason:'network', error:e };
      }
    }

    function dispatchDomEvent(name, detail) {
      try {
        const root = document.getElementById('keywordSelector');
        if (root) root.dispatchEvent(new CustomEvent(name, { detail }));
      } catch(e){ /* noop */ }
    }

    // Expose for parent refs (Vue) and global assignment
  const apiExpose = { open, close, toggle, getSelectedItem, setRegion, refresh, clearSelection, addMapping, prefillAndOpen, showAddRow: showAddRowPublic };
    expose(apiExpose);

    onMounted(() => {
      loadData();
      // Attach global for legacy external scripts compatibility
      window.keywordSelector = apiExpose;
    });

    // ----- Render Helpers -----
    function renderHeader() {
      const kwIcon = sortState.column==='keyword' ? (sortState.order==='asc'?'▲':'▼') : '▲';
      const acIcon = sortState.column==='accounting' ? (sortState.order==='asc'?'▲':'▼') : '▲';
      return h('div', { class:'keyword-modal-table-header' }, [
        h('div', { class:'keyword-dropdown-column', id:'keywordColumnHeader', onClick:()=>toggleSort('keyword') }, [ h('span', null, 'Keyword'), h('span', { class:'sort-icon'+ (sortState.column==='keyword'?' active':'') }, kwIcon) ]),
        h('div', { class:'keyword-dropdown-column', id:'accountingColumnHeader', onClick:()=>toggleSort('accounting') }, [ h('span', null, 'Accounting Item Number'), h('span', { class:'sort-icon'+ (sortState.column==='accounting'?' active':'') }, acIcon) ]),
        h('div', { class:'keyword-dropdown-column ops-head' }, 'Operations')
      ]);
    }

    function renderAddRow() {
      if (!addRowVisible.value) return null;
      return h('div', { class:'keyword-dropdown-add-row', id:'addRow', style:'display:flex;' }, [
        h('input', { id:'addKeywordInput', class:'add-keyword-input', placeholder:'Enter keyword...', value:newKeyword.value, onInput:e=>newKeyword.value=e.target.value, onKeydown:(e)=>{ if (e.key==='Enter') submitNewItem(); if (e.key==='Escape') hideAddRow(); } }),
        h('select', { id:'addAccountingSelect', class:'add-accounting-select', value:newAccounting.value, onChange:e=>newAccounting.value=e.target.value }, [
          h('option', { value:'' }, 'Select Accounting Item Number'),
          ...ACCOUNTING_ITEM_OPTIONS.map(opt => h('option', { value: opt }, opt))
        ]),
        h('button', { id:'addSubmitBtn', class:'add-submit-btn', disabled: patching.value, onClick: submitNewItem }, patching.value? 'Submitting...' : 'Submit'),
        h('button', { id:'addCancelBtn', class:'add-cancel-btn', disabled: patching.value, onClick: hideAddRow }, 'Cancel')
      ]);
    }

    function renderRows() {
      if (loading.value) return h('div', { class:'keyword-dropdown-loading' }, 'Loading keywords...');
      if (errorMsg.value) return h('div', { class:'keyword-dropdown-error' }, errorMsg.value);
      const data = viewData();
      if (!data.length) {
        return h('div', { class:'keyword-dropdown-loading' }, lastSearchQuery.value ? 'No results. Try another keyword.' : 'No keyword data available');
      }
      return data.map(item => h('div', { class:'keyword-dropdown-row', key:item.keyword+item.accountingItem }, [
        h('div', { class:'keyword-dropdown-cell', onClick:()=>selectRow(item) }, item.keyword),
        h('div', { class:'keyword-dropdown-cell', onClick:()=>selectRow(item) }, item.accountingItem),
        h('div', { class:'keyword-dropdown-cell ops-cell' }, [
          h('button', { class:'delete-btn', disabled: patching.value, onClick:(e)=>{ e.stopPropagation(); deleteItem(item); } }, patching.value? '...' : 'Delete')
        ])
      ]));
    }

    function renderFilterStatus() {
      if (!lastSearchQuery.value) return null;
      const all = fullData.value.length;
      const vis = viewData().length;
      return h('div', { id:'keywordFilterStatus', class:'keyword-filter-status', style:'display:block;' }, `Filtered ${vis} / ${all}`);
    }

    function renderToast() {
      if (!toast.show) return null;
      return h('div', { id:'keywordActionToast', class:'keyword-action-toast '+toast.type, style:'display:block;' }, toast.text);
    }

    function renderDialogContent() {
      return h('div', { class:'keyword-modal-panel' }, [
        renderToast(),
        // Header
        h('div', { class:'keyword-modal-header' }, [
          h('span', { class:'keyword-modal-title' }, 'Keyword Selector'),
          h('div', { class:'keyword-modal-search-group' }, [
            h('input', { id:'keywordSearchInput', class:'keyword-search-input', placeholder:'Search...', value:searchQuery.value, onInput:e=> searchQuery.value = e.target.value }),
            h('button', { id:'keywordSearchBtn', class:'keyword-search-btn', disabled:true, title:'Real-time search enabled' }, 'Search')
          ]),
          h('div', { class:'keyword-modal-actions' }, [
            h('button', { class:'add-btn', id:'addBtn', onClick: ()=> addRowVisible.value ? hideAddRow() : showAddRow() }, addRowVisible.value? 'Hide' : 'Add'),
            h('button', { class:'close-btn', id:'keywordModalClose', onClick: ()=> dialogVisible.value=false, 'aria-label':'Close' }, '×')
          ])
        ]),
        renderFilterStatus(),
        renderAddRow(),
        renderHeader(),
        h('div', { class:'keyword-modal-table-body', id:'keywordDropdownContent' }, renderRows())
      ]);
    }

    function renderRootButton() {
      // NOTE: Component is mounted onto existing #keywordSelector node in HTML; do not duplicate id.
      return h('div', { class:'keyword-selector-container' }, [
        h('div', { class:'keyword-selector-button', id:'keywordButton', tabindex:0, onClick: toggle }, [
          h('span', { id:'keywordButtonText' }, selectedItem.value ? selectedItem.value.keyword : 'Keyword'),
          h('span', { class:'keyword-selector-arrow'+(dialogVisible.value?' open':''), id:'keywordArrow' }, '▼')
        ]),
        // Dialog (Element Plus if available)
        (window.ElementPlus && window.ElementPlus.ElDialog)
          ? h(window.ElementPlus.ElDialog, {
              modelValue: dialogVisible.value,
              'onUpdate:modelValue': v => dialogVisible.value = v,
              width: '840px',
              class: 'keyword-selector-dialog',
              showClose: false,
              closeOnClickModal: false,
              destroyOnClose: false
            }, { default: () => renderDialogContent() })
          : (dialogVisible.value ? h('div', { class:'keyword-dropdown open', style:'display:block;' }, [ renderDialogContent() ]) : null)
      ]);
    }

    return () => renderRootButton();
  }
};
