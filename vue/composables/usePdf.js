// usePdf composable - integrates pdfService + simple page rendering
import { ref } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { pdfService } from '../services/pdf-service.js';

export function usePdf() {
  const loading = ref(false);
  const error = ref(null);
  const pages = ref([]); // { num, viewport, canvasEl }
  const pdfDocument = ref(null);

  async function load(invoice, scale = 1.0) {
    loading.value = true; error.value = null; pages.value = []; pdfDocument.value = null;
    try {
      const doc = await pdfService.loadPdfDocument(invoice);
      pdfDocument.value = doc;
      const total = doc.numPages;
      for (let i = 1; i <= total; i++) {
        pages.value.push({ num: i, rendered: false, canvasEl: null, scale });
      }
    } catch (e) {
      error.value = e;
      console.error('[usePdf] load error', e);
    } finally {
      loading.value = false;
    }
  }

  /**
   * Render a page if not yet rendered or force is true.
   * @param {number} index - zero-based index of page
   * @param {object} opts - { force?:boolean, scale?:number }
   */
  async function renderPage(index, opts = {}) {
    const { force = false, scale = null } = opts;
    const pageMeta = pages.value[index];
    if (!pageMeta || !pdfDocument.value) return;
    if (scale !== null && scale > 0) {
      pageMeta.scale = scale;
      if (pageMeta.rendered) {
        // force re-render if scale changed substantially
        if (Math.abs(scale - pageMeta.scale) > 0.01) pageMeta.rendered = false;
      }
    }
    if (pageMeta.rendered && !force) return;
    const page = await pdfDocument.value.getPage(pageMeta.num);
    const viewport = page.getViewport({ scale: pageMeta.scale });
    if (!pageMeta.canvasEl) {
      const canvas = document.createElement('canvas');
      pageMeta.canvasEl = canvas;
    }
    const canvas = pageMeta.canvasEl;
    const context = canvas.getContext('2d');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: context, viewport }).promise;
    pageMeta.rendered = true;
  }

  return { loading, error, pages, pdfDocument, load, renderPage };
}

window.usePdf = usePdf;
