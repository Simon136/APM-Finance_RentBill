// PDF service with direct pdf.js integration (Phase 1 - active pdf.js rendering mode)
// Provides: resolve URL (reusing existing logic) + load via pdf.js + simple cache

const PDF_CACHE = new Map(); // key -> { pdfDocument, expiresAt }
const URL_CACHE = new Map(); // key -> { url, expiresAt }
const URL_TTL_MS = 60 * 60 * 1000; // 1h

function ensurePdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.11.338/pdf.min.js';
    script.onload = () => {
      if (!window.pdfjsLib) return reject(new Error('pdfjsLib not available after load'));
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.11.338/pdf.worker.min.js';
      resolve(window.pdfjsLib);
    };
    script.onerror = () => reject(new Error('Failed to load pdf.js library'));
    document.head.appendChild(script);
  });
}

function extractFromFileKey(file_key_s3) {
  // Expect format: ai-finance-rental/{region}/{yyyymm}/rest/of/name.pdf (name may contain subfolders theoretically)
  if (!file_key_s3) return null;
  const parts = file_key_s3.split('/');
  if (parts.length < 4 || parts[0] !== 'ai-finance-rental') return null;
  const region = parts[1];
  const yearMonth = parts[2];
  const filename = parts.slice(3).join('/');
  const hasPdfExt = /\.pdf$/i.test(filename);
  const pdfName = hasPdfExt ? filename.replace(/\.pdf$/i, '') : filename; // legacy no-ext form
  // Expose full original filename (with extension) so caller can preserve exact casing
  return { region, yearMonth, pdfName, fullFilename: filename };
}

async function resolvePdfUrl(invoice) {
  const meta = extractFromFileKey(invoice.file_key_s3);
  if (!meta) throw new Error('Invalid file_key_s3 format');
  // Use full filename (with extension & original casing) for request; cache key normalized to lowercase to avoid duplicates
  const key = `${meta.region}/${meta.yearMonth}/${meta.fullFilename.toLowerCase()}`;
  const cached = URL_CACHE.get(key);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.url;

  // Reuse legacy pdfManager if exists for consistency
  if (window.pdfManager && typeof window.pdfManager.getPDFUrl === 'function') {
    const url = await window.pdfManager.getPDFUrl(invoice);
    URL_CACHE.set(key, { url, expiresAt: now + URL_TTL_MS });
    return url;
  }

  // Fallback manual fetch (mirror legacy path) - use environment config
  const apiBase = window.ENV_CONFIG.getApiBaseUrl();
  const requestUrl = `${apiBase}/pdf-url/${meta.region}/${meta.yearMonth}/${encodeURIComponent(meta.fullFilename)}`;
  console.log('[PDF Service] Requesting PDF URL:', requestUrl);
  const resp = await window.ssoAuth.apiCall(requestUrl, { method: 'GET' });
  if (!resp.ok) throw new Error(`HTTP error ${resp.status}`);
  const data = await resp.json();
  if (!data.url) throw new Error('No URL in pdf api response');
  URL_CACHE.set(key, { url: data.url, expiresAt: now + URL_TTL_MS });
  return data.url;
}

async function loadPdfDocument(invoice) {
  const meta = extractFromFileKey(invoice.file_key_s3);
  if (!meta) throw new Error('Invalid file_key_s3 format');
  const cacheKey = invoice.invoice_id;
  const cached = PDF_CACHE.get(cacheKey);
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.pdfDocument;

  const pdfjsLib = await ensurePdfJs();
  const url = await resolvePdfUrl(invoice);
  console.log('[PDF Service] Loading PDF document from:', url);
  const loadingTask = pdfjsLib.getDocument({
    url,
    cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.11.338/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.11.338/standard_fonts/'
  });
  const pdfDocument = await loadingTask.promise;
  PDF_CACHE.set(cacheKey, { pdfDocument, expiresAt: now + URL_TTL_MS });
  return pdfDocument;
}

function cleanupExpired() {
  const now = Date.now();
  for (const [k, v] of PDF_CACHE.entries()) {
    if (v.expiresAt <= now) {
      try { v.pdfDocument.destroy(); } catch(e){}
      PDF_CACHE.delete(k);
    }
  }
  for (const [k, v] of URL_CACHE.entries()) {
    if (v.expiresAt <= now) URL_CACHE.delete(k);
  }
}
setInterval(cleanupExpired, 5 * 60 * 1000);

export const pdfService = {
  ensurePdfJs,
  resolvePdfUrl,
  loadPdfDocument,
};

window.pdfService = pdfService;
