import { h, ref, computed } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { computeAmountComparison } from '../utils/accounting.js';
import { redoMapping, redoStorecode, markDeleted, markPurged, refreshInvoice, patchStorecode } from '../services/api-invoices.js';
import { generateVoucherTablePreview } from '../utils/voucher-preview.js';
import { convertDocumentNoByVoucherType } from '../utils/document-converter.js';

export default {
  name: 'InvoiceMetaBar',
  props: { invoice: { type: Object, required: true } },
  emits: ['updated','user-input-mode-changed','edit-mode-changed'], // keep old event name temporarily for backward compatibility
  setup(props, { emit }) {
  // userInputPageActive: represents switching between normal (false) and new user input page (true)
  // Editing ability in NORMAL mode must remain ENABLED (requirement) so we DO NOT tie __userInputEnabled to this flag anymore.
    const userInputPageActive = ref(props.invoice.__userInputPageActive === true); // default false
  // Ensure legacy editable flag stays true (unless some other future logic turns it off explicitly)
  if (props.invoice.__userInputEnabled === undefined) props.invoice.__userInputEnabled = true;
    const busy = ref({ mapping:false, storecode:false, refresh:false, deleted:false, purged:false });
    const error = ref('');
    // Voucher Preview Dialog 状态管理
    const dialogVisible = ref(false);
    const voucherTableHtml = ref('');
    const loadingPreview = ref(false);
    // Voucher Type 选择器状态管理（在弹窗中使用）
    const voucherType = ref('Z2'); // 默认为 Z2
    const savingVoucherType = ref(false); // 保存状态
    function toggleMode() {
      userInputPageActive.value = !userInputPageActive.value;
  props.invoice.__userInputPageActive = userInputPageActive.value;
  // legacy editable flag intentionally left always true per new requirement
  emit('user-input-mode-changed', userInputPageActive.value);
  emit('edit-mode-changed', true); // keep emitting true so old listeners continue to allow editing
      // Broadcast a DOM event so non-Vue legacy scripts can react (e.g. hide accounting table)
      try { window.dispatchEvent(new CustomEvent('user-input-mode-changed', { detail:{ invoice_id: props.invoice.invoice_id, active: userInputPageActive.value } })); } catch(_) {}
      try { console.log('[UserInputMode] toggled invoice_id=%s active=%s', props.invoice.invoice_id, userInputPageActive.value); } catch(_){}
    }

    // 生成 Voucher 表格预览 HTML (使用外部工具类)
    function generateVoucherTablePreviewLocal(invoice) {
      return generateVoucherTablePreview(invoice, voucherType.value);
    }

    // 当 Voucher Type 改变时重新生成预览
    function onVoucherTypeChange() {
      console.log('[VoucherType] Changed to:', voucherType.value);
      if (!loadingPreview.value && dialogVisible.value) {
        // 重新生成表格预览
        const invoiceToUse = props.invoice;
        const tableHtml = generateVoucherTablePreviewLocal(invoiceToUse);
        voucherTableHtml.value = tableHtml;
      }
    }

    // 从发票数据中初始化 Voucher Type
    function initializeVoucherType(invoice) {
      let savedVoucherType = 'Z2'; // 默认值
      
      try {
        if (invoice.llm_storecode_response_by_user) {
          const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
            ? JSON.parse(invoice.llm_storecode_response_by_user)
            : invoice.llm_storecode_response_by_user;
          
          if (storeObj && storeObj.voucher_type) {
            savedVoucherType = storeObj.voucher_type;
            console.log('[VoucherType] Loaded from saved data:', savedVoucherType);
          }
        }
      } catch (error) {
        console.warn('[VoucherType] Failed to parse saved voucher_type:', error);
      }
      
      return savedVoucherType;
    }

    // 获取当前 Document No. 的辅助函数（简化版）
    function getCurrentDocumentNo(invoice, storeData) {
      // 优先从 document_number 字段获取
      if (storeData.document_number) {
        return storeData.document_number;
      }
      
      // 简化版回退：从 voucher_filename 获取
      return invoice.voucher_filename || '';
    }

    // 保存 Voucher Type
    async function saveVoucherType() {
      try {
        console.log('[VoucherType] Saving voucher type:', voucherType.value);
        savingVoucherType.value = true;
        
        // 构造更新后的 llm_storecode_response_by_user 数据
        let currentStoreData = {};
        if (props.invoice.llm_storecode_response_by_user) {
          currentStoreData = typeof props.invoice.llm_storecode_response_by_user === 'string'
            ? JSON.parse(props.invoice.llm_storecode_response_by_user)
            : { ...props.invoice.llm_storecode_response_by_user };
        }
        
        // 添加/更新 voucher_type 字段
        currentStoreData.voucher_type = voucherType.value;
        
        // 同步更新 document_number
        const currentDocNo = getCurrentDocumentNo(props.invoice, currentStoreData);
        if (currentDocNo) {
          const convertedDocNo = convertDocumentNoByVoucherType(currentDocNo, voucherType.value);
          if (convertedDocNo !== currentDocNo) {
            currentStoreData.document_number = convertedDocNo;
            console.log('[VoucherType] 同步更新 document_number:', currentDocNo, '→', convertedDocNo);
          }
        }
        
        console.log('[VoucherType] Calling API with data:', currentStoreData);
        
        // 调用 API 保存
        await patchStorecode(props.invoice.invoice_id, currentStoreData);
        
        // 更新本地数据
        props.invoice.llm_storecode_response_by_user = currentStoreData;
        
        // 显示成功提示
        showMetaMessage('voucher-type', 'success');
        
        console.log('[VoucherType] Save successful');
        
      } catch (error) {
        console.error('[VoucherType] Save failed:', error);
        // 错误处理 - 显示错误消息，允许重试
        showMetaMessage('voucher-type', 'error', error.message || 'Save failed');
      } finally {
        savingVoucherType.value = false;
      }
    }


    async function handleVoucherPreview() {
      try {
        loadingPreview.value = true;
        console.log('[VoucherPreview] Starting preview for invoice_id:', props.invoice.invoice_id);
        console.log('[VoucherPreview] ElementPlus available:', !!window.ElementPlus);
        console.log('[VoucherPreview] ElDialog available:', !!window.ElementPlus?.ElDialog);
        
        // 先设置 dialog 可见性，显示加载状态
        dialogVisible.value = true;
        console.log('[VoucherPreview] Dialog visibility set to:', dialogVisible.value);
        
        // 初始化 Voucher Type
        voucherType.value = initializeVoucherType(props.invoice);
        
        // 尝试实时刷新发票数据（可选，如果失败则使用当前数据）
        let invoiceToUse = props.invoice;
        try {
          console.log('[VoucherPreview] Attempting to refresh invoice data...');
          const freshInvoice = await refreshInvoice(props.invoice.invoice_id);
          Object.assign(props.invoice, freshInvoice);
          invoiceToUse = props.invoice;
          console.log('[VoucherPreview] Invoice data refreshed successfully');
        } catch (refreshError) {
          console.warn('[VoucherPreview] Failed to refresh invoice data, using current data:', refreshError.message);
          // 使用当前的发票数据
        }
        
        // 生成表格 HTML
        console.log('[VoucherPreview] Generating table HTML...');
        const tableHtml = generateVoucherTablePreviewLocal(invoiceToUse);
        voucherTableHtml.value = tableHtml;
        console.log('[VoucherPreview] Table HTML generated, length:', tableHtml.length);
        
        showMetaMessage('preview', 'success');
      } catch (error) {
        console.error('[VoucherPreview] Error:', error);
        showMetaMessage('preview', 'error', error.message || 'Preview failed');
        // 即使出错也显示弹窗，让用户看到错误信息
        if (!dialogVisible.value) {
          dialogVisible.value = true;
        }
        voucherTableHtml.value = `<div style="padding:20px;text-align:center;color:#e74c3c;">
          <h3>Error Loading Preview</h3>
          <p>${error.message || 'Unknown error occurred'}</p>
          <p style="font-size:12px;color:#888;">Please check console for more details</p>
        </div>`;
      } finally {
        loadingPreview.value = false;
      }
    }

    const amountComparison = computed(() => {
      const cmp = computeAmountComparison(props.invoice, (props.invoice.__accountingRowsForCmp || []));
      if (!cmp) {
        return { unavailable: true };
      }
      return cmp;
    });

    async function runAction(kind) {
      error.value='';
      try {
        if (kind==='mapping') { busy.value.mapping=true; await redoMapping(props.invoice.invoice_id); }
        else if (kind==='storecode') { busy.value.storecode=true; await redoStorecode(props.invoice.invoice_id); }
        else if (kind==='deleted') {
          const confirmed = window.confirm('Are you sure to mark this invoice as Deleted?  Y / N');
          if (!confirmed) return; busy.value.deleted=true; await markDeleted(props.invoice.invoice_id);
        }
        else if (kind==='purged') {
          const confirmed = window.confirm('Are you sure to mark this invoice as Purged? This will modify the MD5 value.  Y / N');
          if (!confirmed) return; busy.value.purged=true; await markPurged(props.invoice.invoice_id);
        }
        else if (kind==='refresh') { busy.value.refresh=true; }
        if (kind==='refresh') {
          // Refresh: 记录刷新前、刷新后数据与差异，便于调试
          const before = { ...props.invoice }; // 浅拷贝即可（主要看顶层字段差异）
          const fresh = await refreshInvoice(props.invoice.invoice_id);
          try {
            const changedKeys = Object.keys(fresh).filter(k => before[k] !== fresh[k]);
            // 统一格式方便检索: [REFRESH_LOG]
            console.log('[REFRESH_LOG] invoice_id=%s changedKeys=%o fresh=%o before=%o', props.invoice.invoice_id, changedKeys, fresh, before);
          } catch (logErr) {
            console.warn('[REFRESH_LOG] logging failed', logErr);
          }
          Object.assign(props.invoice, fresh); // mutate in place
          emit('updated', fresh);
          // 广播刷新完成事件，AccountingMappingTable 监听并触发重算
          try { window.dispatchEvent(new CustomEvent('invoice-refresh-done', { detail:{ invoice_id: props.invoice.invoice_id } })); } catch {}
        }
        // For status patch actions (redo / deleted / purged) we then auto refresh to reflect new status
        if (kind!=='refresh') {
          const fresh = await refreshInvoice(props.invoice.invoice_id);
          Object.assign(props.invoice, fresh);
          emit('updated', fresh);
        }
        // Success messages (A=No start message, B=Yes success message)
        if (kind==='mapping' || kind==='storecode' || kind==='refresh' || kind==='purged') {
          showMetaMessage(kind, 'success');
        }
      } catch(e){
        error.value = e.message || 'Action failed';
        // Error messages (E=Yes error message)
        if (kind==='mapping' || kind==='storecode' || kind==='refresh' || kind==='purged') {
          showMetaMessage(kind, 'error', error.value);
        }
        // 特殊处理：purged 操作失败时在控制台记录详细错误
        if (kind==='purged') {
          console.error('[Purged] Operation failed for invoice_id:', props.invoice.invoice_id, 'Error:', e);
        }
      }
      finally { busy.value.mapping=false; busy.value.storecode=false; busy.value.refresh=false; busy.value.deleted=false; busy.value.purged=false; }
    }

    // One-time style injection for custom centered translucent messages
    function ensureMetaMsgStyles() {
      if (document.getElementById('meta-msg-style')) return;
      const style = document.createElement('style');
      style.id = 'meta-msg-style';
      style.textContent = `
        .el-message.meta-msg-center { left:50%; transform:translateX(-50%); right:auto; margin:0; }
        .el-message.meta-msg-kind-mapping { background:rgba(178,242,187,0.65); border:1px solid #B2F2BB; backdrop-filter:blur(2px); }
        .el-message.meta-msg-kind-storecode { background:rgba(255,209,220,0.60); border:1px solid #FFD1DC; backdrop-filter:blur(2px); }
        .el-message.meta-msg-kind-refresh { background:rgba(162,221,242,0.60); border:1px solid #A2DDF2; backdrop-filter:blur(2px); }
        .el-message.meta-msg-kind-preview { background:rgba(167,199,231,0.60); border:1px solid #A7C7E7; backdrop-filter:blur(2px); }
        .el-message.meta-msg-kind-voucher-type { background:rgba(181,234,215,0.60); border:1px solid #B5EAD7; backdrop-filter:blur(2px); }
        .el-message.meta-msg-kind-purged { background:rgba(255,182,193,0.60); border:1px solid #FFB6C1; backdrop-filter:blur(2px); }
        .el-message.meta-msg-error { background:rgba(242,139,130,0.65); border:1px solid #F28B82; backdrop-filter:blur(2px); }
        .el-message.meta-msg-center, .el-message.meta-msg-center .el-message__content { color:#222; font-size:12px; letter-spacing:0.2px; }
        .el-message.meta-msg-error, .el-message.meta-msg-error .el-message__content { color:#4b1d19; }
      `;
      document.head.appendChild(style);
    }

    function computeMessageOffset(){
      const bar = document.getElementById('summary-bar');
      if (bar) {
        const rect = bar.getBoundingClientRect();
        return Math.max(0, rect.bottom + 80); // 80px below summary bar
      }
      return 80; // fallback default
    }

    function showMetaMessage(kind, phase, errText='') {
      let message = '';
      if (phase==='success') {
        if (kind==='mapping') message = 'Mapping has been re-run successfully.';
        else if (kind==='storecode') message = 'Store code has been re-run successfully.';
        else if (kind==='refresh') message = 'The page has been refreshed.';
        else if (kind==='preview') message = 'Voucher preview opened successfully.';
        else if (kind==='voucher-type') message = 'Voucher type saved successfully.';
        else if (kind==='purged') message = 'Invoice has been marked as Purged successfully.';
      } else if (phase==='error') {
        message = errText || 'Operation failed';
      }
      // Prefer Element Plus if available
      if (window.ElementPlus && window.ElementPlus.ElMessage) {
        ensureMetaMsgStyles();
        const cls = ['meta-msg-center'];
        if (phase==='error') cls.push('meta-msg-error'); else cls.push('meta-msg-kind-'+kind);
        try {
          window.ElementPlus.ElMessage({
            showClose: true,
            grouping: true,
            customClass: cls.join(' '),
            duration: 2500,
            offset: computeMessageOffset(),
            message
          });
          return;
        } catch (e) {
          console.warn('ElMessage failed, using fallback', e);
        }
      }
      // Fallback lightweight message (if Element Plus missing)
      ensureMetaFallbackStyles();
      const wrapId = 'meta-fallback-msg-wrap';
      let wrap = document.getElementById(wrapId);
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = wrapId;
        document.body.appendChild(wrap);
      }
      // always update top (in case layout changed)
      wrap.style.top = computeMessageOffset() + 'px';
      const div = document.createElement('div');
      div.className = 'meta-fallback-msg ' + (phase==='error' ? 'error' : 'kind-'+kind);
      div.textContent = message;
      wrap.appendChild(div);
      requestAnimationFrame(()=> div.classList.add('in'));
      setTimeout(()=>{
        div.classList.remove('in');
        div.classList.add('out');
        setTimeout(()=> div.remove(), 300);
      }, 2500);
    }

    function ensureMetaFallbackStyles() {
      if (document.getElementById('meta-fallback-style')) return;
      const style = document.createElement('style');
      style.id = 'meta-fallback-style';
      style.textContent = `
        #meta-fallback-msg-wrap { position:fixed; left:50%; transform:translateX(-50%); z-index:9999; display:flex; flex-direction:column; gap:8px; pointer-events:none; }
        .meta-fallback-msg { min-width:240px; max-width:480px; padding:10px 14px; font-size:12px; line-height:1.4; border-radius:4px; color:#222; box-shadow:0 2px 6px rgba(0,0,0,0.15); opacity:0; transform:translateY(-6px); transition:all .25s ease; backdrop-filter:blur(2px); border:1px solid transparent; }
        .meta-fallback-msg.in { opacity:1; transform:translateY(0); }
        .meta-fallback-msg.out { opacity:0; transform:translateY(-4px); }
        .meta-fallback-msg.kind-mapping { background:rgba(178,242,187,0.65); border-color:#B2F2BB; }
        .meta-fallback-msg.kind-storecode { background:rgba(255,209,220,0.60); border-color:#FFD1DC; }
        .meta-fallback-msg.kind-refresh { background:rgba(162,221,242,0.60); border-color:#A2DDF2; }
        .meta-fallback-msg.kind-preview { background:rgba(167,199,231,0.60); border-color:#A7C7E7; }
        .meta-fallback-msg.kind-voucher-type { background:rgba(181,234,215,0.60); border-color:#B5EAD7; }
        .meta-fallback-msg.kind-purged { background:rgba(255,182,193,0.60); border-color:#FFB6C1; }
        .meta-fallback-msg.error { background:rgba(242,139,130,0.65); border-color:#F28B82; color:#4b1d19; }
      `;
      document.head.appendChild(style);
    }

    return () => {
      return h('div', { class:'invoice-meta-bar', style:'background:#f9f9f9;padding:8px 12px;border-radius:4px;font-size:12px;line-height:1.4;display:flex;align-items:flex-start;gap:16px;' }, [
        
        // Right side content
        h('div', { style:'flex:1;min-width:0;' }, [
          h('div', { style:'margin-bottom:6px;word-break:break-all;' }, [
            `voucher_filename(${props.invoice.voucher_filename || ''}), `,
            `uploaded(${(props.invoice.uploaded_at||'').slice(0,16)}), `,
            `processed(${(props.invoice.processed_at||'').slice(0,16)}), `,
            `${props.invoice.status || ''}, `,
            `[${props.invoice.file_key_s3 || ''}]`
          ]),
          h('div', { style:'display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;' }, [
            // 左侧：Voucher Preview 按钮
            h('div', { style:'display:flex;gap:6px;align-items:center;' }, [
              // Voucher Preview Button
              (()=>{ 
                const Btn = (window.ElementPlus && window.ElementPlus.ElButton) || 'button'; 
                return h(Btn, { 
                  class:'voucher-preview-btn', 
                  disabled: loadingPreview.value,
                  onClick: () => {
                    console.log('[VoucherPreview] Button clicked, starting preview...');
                    // 使用完整的 Voucher Preview 功能
                    handleVoucherPreview();
                  }, 
                  plain:true, 
                  style:`background:#A7C7E7;border:none;color:#000;padding:8px 12px;font-size:12px;border-radius:4px;cursor:pointer;height:32px;display:flex;align-items:center;justify-content:center;line-height:1.2;font-weight:500;${loadingPreview.value?'opacity:.6;':''}` 
                }, loadingPreview.value ? 'Loading...' : 'Voucher Preview'); 
              })()
            ]),
            // 右侧：Actions 和 Refresh 按钮
            h('div', { style:'display:flex;gap:6px;align-items:center;' }, [
              // Actions 下拉框
              (()=>{ 
                // 详细检查 Element Plus 的加载状态
                const elementPlusScript = document.querySelector('script[src*="element-plus"]');
                const hasElementPlusScript = !!elementPlusScript;
                const windowElementPlus = window.ElementPlus;
                const elementPlusType = typeof windowElementPlus;
                
                console.log('[InvoiceMetaBar] Element Plus 检查详情:', {
                  hasElementPlusScript,
                  windowElementPlus: !!windowElementPlus,
                  elementPlusType,
                  ElDropdown: !!(windowElementPlus && windowElementPlus.ElDropdown),
                  ElDropdownMenu: !!(windowElementPlus && windowElementPlus.ElDropdownMenu),
                  ElDropdownItem: !!(windowElementPlus && windowElementPlus.ElDropdownItem),
                  scriptLoaded: elementPlusScript ? elementPlusScript.readyState || 'no readyState' : 'no script',
                  windowKeys: windowElementPlus ? Object.keys(windowElementPlus).slice(0, 10) : 'no ElementPlus'
                });
                
                // 强制使用原生下拉菜单，因为 Element Plus 未正确加载
                const ElDropdown = false; // 临时强制使用原生实现
                const ElDropdownMenu = false;
                const ElDropdownItem = false;
                const ElButton = 'button';
                
                // 检查是否有任何操作正在进行
                const anyBusy = busy.value.mapping || busy.value.storecode || busy.value.deleted || busy.value.purged;
              
              if (ElDropdown && ElDropdownMenu && ElDropdownItem) {
                return h(ElDropdown, {
                  trigger: 'click',
                  onCommand: (command) => runAction(command)
                }, {
                  default: () => h(ElButton, {
                    class: 'soft-action-btn',
                    disabled: anyBusy,
                    plain: true,
                    style: `background:#E8E8E8;border:none;color:#222;padding:8px 12px;display:flex;align-items:center;gap:4px;border-radius:4px;font-size:12px;cursor:pointer;${anyBusy?'opacity:.6;':''}`
                  }, [
                    h('span', {}, anyBusy ? 'Processing...' : 'Actions'),
                    // 下拉箭头图标
                    anyBusy ? null : h('svg', {
                      width: 12,
                      height: 12,
                      viewBox: '0 0 24 24',
                      fill: 'none',
                      stroke: 'currentColor',
                      'stroke-width': 2,
                      'stroke-linecap': 'round',
                      'stroke-linejoin': 'round',
                      style: 'display:inline-block;'
                    }, [
                      h('polyline', { points: '6,9 12,15 18,9' })
                    ])
                  ]),
                  dropdown: () => h(ElDropdownMenu, {}, [
                    h(ElDropdownItem, {
                      command: 'mapping',
                      disabled: busy.value.mapping,
                      style: busy.value.mapping ? 'opacity:.6;' : ''
                    }, busy.value.mapping ? 'Mapping Completed' : 'Re-do-Mapping'),
                    h(ElDropdownItem, {
                      command: 'storecode',
                      disabled: busy.value.storecode,
                      style: busy.value.storecode ? 'opacity:.6;' : ''
                    }, busy.value.storecode ? 'Storecode Completed' : 'Re-do-Storecode'),
                    h(ElDropdownItem, {
                      command: 'deleted',
                      disabled: busy.value.deleted,
                      style: busy.value.deleted ? 'opacity:.6;' : '',
                      divided: true
                    }, busy.value.deleted ? 'Deleted Completed' : 'Mark as Deleted'),
                    h(ElDropdownItem, {
                      command: 'purged',
                      disabled: busy.value.purged,
                      style: busy.value.purged ? 'opacity:.6;' : ''
                    }, busy.value.purged ? 'Purged Completed' : 'Mark as Purged')
                  ])
                });
              } else {
                // 原生悬浮下拉菜单实现
                const dropdownId = `actions-dropdown-${Date.now()}`;
                return h('div', {
                  class: 'actions-dropdown-wrapper',
                  style: 'position:relative;display:inline-block;'
                }, [
                  // 主按钮
                  h('button', {
                    class: 'soft-action-btn actions-toggle',
                    disabled: anyBusy,
                    onClick: (e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const dropdown = document.getElementById(dropdownId);
                      if (dropdown) {
                        const isVisible = dropdown.style.display === 'block';
                        dropdown.style.display = isVisible ? 'none' : 'block';
                        
                        // 点击其他地方时隐藏下拉菜单
                        if (!isVisible) {
                          const hideDropdown = (evt) => {
                            if (!evt.target.closest('.actions-dropdown-wrapper')) {
                              dropdown.style.display = 'none';
                              document.removeEventListener('click', hideDropdown);
                            }
                          };
                          setTimeout(() => document.addEventListener('click', hideDropdown), 0);
                        }
                      }
                    },
                    style: `background:linear-gradient(135deg, #f5f7fa 0%, #e8ecf0 100%);border:1px solid #d1dae3;color:#333;padding:8px 12px;display:flex;align-items:center;gap:6px;border-radius:6px;font-size:12px;cursor:pointer;font-weight:500;transition:all 0.2s ease;box-shadow:0 1px 3px rgba(0,0,0,0.1);${anyBusy?'opacity:.6;filter:grayscale(0.3);':''}`
                  }, [
                    h('span', {}, anyBusy ? 'Processing...' : 'Actions'),
                    anyBusy ? null : h('svg', {
                      width: 14,
                      height: 14,
                      viewBox: '0 0 24 24',
                      fill: 'none',
                      stroke: 'currentColor',
                      'stroke-width': 2,
                      'stroke-linecap': 'round',
                      'stroke-linejoin': 'round',
                      style: 'transition:transform 0.2s ease;'
                    }, [
                      h('polyline', { points: '6,9 12,15 18,9' })
                    ])
                  ]),
                  // 下拉菜单
                  h('div', {
                    id: dropdownId,
                    class: 'actions-dropdown-menu',
                    style: `
                      position:absolute;
                      top:calc(100% + 4px);
                      left:0;
                      background:white;
                      border:1px solid #e4e7ed;
                      border-radius:6px;
                      box-shadow:0 4px 12px rgba(0,0,0,0.15);
                      min-width:160px;
                      z-index:1000;
                      display:none;
                      overflow:hidden;
                      font-family:inherit;
                    `
                  }, [
                    h('div', {
                      class: 'dropdown-item',
                      onClick: () => {
                        document.getElementById(dropdownId).style.display = 'none';
                        runAction('mapping');
                      },
                      style: `
                        padding:10px 16px;
                        cursor:${busy.value.mapping ? 'not-allowed' : 'pointer'};
                        font-size:13px;
                        border-bottom:1px solid #f0f2f5;
                        background:${busy.value.mapping ? '#f8f9fa' : 'white'};
                        opacity:${busy.value.mapping ? '0.6' : '1'};
                        color:${busy.value.mapping ? '#999' : '#333'};
                        transition:all 0.2s ease;
                        display:flex;
                        align-items:center;
                        justify-content:space-between;
                      `,
                      onMouseover: function(e) {
                        if (!busy.value.mapping) {
                          e.target.style.background = '#f5f7fa';
                          e.target.style.color = '#409eff';
                        }
                      },
                      onMouseout: function(e) {
                        if (!busy.value.mapping) {
                          e.target.style.background = 'white';
                          e.target.style.color = '#333';
                        }
                      }
                    }, busy.value.mapping ? 'Mapping Completed' : 'Re-do-Mapping'),
                    h('div', {
                      class: 'dropdown-item',
                      onClick: () => {
                        document.getElementById(dropdownId).style.display = 'none';
                        runAction('storecode');
                      },
                      style: `
                        padding:10px 16px;
                        cursor:${busy.value.storecode ? 'not-allowed' : 'pointer'};
                        font-size:13px;
                        border-bottom:1px solid #f0f2f5;
                        background:${busy.value.storecode ? '#f8f9fa' : 'white'};
                        opacity:${busy.value.storecode ? '0.6' : '1'};
                        color:${busy.value.storecode ? '#999' : '#333'};
                        transition:all 0.2s ease;
                        display:flex;
                        align-items:center;
                        justify-content:space-between;
                      `,
                      onMouseover: function(e) {
                        if (!busy.value.storecode) {
                          e.target.style.background = '#f5f7fa';
                          e.target.style.color = '#409eff';
                        }
                      },
                      onMouseout: function(e) {
                        if (!busy.value.storecode) {
                          e.target.style.background = 'white';
                          e.target.style.color = '#333';
                        }
                      }
                    }, busy.value.storecode ? 'Storecode Completed' : 'Re-do-Storecode'),
                    h('div', {
                      class: 'dropdown-item',
                      onClick: () => {
                        document.getElementById(dropdownId).style.display = 'none';
                        runAction('deleted');
                      },
                      style: `
                        padding:10px 16px;
                        cursor:${busy.value.deleted ? 'not-allowed' : 'pointer'};
                        font-size:13px;
                        background:${busy.value.deleted ? '#f8f9fa' : 'white'};
                        opacity:${busy.value.deleted ? '0.6' : '1'};
                        color:${busy.value.deleted ? '#999' : '#e74c3c'};
                        transition:all 0.2s ease;
                        display:flex;
                        align-items:center;
                        justify-content:space-between;
                        border-top:1px solid #f0f2f5;
                      `,
                      onMouseover: function(e) {
                        if (!busy.value.deleted) {
                          e.target.style.background = '#fef0f0';
                          e.target.style.color = '#f56c6c';
                        }
                      },
                      onMouseout: function(e) {
                        if (!busy.value.deleted) {
                          e.target.style.background = 'white';
                          e.target.style.color = '#e74c3c';
                        }
                      }
                    }, busy.value.deleted ? 'Deleted Completed' : 'Mark as Deleted'),
                    h('div', {
                      class: 'dropdown-item',
                      onClick: () => {
                        document.getElementById(dropdownId).style.display = 'none';
                        runAction('purged');
                      },
                      style: `
                        padding:10px 16px;
                        cursor:${busy.value.purged ? 'not-allowed' : 'pointer'};
                        font-size:13px;
                        background:${busy.value.purged ? '#f8f9fa' : 'white'};
                        opacity:${busy.value.purged ? '0.6' : '1'};
                        color:${busy.value.purged ? '#999' : '#ff6b9d'};
                        transition:all 0.2s ease;
                        display:flex;
                        align-items:center;
                        justify-content:space-between;
                      `,
                      onMouseover: function(e) {
                        if (!busy.value.purged) {
                          e.target.style.background = '#fef5f8';
                          e.target.style.color = '#ff4081';
                        }
                      },
                      onMouseout: function(e) {
                        if (!busy.value.purged) {
                          e.target.style.background = 'white';
                          e.target.style.color = '#ff6b9d';
                        }
                      }
                    }, busy.value.purged ? 'Purged Completed' : 'Mark as Purged')
                  ])
                ]);
              }
            })(),
            // Refresh 按钮
            (()=>{ 
              const Btn = (window.ElementPlus && window.ElementPlus.ElButton) || 'button'; 
              const IconWrapper = (child) => window.ElementPlus ? h(window.ElementPlus.ElIcon, null, { default: ()=> child }) : child;
              const icons = window.ElementPlusIconsVue || {};
              
              // 创建刷新图标（RefreshRight 的 SVG 版本）
              function refreshIcon(){
                if (icons['RefreshRight']) return IconWrapper(h(icons['RefreshRight']));
                // SVG 回退图标 - 刷新箭头（顺时针）
                return h('svg', { 
                  width: 16, 
                  height: 16, 
                  viewBox: '0 0 24 24', 
                  fill: 'none',
                  stroke: 'currentColor',
                  'stroke-width': 2,
                  'stroke-linecap': 'round',
                  'stroke-linejoin': 'round',
                  style: 'display:inline-block;'
                }, [
                  h('path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }),
                  h('path', { d: 'M21 3v5h-5' }),
                  h('path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }),
                  h('path', { d: 'M8 16l-5-5h5v5' })
                ]);
              }
              
              return h(Btn, { 
                class:'soft-action-btn', 
                disabled: busy.value.refresh, 
                onClick: ()=>runAction('refresh'), 
                plain:true, 
                style:`background:#A2DDF2;border:none;color:#222;padding:8px;min-width:32px;display:flex;align-items:center;justify-content:center;${busy.value.refresh?'opacity:.6;':''}` 
              }, [ 
                busy.value.refresh 
                  ? h('span', { style: 'font-size:12px;' }, 'Refreshing...') 
                  : refreshIcon()
              ]);
            })()
            ]),
            // Error 显示
            error.value && h('span', { style:'color:#e74c3c;font-size:11px;margin-left:8px;' }, error.value)
          ])
        ]),
        // Switch
        h('div', { style:'flex-shrink:0;display:flex;flex-direction:column;align-items:center;' }, [
          h('label', { title: userInputPageActive.value? 'Switch to normal invoice view' : 'Switch to user input page', style:'position:relative;display:inline-block;width:54px;height:26px;cursor:pointer;' }, [
            h('input', { type:'checkbox', checked: userInputPageActive.value, onChange: toggleMode, style:'opacity:0;width:0;height:0;' }),
            h('span', { style:`position:absolute;top:0;left:0;right:0;bottom:0;background:${userInputPageActive.value?'#4CAF50':'#bbb'};transition:0.3s;border-radius:26px;box-shadow:inset 0 0 0 2px rgba(0,0,0,0.08);` }, [
              h('span', { style:`position:absolute;height:20px;width:20px;left:${userInputPageActive.value? '30px':'4px'};bottom:3px;background:#fff;transition:0.3s;border-radius:50%;box-shadow:0 2px 4px rgba(0,0,0,0.15);` })
            ]),
            h('span', { style:'display:block;margin-top:30px;font-size:10px;color:#444;text-align:center;white-space:nowrap;' }, userInputPageActive.value? 'User Page':'Normal')
          ])
        ]),
        
        // Voucher Preview Dialog - 条件渲染
        ...(dialogVisible.value ? [(() => {
          const ElDialog = window.ElementPlus?.ElDialog;
          console.log('[VoucherPreview] Rendering dialog, ElDialog available:', !!ElDialog);
          
          if (!ElDialog) {
            // 如果 Element Plus 不可用，使用原生模态框
            console.log('[VoucherPreview] Element Plus not available, using native modal');
            return h('div', {
              style: 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;',
              onClick: (e) => { if (e.target === e.currentTarget) dialogVisible.value = false; }
            }, [
              h('div', {
                style: 'background:#fff;border-radius:8px;max-width:90vw;max-height:90vh;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.15);',
                onClick: (e) => e.stopPropagation()
              }, [
                // Header
                h('div', {
                  style: 'padding:16px 20px;border-bottom:1px solid #eee;display:flex;align-items:center;justify-content:space-between;'
                }, [
                  h('h3', { style: 'margin:0;font-size:16px;color:#333;' }, `Voucher Preview - ${props.invoice.voucher_filename || 'Unknown File'}`),
                  h('div', { style: 'display:flex;align-items:center;gap:15px;' }, [
                    // Voucher Type 选择器（单选框）和 Save 按钮
                    h('div', { style: 'display:flex;align-items:center;gap:12px;' }, [
                      h('span', { style: 'font-size:14px;color:#666;font-weight:500;' }, 'Voucher Type:'),
                      h('div', { style: 'display:flex;align-items:center;gap:12px;' }, [
                        // Z2 单选框
                        h('label', { style: 'display:flex;align-items:center;gap:4px;cursor:pointer;font-size:14px;' }, [
                          h('input', {
                            type: 'radio',
                            name: 'voucherType',
                            value: 'Z2',
                            checked: voucherType.value === 'Z2',
                            onChange: (e) => {
                              if (e.target.checked) {
                                voucherType.value = 'Z2';
                                onVoucherTypeChange();
                              }
                            },
                            style: 'margin:0;cursor:pointer;'
                          }),
                          h('span', { style: 'color:#333;font-weight:500;' }, 'Z2')
                        ]),
                        // Z5 单选框
                        h('label', { style: 'display:flex;align-items:center;gap:4px;cursor:pointer;font-size:14px;' }, [
                          h('input', {
                            type: 'radio',
                            name: 'voucherType',
                            value: 'Z5',
                            checked: voucherType.value === 'Z5',
                            onChange: (e) => {
                              if (e.target.checked) {
                                voucherType.value = 'Z5';
                                onVoucherTypeChange();
                              }
                            },
                            style: 'margin:0;cursor:pointer;'
                          }),
                          h('span', { style: 'color:#333;font-weight:500;' }, 'Z5')
                        ]),
                        // Save 按钮
                        h('button', {
                          disabled: savingVoucherType.value,
                          onClick: saveVoucherType,
                          style: `margin-left:8px;padding:4px 12px;font-size:14px;border:1px solid #B5EAD7;border-radius:4px;background:${savingVoucherType.value ? '#E0E0E0' : '#B5EAD7'};color:${savingVoucherType.value ? '#999' : '#2E7D53'};cursor:${savingVoucherType.value ? 'not-allowed' : 'pointer'};transition:all 0.2s ease;font-weight:500;height:28px;display:flex;align-items:center;justify-content:center;`
                        }, savingVoucherType.value ? 'Saving...' : 'Save')
                      ])
                    ]),
                    // 关闭按钮
                    h('button', {
                      style: 'background:none;border:none;font-size:20px;cursor:pointer;color:#666;',
                      onClick: () => dialogVisible.value = false
                    }, '×')
                  ])
                ]),
                // Content
                h('div', {
                  style: 'padding:20px;max-height:70vh;overflow:auto;'
                }, [
                  loadingPreview.value 
                    ? h('div', { 
                        style: 'text-align:center;padding:40px;color:#666;font-size:14px;' 
                      }, [
                        h('div', { style: 'margin-bottom:12px;' }, '🔄 Loading preview...'),
                        h('div', { style: 'font-size:12px;' }, 'Refreshing invoice data...')
                      ])
                    : h('div', {
                        innerHTML: voucherTableHtml.value,
                      })
                ])
              ])
            ]);
          }
          
          return h(ElDialog, {
            modelValue: true, // 始终为 true，因为这里已经是条件渲染
            'onUpdate:modelValue': (val) => { 
              console.log('[VoucherPreview] Dialog modelValue update:', val);
              dialogVisible.value = val; 
            },
            width: '90%',
            'destroy-on-close': true,
            'append-to-body': true,
            'lock-scroll': true
          }, {
            header: () => [
              h('div', { style: 'display:flex;align-items:center;justify-content:space-between;width:100%;' }, [
                h('span', { style: 'font-size:16px;font-weight:600;color:#333;' }, `Voucher Preview - ${props.invoice.voucher_filename || 'Unknown File'}`),
                h('div', { style: 'display:flex;align-items:center;gap:12px;' }, [
                  h('span', { style: 'font-size:14px;color:#666;font-weight:500;' }, 'Voucher Type:'),
                  h('div', { style: 'display:flex;align-items:center;gap:12px;' }, [
                    // Z2 单选框
                    h('label', { style: 'display:flex;align-items:center;gap:4px;cursor:pointer;font-size:14px;' }, [
                      h('input', {
                        type: 'radio',
                        name: 'voucherTypeEl',
                        value: 'Z2',
                        checked: voucherType.value === 'Z2',
                        onChange: (e) => {
                          if (e.target.checked) {
                            voucherType.value = 'Z2';
                            onVoucherTypeChange();
                          }
                        },
                        style: 'margin:0;cursor:pointer;'
                      }),
                      h('span', { style: 'color:#333;font-weight:500;' }, 'Z2')
                    ]),
                    // Z5 单选框
                    h('label', { style: 'display:flex;align-items:center;gap:4px;cursor:pointer;font-size:14px;' }, [
                      h('input', {
                        type: 'radio',
                        name: 'voucherTypeEl',
                        value: 'Z5',
                        checked: voucherType.value === 'Z5',
                        onChange: (e) => {
                          if (e.target.checked) {
                            voucherType.value = 'Z5';
                            onVoucherTypeChange();
                          }
                        },
                        style: 'margin:0;cursor:pointer;'
                      }),
                      h('span', { style: 'color:#333;font-weight:500;' }, 'Z5')
                    ]),
                    // Save 按钮
                    h('button', {
                      disabled: savingVoucherType.value,
                      onClick: saveVoucherType,
                      style: `margin-left:8px;padding:4px 12px;font-size:14px;border:1px solid #B5EAD7;border-radius:4px;background:${savingVoucherType.value ? '#E0E0E0' : '#B5EAD7'};color:${savingVoucherType.value ? '#999' : '#2E7D53'};cursor:${savingVoucherType.value ? 'not-allowed' : 'pointer'};transition:all 0.2s ease;font-weight:500;height:28px;display:flex;align-items:center;justify-content:center;`
                    }, savingVoucherType.value ? 'Saving...' : 'Save')
                  ])
                ])
              ])
            ],
            default: () => [
              loadingPreview.value 
                ? h('div', { 
                    style: 'text-align:center;padding:40px;color:#666;font-size:14px;' 
                  }, [
                    h('div', { style: 'margin-bottom:12px;' }, '🔄 Loading preview...'),
                    h('div', { style: 'font-size:12px;' }, 'Refreshing invoice data...')
                  ])
                : h('div', {
                    innerHTML: voucherTableHtml.value,
                    style: 'max-height:70vh;overflow:auto;'
                  })
            ]
          });
        })()] : [])
      ]);
    };
  }
};
