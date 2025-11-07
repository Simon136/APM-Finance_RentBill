// Invoice related API service (Phase 1)
// Keeps exact backend contract; wraps window.ssoAuth.apiCall

const BASE_URL = `${window.ENV_CONFIG.getApiBaseUrl()}/invoices`;

function authFetch(url, options = {}) {
  if (!window.ssoAuth || !window.ssoAuth.apiCall) {
    return Promise.reject(new Error('SSO authentication not initialized'));
  }
  return window.ssoAuth.apiCall(url, options);
}

export async function fetchInvoicesPaginatedAPI({ region_country, year_month, pageSize = 5, lastKey }) {
  const params = new URLSearchParams();
  if (region_country) params.append('region_country', region_country);
  if (year_month) params.append('year_month', year_month);
  if (pageSize) params.append('pageSize', String(pageSize));
  if (lastKey) params.append('lastKey', lastKey);
  const url = `${BASE_URL}?${params.toString()}`;
  const resp = await authFetch(url, { method: 'GET', mode: 'cors' });
  if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
  const result = await resp.json();
  console.log('[发票列表]', result.items);
  if (Array.isArray(result.items)) {
    result.items.forEach((item, idx) => {
      console.log(`[llm_customtext_by_user][${idx}]`, item.llm_customtext_by_user, typeof item.llm_customtext_by_user);
    });
  }
  return result;
}

export async function fetchInvoiceById(invoiceId) {
  const url = `${BASE_URL}/${encodeURIComponent(invoiceId)}`;
  const resp = await authFetch(url, { method: 'GET', headers: { 'Content-Type': 'application/json' } });
  if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
  const invoice = await resp.json();
  console.log('[发票详情]', invoice);
  console.log('[llm_customtext_by_user]', invoice.llm_customtext_by_user, typeof invoice.llm_customtext_by_user);
  return invoice;
}

export async function patchInvoice(invoiceId, payload) {
  const url = `${BASE_URL}/${encodeURIComponent(invoiceId)}`;
  const resp = await authFetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
  return resp.json();
}

export async function patchStatus(invoiceId, statusText) {
  return patchInvoice(invoiceId, { status: statusText });
}

export async function patchStorecode(invoiceId, storecodePayload) {
  return patchInvoice(invoiceId, { llm_storecode_response_by_user: storecodePayload });
}

export async function patchAccountingMapping(invoiceId, mappingPayload) {
  return patchInvoice(invoiceId, { llm_itemlist_accounting_mapping_response_by_user: mappingPayload });
}

// Save custom user-composed output rows (Vendor/Tax/Item/Custom) as a top-level field
export async function patchCustomText(invoiceId, customTextPayload) {
  return patchInvoice(invoiceId, { llm_customtext_by_user: customTextPayload });
}

// Status action helpers (Vue migration meta bar)
export async function redoMapping(invoiceId) {
  return patchStatus(invoiceId, 'Itemlist_completed');
}
export async function redoStorecode(invoiceId) {
  return patchStatus(invoiceId, 'ocr_completed');
}
export async function markDeleted(invoiceId) {
  return patchStatus(invoiceId, 'Deleted');
}
export async function markPurged(invoiceId) {
  try {
    // 先获取当前发票数据来读取原始md5
    const currentInvoice = await fetchInvoiceById(invoiceId);
    const originalMd5 = currentInvoice.md5 || '';
    
    if (!originalMd5) {
      throw new Error('Original MD5 not found or empty, cannot proceed with purge operation');
    }
    
    // 批量更新：status + md5
    return patchInvoice(invoiceId, {
      status: 'Purged',
      md5: `purge-${originalMd5}`
    });
  } catch (error) {
    console.error('[markPurged] Failed to purge invoice:', error);
    throw new Error(`Failed to purge invoice: ${error.message}`);
  }
}
export async function refreshInvoice(invoiceId) {
  return fetchInvoiceById(invoiceId); // simple alias for clarity
}

// Bridge for legacy global usage if needed
window.invoiceApiService = {
  fetchInvoicesPaginatedAPI,
  fetchInvoiceById,
  patchInvoice,
  patchStatus,
  patchStorecode,
  patchAccountingMapping,
  patchCustomText,
  redoMapping,
  redoStorecode,
  markDeleted,
  markPurged,
  refreshInvoice
};
