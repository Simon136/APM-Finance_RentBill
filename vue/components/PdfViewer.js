// Minimal PdfViewer component (render via pdf.js canvas)
import { ref, onMounted, onBeforeUnmount, watch, h, nextTick } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { usePdf } from '../composables/usePdf.js';

export default {
  name: 'PdfViewer',
  props: { 
    invoice: { type: Object, required: true }, 
    scale: { type: Number, default: 1.0 },
    fitSinglePageHeight: { type: Boolean, default: false }, // 动态适配：容器高度适配当前 scale 下单页 A4
    fitHeightExtra: { type: Number, default: 6 } // 额外缓冲，避免因渲染差异出现滚动条
  },
  setup(props) {
  const pdf = usePdf();
  const outerContainerRef = ref(null); // 🆕 外层容器，用于事件监听
  const containerRef = ref(null); // scroll container
  const innerWrapperRef = ref(null); // scaling wrapper
  const appliedFit = ref(false);
  const currentScale = ref(props.scale || 1);
  const targetScale = ref(currentScale.value);
  const panModeToggle = ref(false); // 用户点击手掌按钮后保持抓手模式
  const isDragging = ref(false);
  const dragStart = ref({ x:0, y:0, scrollLeft:0, scrollTop:0 });
  let hiQualityTimer = null;
  const ZOOM_FACTOR = 1.15; // 1 = 乘法 1.15
  const MIN_SCALE = 0.5;
  const MAX_SCALE = 2.5;
  const RERENDER_DEBOUNCE = 200; // 200ms

    async function ensureRenderVisible() {
      for (let i = 0; i < pdf.pages.value.length; i++) {
        if (i < 2) await pdf.renderPage(i); // lazy first 2
      }
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(entries => {
          entries.forEach(async e => {
            if (e.isIntersecting) {
              const idx = Number(e.target.getAttribute('data-page-idx'));
              await pdf.renderPage(idx);
              // Inject canvas into wrapper if not present
              const meta = pdf.pages.value[idx];
              if (meta && meta.canvasEl && !e.target.querySelector('canvas')) {
                e.target.appendChild(meta.canvasEl);
              }
            }
          });
        }, { root: containerRef.value, threshold: 0.05 });
        await nextTick();
        const nodes = containerRef.value?.querySelectorAll('[data-page-idx]') || [];
        nodes.forEach(n => io.observe(n));
      } else {
        for (let i = 2; i < pdf.pages.value.length; i++) {
          await pdf.renderPage(i);
        }
      }
      // After initial render ensure canvases mounted
      pdf.pages.value.forEach((meta, idx) => {
        if (idx < 2 && meta.canvasEl) {
          const wrapper = containerRef.value?.querySelector(`[data-page-idx="${idx}"]`);
          if (wrapper && !wrapper.querySelector('canvas')) {
            wrapper.appendChild(meta.canvasEl);
          }
        }
      });
    }

    async function applySinglePageHeight() {
      if (!props.fitSinglePageHeight) return;
      if (!pdf.pdfDocument.value || !containerRef.value) return;
      try {
        const first = await pdf.pdfDocument.value.getPage(1);
        const vp = first.getViewport({ scale: props.scale });
        // 计算：页面高度 + 上下 padding(4+4) + 首个 wrapper margin-bottom(12) + 额外缓冲
        const target = Math.ceil(vp.height + 8 + 12 + props.fitHeightExtra);
        containerRef.value.style.maxHeight = target + 'px';
        appliedFit.value = true;
      } catch(e){
        console.warn('[PdfViewer] fitSinglePageHeight failed', e);
      }
    }

    async function loadDoc() {
      if (!props.invoice || !props.invoice.file_key_s3) return;
      currentScale.value = props.scale || 1;
      targetScale.value = currentScale.value;
      await pdf.load(props.invoice, currentScale.value);
      // 在渲染可视页之前计算高度，以减少首次 layout 抖动
      await applySinglePageHeight();
      await ensureRenderVisible();
      applyCssPreviewScale();
    }

    onMounted(loadDoc);
    watch(() => props.invoice?.invoice_id, loadDoc);
    // 监听 scale 变化（未来可能通过交互改变）
    watch(() => props.scale, async () => {
      if (!pdf.pdfDocument.value) return;
      currentScale.value = props.scale;
      targetScale.value = props.scale;
      applyCssPreviewScale();
      if (props.fitSinglePageHeight) await applySinglePageHeight();
      scheduleHiQualityRerender();
    });

    function clampScale(val){ return Math.min(MAX_SCALE, Math.max(MIN_SCALE, val)); }

    function applyCssPreviewScale(){
      if (!innerWrapperRef.value) return;
      innerWrapperRef.value.style.transformOrigin = '0 0';
      innerWrapperRef.value.style.transform = `scale(${currentScale.value})`;
    }

    function focusPreservingZoom(factor, evt){
      const container = containerRef.value; if (!container) return;
      const oldScale = currentScale.value;
      let next = clampScale(oldScale * factor);
      if (Math.abs(next - oldScale) < 0.005) return;
      // Compute focal point relative coordinates
      let clientX = evt?.clientX; let clientY = evt?.clientY;
      const rect = container.getBoundingClientRect();
      if (clientX == null) clientX = rect.left + rect.width/2;
      if (clientY == null) clientY = rect.top + 40; // near top center fallback
      const preX = (container.scrollLeft + (clientX - rect.left)) / oldScale;
      const preY = (container.scrollTop + (clientY - rect.top)) / oldScale;
      currentScale.value = next; targetScale.value = next; applyCssPreviewScale();
      // Adjust scroll to keep focal point stable
      container.scrollLeft = preX * next - (clientX - rect.left);
      container.scrollTop  = preY * next - (clientY - rect.top);
      if (props.fitSinglePageHeight) applySinglePageHeight();
      scheduleHiQualityRerender();
    }

    function zoomIn(evt){ focusPreservingZoom(ZOOM_FACTOR, evt); }
    function zoomOut(evt){ focusPreservingZoom(1/ZOOM_FACTOR, evt); }

    function scheduleHiQualityRerender(){
      if (hiQualityTimer) clearTimeout(hiQualityTimer);
      hiQualityTimer = setTimeout(()=> {
        hiQualityTimer = null;
        rerenderVisiblePages();
      }, RERENDER_DEBOUNCE);
    }

    function rerenderVisiblePages(){
      const container = containerRef.value; if (!container) return;
      const viewTop = container.scrollTop;
      const viewBottom = viewTop + container.clientHeight;
      const wrappers = container.querySelectorAll('[data-page-idx]');
      wrappers.forEach(w => {
        const idx = Number(w.getAttribute('data-page-idx'));
        const offsetTop = w.offsetTop * currentScale.value; // scaled visual offset
        const height = w.offsetHeight * currentScale.value;
        if (offsetTop + height >= viewTop - 50 && offsetTop <= viewBottom + 50) {
          pdf.renderPage(idx, { force:true, scale: currentScale.value });
        }
      });
    }

    function handleWheel(e){
      if (!e.ctrlKey) return; // only ctrl+wheel
      e.preventDefault();
      const factor = e.deltaY > 0 ? (1/ZOOM_FACTOR) : ZOOM_FACTOR;
      focusPreservingZoom(factor, e);
    }

    function handleMouseDown(e){
      // 允许始终拖动 (4=都允许) 或在 panModeToggle 激活
      if (e.button !== 0) return;
      const container = containerRef.value; 
      const outerContainer = outerContainerRef.value;
      if (!container || !outerContainer) return;
      
      // 避免在点击按钮区域触发 - 🆕 直接从外层容器引用查找工具栏
      const toolbar = outerContainer.querySelector('.pdf-toolbar');
      if (toolbar && toolbar.contains(e.target)) return;
      isDragging.value = true;
      dragStart.value = { x: e.clientX, y: e.clientY, scrollLeft: container.scrollLeft, scrollTop: container.scrollTop };
      // 🆕 在外层容器设置拖拽光标
      outerContainer.style.cursor = 'grabbing';
      e.preventDefault();
    }

    function handleMouseMove(e){
      if (!isDragging.value) return;
      const container = containerRef.value; if (!container) return;
      const dx = e.clientX - dragStart.value.x;
      const dy = e.clientY - dragStart.value.y;
      container.scrollLeft = dragStart.value.scrollLeft - dx;
      container.scrollTop  = dragStart.value.scrollTop - dy;
    }

    function endDrag(){
      if (!isDragging.value) return;
      isDragging.value = false;
      // 🆕 在外层容器设置光标，覆盖整个PDF查看器区域
      const outerContainer = outerContainerRef.value; 
      if (outerContainer) outerContainer.style.cursor = panModeToggle.value ? 'grab' : 'auto';
    }

    function togglePanMode(){
      panModeToggle.value = !panModeToggle.value;
      // 🆕 在外层容器设置光标
      const outerContainer = outerContainerRef.value; 
      if (!outerContainer) return;
      outerContainer.style.cursor = panModeToggle.value ? (isDragging.value ? 'grabbing' : 'grab') : 'auto';
    }

    onMounted(()=> {
      // 🆕 事件监听器绑定到外层容器，确保覆盖整个PDF查看器区域
      const outerContainer = outerContainerRef.value;
      const innerContainer = containerRef.value;
      if (!outerContainer || !innerContainer) return;
      
      outerContainer.addEventListener('wheel', handleWheel, { passive:false });
      outerContainer.addEventListener('mousedown', handleMouseDown);
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', endDrag);
      // cursor 初始设置在内层容器上
      innerContainer.style.cursor = 'auto';
    });

    onBeforeUnmount(()=> {
      // 🆕 从外层容器移除事件监听器
      const outerContainer = outerContainerRef.value;
      if (outerContainer) {
        outerContainer.removeEventListener('wheel', handleWheel);
        outerContainer.removeEventListener('mousedown', handleMouseDown);
      }
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', endDrag);
      if (hiQualityTimer) clearTimeout(hiQualityTimer);
    });

    function renderToolbar(){
      const Btn = (window.ElementPlus && window.ElementPlus.ElButton) || 'button';
      const IconWrapper = (child) => window.ElementPlus ? h(window.ElementPlus.ElIcon, null, { default: ()=> child }) : child;
      const icons = window.ElementPlusIconsVue || {};
      // Helper to get icon vnode or fallback text
      function getIcon(name, fallbackText){
        if (icons[name]) return IconWrapper(h(icons[name]));
        return h('span', { style:'display:inline-block;font-weight:600;' }, fallbackText);
      }
      // Hand icon: no official “Hand” in Element Plus, supply inline SVG fallback
      function handIcon(){
        if (icons['Pointer']) return IconWrapper(h(icons['Pointer']));
        return h('svg', { width:16, height:16, viewBox:'0 0 24 24', fill:'none', stroke:'#333', 'stroke-width':1.5, 'stroke-linecap':'round', 'stroke-linejoin':'round' }, [
          h('path', { d:'M8 12V5.5a1.5 1.5 0 1 1 3 0V11'}),
          h('path', { d:'M11 11V4.5a1.5 1.5 0 1 1 3 0V11'}),
          h('path', { d:'M14 11V6.5a1.5 1.5 0 1 1 3 0V13'}),
          h('path', { d:'M17 13V9.5a1.5 1.5 0 1 1 3 0V14.8c0 3.5-2.3 6.2-5.7 7.2L11 23l-2.5-6.5'}),
          h('path', { d:'M6 12.5a1.5 1.5 0 0 1 3 0v2.5' })
        ]);
      }
      const commonBtnStyle = 'padding:4px 6px;font-size:12px;min-width:32px;display:inline-flex;align-items:center;justify-content:center;';
      return h('div', { class:'pdf-toolbar', style:'position:absolute;top:8px;right:8px;display:flex;gap:6px;z-index:999;background:rgba(255,255,255,0.95);backdrop-filter:blur(6px);border:1px solid #d0d0d0;padding:4px 8px;border-radius:6px;align-items:center;box-shadow:0 2px 8px rgba(0,0,0,0.2);pointer-events:auto;' }, [
        h(Btn, { title:'缩小 (Ctrl+滚轮 或 点击)', onClick: e=>zoomOut(e), style:`${commonBtnStyle}background:#fff;border:1px solid #ccc;` }, [ getIcon('RemoveFilled','-') ]),
        h(Btn, { title:'放大', onClick: e=>zoomIn(e), style:`${commonBtnStyle}background:#fff;border:1px solid #ccc;` }, [ getIcon('CirclePlusFilled','+') ]),
        h(Btn, { title:'拖拽 / 平移 (切换)', onClick: togglePanMode, style:`${commonBtnStyle}background:${panModeToggle.value?'#e6f4ff':'#fff'};border:1px solid ${panModeToggle.value?'#409eff':'#ccc'};` }, [ handIcon() ]),
        h('span', { style:'font-size:11px;color:#333;margin-left:4px;user-select:none;min-width:46px;text-align:right;font-variant-numeric:tabular-nums;' }, Math.round(currentScale.value*100)+'%')
      ]);
    }

    return () => {
      if (pdf.loading.value) return h('div', { class: 'pdf-loading' }, 'Loading PDF...');
      if (pdf.error.value) return h('div', { class: 'pdf-error' }, 'PDF Error: ' + pdf.error.value.message);
      
      // 🆕 外层容器：工具栏相对于此容器定位，不受PDF缩放影响，事件监听器绑定在此
      // 使用 block 布局并占满父容器，确保与PDF显示框完全同步，无空隙
      return h('div', { ref: outerContainerRef, style: 'position:relative;display:block;width:100%;' }, [
        renderToolbar(), // 👈 工具栏相对于外层容器定位
        h('div', { class: 'pdf-viewer-canvas-container', ref: containerRef, style: 'overflow:auto; max-height:1000px; background:#f5f5f5; padding:4px; user-select:none;' }, [
          h('div', { ref: innerWrapperRef, style:'transition:transform .08s linear; transform-origin:0 0; display:inline-block;' },
            pdf.pages.value.map((p, idx) => {
              return h('div', { key: idx, 'data-page-idx': idx, style: 'margin:0 0 12px 0; box-shadow:0 2px 4px rgba(0,0,0,0.08); background:#fff; display:inline-block; position:relative; min-width:120px; min-height:40px;' }, [
                (!p.rendered) && h('div', { style:'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:12px;color:#666;' }, 'Rendering...')
              ]);
            })
          )
        ])
      ]);
    };
  }
};
