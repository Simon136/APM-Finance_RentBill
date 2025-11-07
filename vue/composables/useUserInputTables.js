// Vue composable for user input tables (Enhanced Phase)
// Builds unified user page rows: Vendor total row, optional Tax row, per-item mapping rows, plus user-added custom rows.
// Confirmed business rules (2025-09-30):
//  A. Item row amount uses ONLY AI amount (ignore user override amount in mapping).
//  B. Vendor row amount keeps existing storecode total (no dynamic sum recompute on item edits).
//  C. Recompute vendor total on item change is void (vendor amount static unless user edits that row directly).
//  D. System rows (vendor, tax) editable fields limited to amount / description / description2.
//  E. Item row Account No. editable via dropdown (same options list as AccountingMappingTable), stored as digits only.
//  Other: Account Type locked (Vendor row='Vendor'; tax + item rows='G/L Account').

import { reactive } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { patchCustomText } from '../services/api-invoices.js';
import { buildAccountingOptions } from '../utils/accounting.js';

// Keep in sync with AccountingMappingTable ACCOUNTING_DROPDOWN_OPTIONS (subset used for item account selection)
const ACCOUNTING_DROPDOWN_OPTIONS = [
  '',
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

// ...existing code...

// Internal reactive maps
const state = reactive({
  tables: new Map(),        // invoiceId -> reactive([]) (array of row objects)
  counters: new Map(),      // invoiceId -> next incremental id
});

function ensureArray(invoiceId) {
  if (!state.tables.has(invoiceId)) {
    const arr = reactive([]);
    state.tables.set(invoiceId, arr);
  }
  return state.tables.get(invoiceId);
}

function nextId(invoiceId) {
  const current = state.counters.get(invoiceId) || 1;
  state.counters.set(invoiceId, current + 1);
  return current;
}

function parseStoreCodes(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  if (typeof obj !== 'object' || obj === null) return null;
  return obj;
}

function getField(storeCodes, fieldName) {
  if (!storeCodes) return '';
  const field = storeCodes[fieldName];
  if (!field) return '';
  const userValue = field.value_by_user;
  const aiValue = field.value;
  return userValue || aiValue || '';
}

function extractDigitsFromBracket(str) {
  if (!str || typeof str !== 'string') return '';
  const m = str.match(/\[(\d{3,})\]/);
  return m ? m[1] : '';
}

function buildAllRows(invoice) {
  const rows = [];
  const storeCodes = parseStoreCodes(invoice.llm_storecode_response_v2);
  const documentNo = invoice.voucher_filename || invoice.invoice_id || '';
  const storeCode = getField(storeCodes, 'Store Code');
  const externalDocumentNo = getField(storeCodes, 'External Document No.');
  const sourceNo = getField(storeCodes, 'Source No.');
  const taxRaw = getField(storeCodes, 'InvoiceTotalTaxAmount');
  const taxAmount = taxRaw ? parseFloat(taxRaw) : 0;
  const totalPost = getField(storeCodes, 'InvoiceTotalAmount(Post-tax)');
  const totalNormal = getField(storeCodes, 'InvoiceTotalAmount');
  const vendorTotal = totalPost || totalNormal || '';
  const invoiceDate = getField(storeCodes, 'InvoiceDate') || invoice.invoice_date || '';
  let yyyymm = '';
  if (invoiceDate) {
    const d = new Date(invoiceDate);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth()+1).padStart(2,'0');
      yyyymm = `${y}${m}`;
    }
  }

  // Vendor row (always first if present total)
  if (vendorTotal) {
    rows.push({
      id: 0,
      rowType: 'vendor',
      isSystemGenerated: true,
      documentNo,
      accountType: 'Vendor',
      accountNo: sourceNo || '',
      description: 'Vendor Total',
      description2: '',
      amount: String(vendorTotal),
      storeCode,
      externalDocumentNo,
      __editing: false
    });
  }

  // Tax row (appear after vendor if non-zero)
  if (!Number.isNaN(taxAmount) && taxAmount !== 0) {
    rows.push({
      id: 0,
      rowType: 'tax',
      isSystemGenerated: true,
      documentNo,
      accountType: 'G/L Account',
      accountNo: '445660',
      description: yyyymm ? `Invoice ${yyyymm} TOTAL GST` : 'Invoice TOTAL GST',
      description2: '',
      amount: String(taxAmount),
      storeCode,
      externalDocumentNo,
      __editing: false
    });
  }

  // Item rows from accounting mapping (invoice.__accountingRowsForCmp OR by_user content)
  let mappingSource = Array.isArray(invoice.__accountingRowsForCmp) ? invoice.__accountingRowsForCmp : [];
  if (!mappingSource.length) {
    // fallback parse by_user json if exists
    try {
      const raw = invoice.llm_itemlist_accounting_mapping_response_by_user;
      if (raw) {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (obj && Array.isArray(obj.content)) {
          mappingSource = obj.content.map(c => c.llm_response_by_user || {});
        }
      }
    } catch {}
  }

  mappingSource.forEach((r, idx) => {
    // Each merged row may have structure: { ..., llm_response_by_user: { ...fields } }
    // Fallback snapshot path (by_user only) already supplies a flat lr object.
    const lr = r && r.llm_response_by_user ? r.llm_response_by_user : r || {};
    const aiAmount = lr.InvoiceItemAmount || lr['InvoiceItemAmount(Pre-tax)'] || r.InvoiceItemAmount || r['InvoiceItemAmount(Pre-tax)'] || '';
    const ocr = lr['Original OCR text line'] || r['Original OCR text line'] || '';
    const codeUserFull = lr['accounting.Accounting_Item_No.(User)'];
    const codeAiFull = lr['accounting.Accounting_Item_No.'] || r['accounting.Accounting_Item_No.'];
    const picked = codeUserFull || codeAiFull || '';
    const accountDigits = extractDigitsFromBracket(picked);
    let finalDigits = accountDigits;
    // 如果还没有 digits，尝试根据 AI coding/semantic 推断
    if (!finalDigits) {
      try {
        const primary = r['InvoiceItemName.mapping.by.coding'] || (r.llm_response && r.llm_response['InvoiceItemName.mapping.by.coding']);
        const semantic = r['InvoiceItemName.mapping.by.semantic'] || (r.llm_response && r.llm_response['InvoiceItemName.mapping.by.semantic']);
        if (primary || semantic) {
          const { options, selectedIndex } = buildAccountingOptions(primary || '', semantic || '');
          const sel = options && options[selectedIndex];
            const base = sel && sel.displayBase;
            if (base) {
              const d2 = extractDigitsFromBracket(base);
              if (d2) finalDigits = d2;
            }
          if (!finalDigits) {
            console.log('[USER_INPUT_ACCOUNT][derive-empty]', {
              idx,
              InvoiceItemIndex: r.InvoiceItemIndex || (lr && lr.InvoiceItemIndex),
              primary,
              semantic,
              options: (options||[]).map(o=>o.displayBase),
              selectedIndex,
              pickedBase: sel && sel.displayBase,
              pickedFull: sel && sel.displayFull
            });
          }
        }
      } catch(e) {
        console.warn('[USER_INPUT_ACCOUNT][derive-error]', idx, e);
      }
    } else {
      // 有 user/ai 字段但我们解析到了 digits，仍可输出调试（可按需注释）
      // console.log('[USER_INPUT_ACCOUNT][direct]', idx, accountDigits, picked);
    }
    rows.push({
      id: 0,
      rowType: 'item',
      isSystemGenerated: false,
      documentNo,
      accountType: 'G/L Account',
      accountNo: finalDigits,
      description: ocr || '',
      description2: '',
      amount: aiAmount ? String(aiAmount) : '',
      storeCode,
      externalDocumentNo,
      mappingRefIndex: idx,
      __editing: false
    });
  });

  return rows;
}

// Hydrate from llm_customtext_by_user when present (no auto-append new AI items per P0)
function hydrateFromCustomText(invoice) {
  try {
    const raw = invoice.llm_customtext_by_user;
    console.log('[CUSTOMTEXT_HYDRATE][raw]', raw);
    if (!raw) {
      console.log('[CUSTOMTEXT_HYDRATE] llm_customtext_by_user is missing');
      return null;
    }
    let obj;
    if (typeof raw === 'string') {
      try {
        obj = JSON.parse(raw);
        console.log('[CUSTOMTEXT_HYDRATE][parsed]', obj);
      } catch (e) {
        console.warn('[CUSTOMTEXT_HYDRATE] JSON.parse failed', e, raw);
        return null;
      }
    } else {
      obj = raw;
      console.log('[CUSTOMTEXT_HYDRATE][object]', obj);
    }
    if (!obj || !Array.isArray(obj.content) || obj.content.length === 0) {
      console.log('[CUSTOMTEXT_HYDRATE] content missing or empty', obj && obj.content);
      return null;
    }
    const documentNo = obj.Document_No || invoice.voucher_filename || invoice.invoice_id || '';
    const storeCode = obj.Store_Code || '';
    const externalDocumentNo = obj.External_Document_No || '';
    const out = [];
    obj.content.forEach((entry, idx) => {
      const lr = entry && entry.llm_response_by_user || {};
      const rowType = lr.Row_Type || 'item';
      const isSystem = rowType === 'vendor' || rowType === 'tax';
      out.push({
        id: 0,
        rowType,
        isSystemGenerated: isSystem,
        documentNo,
        accountType: lr.Account_Type || (rowType==='vendor' ? 'Vendor' : 'G/L Account'),
        accountNo: lr.Account_No || '',
        description: lr.Description || '',
        description2: lr.Description2 || '',
        amount: lr.Amount || '',
        storeCode,
        externalDocumentNo,
        mappingRefIndex: undefined,
        __editing: false
      });
      console.log('[CUSTOMTEXT_HYDRATE][row]', idx, out[out.length-1]);
    });
    console.log('[CUSTOMTEXT_HYDRATE] hydrated rows', out);
    return out;
  } catch(e) {
    console.warn('[CUSTOMTEXT_HYDRATE] failed', e);
    return null;
  }
}

function initFromInvoice(invoice, { force = false } = {}) {
  if (!invoice || !invoice.invoice_id) return;
  const invoiceId = invoice.invoice_id;
  const arr = ensureArray(invoiceId);
  if (!force && arr.length > 0) return; // already built

  // keep any existing user-added custom rows if force rebuild
  const custom = force ? arr.filter(r => r.rowType === 'custom') : [];
  arr.splice(0, arr.length); // clear

  // Always prefer hydrate from llm_customtext_by_user if present and non-empty
  let customRows = hydrateFromCustomText(invoice);
  if (customRows && customRows.length > 0) {
    customRows.forEach(r => { r.id = nextId(invoiceId); arr.push(r); });
    custom.forEach(r => { r.id = nextId(invoiceId); arr.push(r); });
    console.log('[CUSTOMTEXT_HYDRATE] loaded', customRows.length, 'rows');
  } else {
    const built = buildAllRows(invoice);
    built.forEach(r => { r.id = nextId(invoiceId); arr.push(r); });
    custom.forEach(r => { r.id = nextId(invoiceId); arr.push(r); });
    console.log('[CUSTOMTEXT_HYDRATE] fallback to buildAllRows');
  }
}

function getRows(invoiceId) {
  return ensureArray(invoiceId);
}

function addRow(invoiceId) {
  const arr = ensureArray(invoiceId);
  const base = arr.length > 0 ? arr[0] : {};
  const row = {
    id: nextId(invoiceId),
    documentNo: base.documentNo || '',
    accountType: 'G/L Account', // custom row treated like item
    accountNo: '',
    description: '',
    description2: '',
    amount: '',
    storeCode: base.storeCode || '',
    externalDocumentNo: base.externalDocumentNo || '',
    isSystemGenerated: false,
    rowType: 'custom',
    __editing: true
  };
  arr.push(row);
  return row.id;
}

function editRow(invoiceId, rowId) {
  const arr = ensureArray(invoiceId);
  const row = arr.find(r => r.id === rowId);
  if (!row) return;
  // System rows permitted to edit (limited fields handled at UI layer)
  row.__editing = true;
}

function saveRow(invoiceId, rowId, patch) {
  const arr = ensureArray(invoiceId);
  const row = arr.find(r => r.id === rowId);
  if (!row) return;
  Object.assign(row, patch);
  row.__editing = false;
}

function deleteRow(invoiceId, rowId) {
  const arr = ensureArray(invoiceId);
  const idx = arr.findIndex(r => r.id === rowId && !r.isSystemGenerated && (r.rowType === 'item' || r.rowType === 'custom'));
  if (idx !== -1) arr.splice(idx, 1);
}

function cancelEdit(invoiceId, rowId, { isNew = false } = {}) {
  const arr = ensureArray(invoiceId);
  const idx = arr.findIndex(r => r.id === rowId);
  if (idx === -1) return;
  if (isNew && arr[idx].amount === '' && arr[idx].description === '' && arr[idx].description2 === '') {
    // drop empty new row
    arr.splice(idx, 1);
  } else {
    arr[idx].__editing = false;
  }
}

function analyze(invoiceId) {
  const arr = ensureArray(invoiceId);
  const stats = {
    total: arr.length,
    tax: arr.filter(r => r.rowType === 'tax').length,
    vendor: arr.filter(r => r.rowType === 'vendor').length,
    normal: arr.filter(r => r.rowType === 'normal').length,
    systemGenerated: arr.filter(r => r.isSystemGenerated).length,
    userRows: arr.filter(r => !r.isSystemGenerated).length
  };
  console.log('[USER_INPUT_DEBUG] analyze', invoiceId, stats);
  return stats;
}

// Attach console debug helpers (Plan A only)
if (typeof window !== 'undefined') {
  if (!window.__userInputDebug) {
    window.__userInputDebug = {
      exportAll: () => {
        const obj = {};
        state.tables.forEach((rows, id) => { obj[id] = rows.map(r => ({ ...r })); });
        console.log('[USER_INPUT_DEBUG] exportAll', obj);
        return obj;
      },
      analyze
    };
    console.log('[USER_INPUT_DEBUG] helpers attached: window.__userInputDebug');
  }
}

export function useUserInputTables() {
  async function saveCustomText(invoice) {
    const invoiceId = invoice?.invoice_id;
    if (!invoiceId) throw new Error('Missing invoice_id');
    const rows = getRows(invoiceId);
    // Build top-level fields per B: Document_No/Store_Code/External_Document_No
    const topVendor = rows.find(r => r.rowType==='vendor');
    const payload = {
      User_Name: (window.ssoAuth && window.ssoAuth.getUserDisplayName && window.ssoAuth.getUserDisplayName()) || 'user',
      confirmed_at: new Date().toISOString(),
      Document_No: (topVendor && topVendor.documentNo) || invoice.voucher_filename || invoice.invoice_id || '',
      Store_Code: (topVendor && topVendor.storeCode) || (function(){
        try {
          const ai = parseStoreCodes(invoice.llm_storecode_response_v2);
          const v = ai && ai['Store Code'] && (ai['Store Code'].value || ai['Store Code'].value_by_user);
          return v || '';
        } catch { return ''; }
      })(),
      External_Document_No: (topVendor && topVendor.externalDocumentNo) || (function(){
        try {
          const ai = parseStoreCodes(invoice.llm_storecode_response_v2);
          const v = ai && ai['External Document No.'] && (ai['External Document No.'].value || ai['External Document No.'].value_by_user);
          return v || '';
        } catch { return ''; }
      })(),
      content: rows.map(r => ({
        llm_response_by_user: {
          Row_Type: r.rowType,
          Account_Type: r.accountType,
          Account_No: r.accountNo || '',
          Description: r.description || '',
          Description2: r.description2 || '',
          Amount: r.amount || ''
        }
      }))
    };
    console.log('[CUSTOMTEXT_BUILD]', payload);
    const updated = await patchCustomText(invoiceId, payload);
    // Replace invoice field and emit events for UI refresh
    try { invoice.llm_customtext_by_user = updated.llm_customtext_by_user || payload; } catch {}
    try {
      const evt = new CustomEvent('customtext-saved', { detail: { invoice_id: invoiceId, count: rows.length, ts: Date.now() } });
      window.dispatchEvent(evt);
    } catch {}
    return updated;
  }
  return {
    getRows,
    initFromInvoice,
    addRow,
    editRow,
    saveRow,
    deleteRow,
    cancelEdit,
    analyze,
    saveCustomText
  };
}
