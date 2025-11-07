import { h, ref, computed, watch, onMounted, onBeforeUnmount } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { useAccountingMapping } from '../composables/useAccountingMapping.js';
import { buildAccountingOptions, formatAccountingDisplay, nextManualIndex, sanitizeItemName, calculateAmountTotal } from '../utils/accounting.js';
import { patchAccountingMapping } from '../services/api-invoices.js';
import { useConfirmTimer } from '../composables/useConfirmTimer.js';
import { getOcrDisplayValue, getDescriptionOptions } from '../config/regionConfig.js';

// 安全哈希函数，处理包含Unicode字符的字符串
function createSafeContentHash(item) {
  const content = `${item.InvoiceItemIndex || ''}_${item.InvoiceItemName || ''}_${item.InvoiceItemAmount || item['InvoiceItemAmount(Pre-tax)'] || ''}`;
  let hash = 0;
  if (content.length === 0) return '00000000';
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // 转换为32位整数
  }
  return Math.abs(hash).toString(36).substring(0, 8);
}

// 获取有效的索引值（优先v2，类型安全版本）
function getEffectiveIndex(item) {
  if (item.InvoiceItemIndex_v2) {
    return String(item.InvoiceItemIndex_v2);
  }
  return String(item.InvoiceItemIndex || '');
}

// 生成保存用的索引格式（类型安全版本）
function generateSaveIndex(item) {
  if (item.InvoiceItemIndex_v2) {
    const v2 = String(item.InvoiceItemIndex_v2);
    const v1 = String(item.InvoiceItemIndex || '');
    return `[${v2}]${v1}`;
  }
  return String(item.InvoiceItemIndex || '');
}

// 解析索引值，提取v2值（类型安全版本）
function parseIndexValue(indexStr) {
  // 处理各种输入类型
  if (indexStr === null || indexStr === undefined) return null;
  
  // 转换为字符串进行处理
  const str = String(indexStr);
  if (!str || str === 'null' || str === 'undefined') return null;
  
  // 解析 [v2] 格式
  const match = str.match(/^\[([^\]]+)\]/);
  return match ? match[1] : str;
}

export default {
  name: 'AccountingMappingTable',
  props: { invoice: { type: Object, required: true } },
  emits: ['updated','rows-updated'],
  setup(props, { emit }) {
    const invoiceRef = ref(props.invoice);
  const { rows, comparison, recompute } = useAccountingMapping(invoiceRef);
    // --- Refresh-aware reactive update strategy (Plan A) ---
    // Watch only the v2 mapping response field (no legacy / by_user) and trigger a clone + recompute
    watch(() => props.invoice.llm_itemlist_accounting_mapping_response_v2, (nv, ov) => {
      if (nv !== ov) {
        try {
          invoiceRef.value = { ...props.invoice }; // new reference to trigger useAccountingMapping watcher if needed
          console.log('[ACC_REFRESH_TRIGGER] Before recompute - invoice data:', {
            v2_response: props.invoice.llm_itemlist_accounting_mapping_response_v2?.substring(0, 200),
            by_user_response: props.invoice.llm_itemlist_accounting_mapping_response_by_user?.substring(0, 200)
          });
          recompute();
          console.log('[ACC_REFRESH_TRIGGER] After recompute - rows count:', rows.value.length);
          console.log('[ACC_REFRESH_TRIGGER] mapping v2 changed -> recompute');
        } catch(e){ console.warn('[ACC_REFRESH_TRIGGER] recompute failed', e); }
      }
    });
    // Also respond to a global invoice refresh event for forced rebuild even if string unchanged
    function __onInvoiceRefresh(evt) {
      if (evt && evt.detail && evt.detail.invoice_id === props.invoice.invoice_id) {
        try {
          invoiceRef.value = { ...props.invoice };
          recompute();
          console.log('[ACC_REFRESH_TRIGGER] forced recompute via invoice-refresh-done event');
        } catch(e){ console.warn('[ACC_REFRESH_TRIGGER] forced recompute failed', e); }
      }
    }
    
    // 监听 StoreCode 更新事件
    function __onStorecodeUpdated(evt) {
      if (evt && evt.detail && evt.detail.invoice_id === props.invoice.invoice_id) {
        try {
          // 更新 invoice 引用，包含最新的 storecode 数据
          Object.assign(props.invoice, evt.detail.updatedData || {});
          invoiceRef.value = { ...props.invoice };
          recompute();
          console.log('[ACC_STORECODE_REFRESH] Accounting data recomputed after storecode update for invoice_id:', props.invoice.invoice_id);
        } catch(e){ 
          console.warn('[ACC_STORECODE_REFRESH] Recompute failed after storecode update:', e); 
        }
      }
    }
    
    try { window.addEventListener('invoice-refresh-done', __onInvoiceRefresh); } catch {}
    try { window.addEventListener('storecode-updated', __onStorecodeUpdated); } catch {}
    // Timer: read Confirmed_time from by_user if exists (deferred start)
    let existingSeconds = 0;
    try {
      const raw = props.invoice.llm_itemlist_accounting_mapping_response_by_user;
      if (raw) {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (obj && typeof obj.Confirmed_time === 'number') existingSeconds = obj.Confirmed_time;
      }
    } catch {}
  const { seconds, confirmed, start: startTimer, pause: pauseTimer, resume: resumeTimer, stopAndConfirm } = useConfirmTimer(existingSeconds, false);
    const timerStarted = ref(false);
    const processing = ref(false); const error = ref('');

    function buildRowModel(item, rowPosition = 0) { // 🔥 新增位置参数
      console.log('[DEBUG BUILDROW] Processing item:', item, 'rowPosition:', rowPosition);
      const lrUser = item.llm_response_by_user || {};
      const primary = item['InvoiceItemName.mapping.by.coding'] || (item.llm_response && item.llm_response['InvoiceItemName.mapping.by.coding']);
      const semantic = item['InvoiceItemName.mapping.by.semantic'] || (item.llm_response && item.llm_response['InvoiceItemName.mapping.by.semantic']) || '';
      console.log('[DEBUG BUILDROW] primary:', primary, 'semantic:', semantic);
      const { options, selectedIndex } = buildAccountingOptions(primary, semantic);
      console.log('[DEBUG BUILDROW] options:', options.length, 'selectedIndex:', selectedIndex);
      
      // 合并相同的 Keyword 和 Semantic 选项
      const mergedResult = mergeIdenticalOptions(options, selectedIndex);
      
      // 🔥 获取有效索引（优先v2）
      const effectiveIndex = getEffectiveIndex(item);
      
      // 🔥 创建基于索引+内容哈希的唯一标识符
      const itemName = item.InvoiceItemName || '';
      // 使用安全哈希函数处理Unicode字符，避免btoa编码错误
      const contentHash = createSafeContentHash(item);
      // 🔥 使用有效索引+内容哈希确保唯一性，不再依赖位置
      const safeIndex = effectiveIndex || `EMPTY_${rowPosition}`;
      const uniqueId = `${safeIndex}_${contentHash}`;
      
      // 🔥 增强调试日志，特别标记空索引
      if (!effectiveIndex) {
        console.log(`[DEBUG EMPTY] 处理空索引行 - 位置: ${rowPosition}, 名称: ${itemName}, uniqueId: ${uniqueId}, v2: ${item.InvoiceItemIndex_v2}`);
      } else {
        console.log(`[DEBUG UNIQUE] 行 ${effectiveIndex} 位置 ${rowPosition}: uniqueId = ${uniqueId}, 原始: ${item.InvoiceItemIndex}, v2: ${item.InvoiceItemIndex_v2}`);
      }
      
      const result = { 
        item, 
        primary, 
        semantic, 
        options: mergedResult.options, 
        selectedIndex: mergedResult.selectedIndex, 
        isManual: !!item.isNewRow, 
        index: effectiveIndex,
        uniqueId: uniqueId,  // 🔥 包含位置的唯一标识符
        rowPosition: rowPosition  // 🔥 保存位置信息用于调试
      };
      
      console.log(`[DEBUG BUILDROW] 完成构建 - EffectiveIndex: ${effectiveIndex}, 位置: ${rowPosition}, uniqueId: ${uniqueId}`);
      return result;
    }
    
    function mergeIdenticalOptions(options, currentSelectedIndex) {
      const keywordOption = options.find(opt => opt.kind === 'primary');
      const semanticOption = options.find(opt => opt.kind === 'semantic');
      
      // 如果两个选项都存在且 displayBase 相同，则合并
      if (keywordOption && semanticOption && keywordOption.displayBase === semanticOption.displayBase) {
        const keywordIndex = options.indexOf(keywordOption);
        const semanticIndex = options.indexOf(semanticOption);
        
        // 创建合并选项，优先使用 Keyword 的数据
        const mergedOption = {
          kind: 'merged',
          displayBase: keywordOption.displayBase,
          displayFull: keywordOption.displayFull,
          code: keywordOption.code,
          originalKeyword: keywordOption,
          originalSemantic: semanticOption
        };
        
        // 构建新的选项数组，用合并选项替换原来的两个选项
        const newOptions = options.filter((opt, index) => index !== keywordIndex && index !== semanticIndex);
        // 将合并选项插入到原 Keyword 位置
        newOptions.splice(keywordIndex, 0, mergedOption);
        
        // 调整选中状态
        let newSelectedIndex = currentSelectedIndex;
        if (currentSelectedIndex === keywordIndex || currentSelectedIndex === semanticIndex) {
          // 如果原来选中的是 Keyword 或 Semantic，现在选中合并选项
          newSelectedIndex = keywordIndex;
        } else if (currentSelectedIndex > Math.max(keywordIndex, semanticIndex)) {
          // 如果原来选中的在两个选项之后，需要调整位置（因为删除了一个选项）
          newSelectedIndex = currentSelectedIndex - 1;
        } else if (currentSelectedIndex > Math.min(keywordIndex, semanticIndex)) {
          // 如果原来选中的在两个选项之间，需要调整位置
          newSelectedIndex = currentSelectedIndex - 1;
        }
        
        return { options: newOptions, selectedIndex: newSelectedIndex };
      }
      
      // 如果不需要合并，返回原始选项
      return { options, selectedIndex: currentSelectedIndex };
    }
  // 检测是否存在 Standard_description 字段
  const hasStandardDesc = computed(() => {
    return rows.value.some(item => {
      // 检查直接字段或 llm_response 中的字段
      return item.Standard_description || 
             (item.llm_response && item.llm_response.Standard_description);
    });
  });

  const rowModels = computed(() => {
    console.log('[DEBUG RENDER] Computing rowModels, rows.value:', rows.value.length, rows.value);
    console.log('[DEBUG RENDER] hasStandardDesc:', hasStandardDesc.value);
    
    // 日志：by user 数据
    if (props.invoice && props.invoice.llm_itemlist_accounting_mapping_response_by_user) {
      let byUserRaw = props.invoice.llm_itemlist_accounting_mapping_response_by_user;
      try {
        const byUserObj = typeof byUserRaw === 'string' ? JSON.parse(byUserRaw) : byUserRaw;
        console.log('[DEBUG RENDER] [byUser] 当前 by user 数据:', byUserObj);
      } catch (e) {
        console.warn('[DEBUG RENDER] [byUser] 解析失败:', e, byUserRaw);
      }
    }
    const result = rows.value.map((item, rowPosition) => {
      const model = buildRowModel(item, rowPosition);
      // 日志：每行来源
      if (item.llm_response_by_user) {
        console.log(`[DEBUG RENDER] 行 ${rowPosition} 来源: 用户 by user`, item.llm_response_by_user);
      } else {
        console.log(`[DEBUG RENDER] 行 ${rowPosition} 来源: AI`, item);
      }
      return model;
    });
    // 🔥 验证 uniqueId 的唯一性
    const uniqueIds = result.map(rm => rm.uniqueId);
    const duplicates = uniqueIds.filter((id, index) => uniqueIds.indexOf(id) !== index);
    if (duplicates.length > 0) {
      console.error('[DEBUG RENDER] ❌ 发现重复的 uniqueId:', duplicates);
    } else {
      console.log('[DEBUG RENDER] ✅ 所有 uniqueId 都是唯一的');
    }
    console.log('[DEBUG RENDER] rowModels result:', result.length, result);
    console.log('[DEBUG RENDER] uniqueIds:', uniqueIds);
    return result;
  });
  const addingManual = ref(false);
  const manualDraft = ref({ index:'', name:'', amount:'', accounting:'', ocr:'', description:'', standardDesc:'', projectCode:'' });
  const isEditable = () => props.invoice.__userInputEnabled !== false;

  // ======================= CN Description(User) 序号输入快速选择支持 =======================
  // 数字输入缓冲（全局共享，只作用于当前聚焦的下拉）
  const descIndexBuffer = ref('');
  let descIndexTimer = null;
  const DESC_INPUT_TIMEOUT = 1200; // ms

  function clearDescIndexBuffer() {
    descIndexBuffer.value = '';
    if (descIndexTimer) { clearTimeout(descIndexTimer); descIndexTimer = null; }
  }

  function scheduleApply(selectEl, formRef, indexed) {
    if (descIndexTimer) clearTimeout(descIndexTimer);
    descIndexTimer = setTimeout(()=> {
      applyDescIndexBuffer(selectEl, formRef, indexed, true);
    }, DESC_INPUT_TIMEOUT);
  }

  function applyDescIndexBuffer(selectEl, formRef, indexed, allowAutoPad=false) {
    let code = descIndexBuffer.value;
    if (!code) return;
    if (allowAutoPad && code.length < 3) {
      code = code.padStart(3,'0');
    }
    const target = indexed.find(o => o.code === code);
    if (target) {
      formRef.description = target.value; // 更新表单模型
      // 同步 select 的 value
      if (selectEl) {
        selectEl.value = target.value;
        // 触发原有 onChange 逻辑（若存在）
        const evt = new Event('change', { bubbles:true });
        selectEl.dispatchEvent(evt);
      }
    }
    clearDescIndexBuffer();
  }

  function handleDescIndexKey(e, selectEl, formRef, indexed) {
    // 仅在编辑模式和可编辑时响应
    if (!editMode.value || !isEditable()) return;
    const k = e.key;
    if (/^[0-9]$/.test(k)) {
      descIndexBuffer.value += k;
      // 即时选择：每次输入后尝试按左补零 3 位编码选择（不清空缓冲，允许继续输入覆盖）
      let provisional = descIndexBuffer.value;
      if (provisional.length < 3) provisional = provisional.padStart(3,'0');
      const target = indexed.find(o => o.code === provisional);
      if (target) {
        formRef.description = target.value;
        if (selectEl) {
          selectEl.value = target.value;
          const evt = new Event('change', { bubbles:true });
          selectEl.dispatchEvent(evt);
        }
      }
      if (descIndexBuffer.value.length >= 3) {
        clearDescIndexBuffer();
      } else {
        scheduleApply(selectEl, formRef, indexed);
      }
      e.preventDefault();
    } else if (k === 'Enter') {
      applyDescIndexBuffer(selectEl, formRef, indexed, true);
      e.preventDefault();
    } else if (k === 'Backspace') {
      if (descIndexBuffer.value) {
        descIndexBuffer.value = descIndexBuffer.value.slice(0, -1);
        scheduleApply(selectEl, formRef, indexed);
        e.preventDefault();
      }
    } else if (k === 'Escape') {
      clearDescIndexBuffer();
    }
  }
  


    // Edit mode & form
    const editMode = ref(false);
  const editForm = ref({}); // { [index]: { amount, accounting (code), ocr, description } }
    const submitToastVisible = ref(false);
    let submitToastTimer = null;

    function buildInitialByUser() {
      const raw = props.invoice.llm_itemlist_accounting_mapping_response_by_user;
      let preservedConfirmedTime = null;
      let preservedConfirmedAt = null;
      
      console.log('[BUILD_INITIAL] 🔍 buildInitialByUser开始 - 原始raw数据:', raw);
      
      // 只保留首次确认时间，其他数据全部清空
      if (raw) {
        try {
          const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (obj && typeof obj === 'object') {
            console.log('[BUILD_INITIAL] 📋 解析到的现有数据:', JSON.stringify(obj, null, 2));
            console.log('[BUILD_INITIAL] 🗂️ 现有content数量:', Array.isArray(obj.content) ? obj.content.length : '无content数组');
            
            // 只保留确认时间相关字段
            preservedConfirmedTime = obj.Confirmed_time || null;
            preservedConfirmedAt = obj.confirmed_at || null;
            
            console.log('[BUILD_INITIAL] ⏰ 保留的确认时间:', { preservedConfirmedTime, preservedConfirmedAt });
          }
        } catch {}
      }
      
      // 返回新的结构，只保留首次确认时间，content完全清空
      const result = { content: [] };
      console.log('[BUILD_INITIAL] ⚠️ 警告：content数组被完全清空！');
      if (preservedConfirmedTime !== null) result.Confirmed_time = preservedConfirmedTime;
      if (preservedConfirmedAt !== null) result.confirmed_at = preservedConfirmedAt;
      
      console.log('[BUILD_INITIAL] 📤 返回结果:', JSON.stringify(result, null, 2));
      return result;
    }

    function ensureEntry(byUser, idx, itemName = '', rowPosition = -1, contentHash = '') {
      if (!Array.isArray(byUser.content)) byUser.content = [];
      
      let targetEntry = null;
      
      // 确保索引为字符串（类型安全防护）
      const safeIdx = String(idx || '');
      
      // 方法1: 优先通过解析后的索引 + 内容哈希匹配
      const parsedIdx = parseIndexValue(safeIdx);
      if (parsedIdx && contentHash) {
        targetEntry = byUser.content.find(e => {
          const lr = e?.llm_response_by_user;
          if (!lr) return false;
          const storedParsed = parseIndexValue(lr.InvoiceItemIndex);
          const storedHash = lr.ContentHash || '';
          return storedParsed === parsedIdx && storedHash === contentHash;
        });
        console.log(`[DEBUG ENSURE] 方法1 - 索引+哈希匹配: idx=${idx}, parsedIdx=${parsedIdx}, hash=${contentHash}, found=${!!targetEntry}`);
      }
      
      // 方法2: 直接索引 + 内容哈希匹配（回退）
      if (!targetEntry && contentHash) {
        targetEntry = byUser.content.find(e => {
          const lr = e?.llm_response_by_user;
          if (!lr) return false;
          const storedHash = lr.ContentHash || '';
          return lr.InvoiceItemIndex === safeIdx && storedHash === contentHash;
        });
        console.log(`[DEBUG ENSURE] 方法2 - 直接索引+哈希匹配: idx=${safeIdx}, hash=${contentHash}, found=${!!targetEntry}`);
      }
      
      // 方法3: 仅通过解析后的索引匹配（兼容旧数据，没有哈希）
      if (!targetEntry && parsedIdx) {
        targetEntry = byUser.content.find(e => {
          const lr = e?.llm_response_by_user;
          if (!lr) return false;
          const storedParsed = parseIndexValue(lr.InvoiceItemIndex);
          const storedHash = lr.ContentHash || '';
          // 只匹配没有哈希的旧数据，避免和新数据冲突
          return storedParsed === parsedIdx && !storedHash;
        });
        console.log(`[DEBUG ENSURE] 方法3 - 仅解析索引匹配(旧数据): idx=${safeIdx}, parsedIdx=${parsedIdx}, found=${!!targetEntry}`);
      }
      
      // 方法4: 直接索引匹配（兼容旧数据）
      if (!targetEntry) {
        targetEntry = byUser.content.find(e => {
          const lr = e?.llm_response_by_user;
          if (!lr) return false;
          const storedHash = lr.ContentHash || '';
          // 只匹配没有哈希的旧数据
          return lr.InvoiceItemIndex === safeIdx && !storedHash;
        });
        console.log(`[DEBUG ENSURE] 方法4 - 直接索引匹配(旧数据): idx=${safeIdx}, found=${!!targetEntry}`);
      }
      
      // 方法5: 如果都失败，创建新entry
      if (!targetEntry) {
        targetEntry = { 
          llm_response_by_user: { 
            InvoiceItemIndex: safeIdx,
            ContentHash: contentHash || ''
          } 
        };
        byUser.content.push(targetEntry);
        console.log(`[DEBUG ENSURE] 方法5 - 创建新条目: idx=${safeIdx}, hash=${contentHash}`);
      } else if (contentHash && !targetEntry.llm_response_by_user.ContentHash) {
        // 为旧条目补充哈希值
        targetEntry.llm_response_by_user.ContentHash = contentHash;
        console.log(`[DEBUG ENSURE] 为现有条目补充哈希: idx=${safeIdx}, hash=${contentHash}`);
      }
      
      return targetEntry.llm_response_by_user;
    }

    const ACCOUNTING_DROPDOWN_OPTIONS = [
      '',
      '[419100]-[Deposit]',
      '[445664]-[VAT deductible]',
      '[445660]-[VAT deductible on purchase]',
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

    function initEditForm() {
      // 🔥 保存现有的编辑数据，避免用户选择丢失
      const existingForm = { ...editForm.value };
      console.log('[DEBUG INIT] 保存现有编辑数据:', existingForm);
      
      editForm.value = {};
      rowModels.value.forEach((rm, rowIndex) => {
        const user = rm.item.llm_response_by_user || {};
        const aiAmount = rm.item.InvoiceItemAmount || rm.item['InvoiceItemAmount(Pre-tax)'] || '';
        const userAmount = user['InvoiceItemAmount(User)'] || '';
        const sel = rm.options[rm.selectedIndex];
        const aiBase = sel ? sel.displayBase : '';
        const ocrUser = user['Original OCR text line'];
        // 🌏 使用发票的region_country字段处理OCR显示值
        const regionCountry = props.invoice?.region_country || 'HK';
        const ocrRaw = getOcrDisplayValue(rm.item, regionCountry, props.invoice?.invoice_id);
        const descUser = user['Description(User)'];
        
        // 🔥 获取现有的编辑数据
        const existingData = existingForm[rm.uniqueId];
        
        // 🔥 优先级：现有编辑数据 > 用户确认数据 > AI数据
        const userAccounting = user['accounting.Accounting_Item_No.(User)'];
        let finalAccountingVal = '';
        
        if (existingData?.accounting) {
          // 第一优先：保留现有编辑中的选择
          finalAccountingVal = existingData.accounting;
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 保留现有编辑选择:`, finalAccountingVal);
        } else if (userAccounting && ACCOUNTING_DROPDOWN_OPTIONS.includes(userAccounting)) {
          // 第二优先：用户已确认的数据
          finalAccountingVal = userAccounting;
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 使用用户确认数据:`, finalAccountingVal);
        } else if (ACCOUNTING_DROPDOWN_OPTIONS.includes(aiBase)) {
          // 第三优先：AI推荐的数据
          finalAccountingVal = aiBase;
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 使用AI推荐数据:`, finalAccountingVal);
        } else {
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 无可用数据，使用空值`);
        }
        
        // Standard description 数据处理
        const aiStandardDesc = rm.item.Standard_description || (rm.item.llm_response && rm.item.llm_response.Standard_description) || '';
        const userStandardDesc = user['Standard_description(User)'];
        let finalStandardDesc = '';
        
        if (existingData?.standardDesc) {
          // 第一优先：保留现有编辑中的输入
          finalStandardDesc = existingData.standardDesc;
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 保留现有标准描述编辑:`, finalStandardDesc);
        } else if (userStandardDesc !== undefined) {
          // 第二优先：用户已确认的数据
          finalStandardDesc = userStandardDesc;
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 使用用户确认标准描述:`, finalStandardDesc);
        } else if (aiStandardDesc) {
          // 第三优先：AI推荐的数据
          finalStandardDesc = aiStandardDesc;
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 使用AI推荐标准描述:`, finalStandardDesc);
        } else {
          console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition}: 无标准描述数据，使用空值`);
        }

        // 🔥 使用 uniqueId 确保每行都有独立的编辑表单数据
        editForm.value[rm.uniqueId] = {
          amount: existingData?.amount || userAmount || aiAmount || '',
          accounting: finalAccountingVal,
          projectCode: (existingData && Object.prototype.hasOwnProperty.call(existingData,'projectCode')) ? existingData.projectCode : (user.ProjectCode !== undefined ? user.ProjectCode : ''),
          ocr: existingData?.ocr || ocrUser || ocrRaw || '',
          description: existingData?.description || (descUser !== undefined ? descUser : (ocrRaw || '')),
          standardDesc: finalStandardDesc
        };
        
        console.log(`[DEBUG INIT] 行 ${rm.index} 位置 ${rm.rowPosition} uniqueId ${rm.uniqueId} 最终表单数据:`, editForm.value[rm.uniqueId]);
      });
    }

    function startTimerAndMark() {
      if (timerStarted.value || confirmed.value) {
        console.log('[Timer] startTimerAndMark called but skipped - timerStarted:', timerStarted.value, 'confirmed:', confirmed.value);
        return;
      }
      console.log('[Timer] Starting timer - existingSeconds:', existingSeconds, 'current seconds:', seconds.value);
      startTimer();
      timerStarted.value = true;
      console.log('[Timer] Timer started successfully - timerStarted:', timerStarted.value);
      
      // 如果已确认，停止可见性观察
      if (confirmed.value && visibilityObserver) {
        visibilityObserver.disconnect();
        visibilityObserver = null;
        console.log('[Timer] Confirmed - stopped visibility observer');
      }
    }

    function enterEdit() {
      if (!isEditable()) return;
      console.log('\n🔄 [EDIT_MODE] 进入编辑模式 - Review按钮被点击');
      
      // 🔧 修复：安全地处理可能是对象或字符串的数据
      const byUserData = props.invoice.llm_itemlist_accounting_mapping_response_by_user;
      let byUserPreview = 'null';
      if (byUserData) {
        if (typeof byUserData === 'string') {
          byUserPreview = byUserData.substring(0, 200) + '...';
        } else {
          byUserPreview = JSON.stringify(byUserData).substring(0, 200) + '...';
        }
      }
      
      console.log('[EDIT_MODE] 当前数据状态:', {
        addingManual: addingManual.value,
        manualDraftName: manualDraft.value.name,
        existingByUser: byUserPreview,
        byUserType: typeof byUserData
      });
      
      if (!confirmed.value && !timerStarted.value) startTimerAndMark();
      initEditForm();
      editMode.value = true;
      
      console.log('[EDIT_MODE] ✅ 编辑模式已激活');
    }
    function cancelEdit() { 
      console.log('\n🚫 [EDIT_MODE] 取消编辑模式');
      editMode.value = false; 
    }

    // mapCodeToBase no longer needed for dropdown; but keep minimal fallback
    function mapCodeToBase(code, rm) {
      return code || '';
    }

    function applyEditFormToByUser(byUser, firstConfirm) {
      // � 保留新增行数据，只清空其他数据
      console.log('  🔄 [applyEditFormToByUser] 保留新增行，重建其他content数据...');
      console.log('  历史content行数:', byUser.content ? byUser.content.length : 0);
      
      // 🔧 保留所有新增行数据（以 User.Add_ 开头的）
      const preservedNewRows = [];
      if (Array.isArray(byUser.content)) {
        byUser.content.forEach(entry => {
          const lr = entry?.llm_response_by_user;
          if (lr && lr.InvoiceItemIndex && lr.InvoiceItemIndex.toString().startsWith('User.Add_')) {
            preservedNewRows.push(entry);
            console.log('  💾 [保留新增行]:', lr.InvoiceItemIndex, '名称:', lr['InvoiceItemName(User)'] || lr.InvoiceItemName);
          }
        });
      }
      
      byUser.content = [...preservedNewRows]; // 先放入保留的新增行
      console.log('  保留的新增行数量:', preservedNewRows.length);
      console.log('  重建后初始content行数:', byUser.content.length);
      
      rowModels.value.forEach((rm, rowIndex) => {
        const f = editForm.value[rm.uniqueId]; // 🔥 使用 uniqueId
        if (!f) return;
        const itemName = rm.item.InvoiceItemName || (rm.item.llm_response && rm.item.llm_response.InvoiceItemName) || '';
        const saveIndex = String(generateSaveIndex(rm.item));
        const contentHash = createSafeContentHash(rm.item);
        const lr = ensureEntry(byUser, saveIndex, itemName, rowIndex, contentHash);
        
        // 🔥 新增：VAT_item 字段 1:1 继承
        if (rm.item.VAT_item !== undefined) {
          lr['VAT_item'] = rm.item.VAT_item;
          console.log(`[VAT_ITEM] 继承 VAT_item 字段: ${rm.item.VAT_item} for index ${rm.item.InvoiceItemIndex || rm.item.InvoiceItemIndex_v2}`);
        }
        
        if (!lr.InvoiceItemAmount) {
          const aiAmount = rm.item.InvoiceItemAmount || rm.item['InvoiceItemAmount(Pre-tax)'] || '';
          if (aiAmount) lr.InvoiceItemAmount = aiAmount;
        }
        lr['InvoiceItemAmount(User)'] = f.amount || '';
        if (f.accounting !== '') {
          const mappedBase = mapCodeToBase(f.accounting, rm);
          lr['accounting.Accounting_Item_No.(User)'] = mappedBase;
        }
        lr['Original OCR text line'] = f.ocr || '';
        lr['Description(User)'] = f.description || '';
        // Standard description(User) 处理
        if (hasStandardDesc.value && f.standardDesc !== undefined) {
          lr['Standard_description(User)'] = f.standardDesc || '';
        }
        // Project Code 写入 (允许空字符串)
        if (f.projectCode !== undefined) {
          lr['ProjectCode'] = (f.projectCode || '').trim();
        }
        if (firstConfirm && !lr['accounting.Accounting_Item_No.']) {
          const sel = rm.options[rm.selectedIndex];
          if (sel) lr['accounting.Accounting_Item_No.'] = sel.displayFull;
        }
        if (!lr['InvoiceItemName(User)']) {
          const name = rm.item.InvoiceItemName || (rm.item.llm_response && rm.item.llm_response.InvoiceItemName) || '';
          if (name) lr['InvoiceItemName(User)'] = name.split(/\r?\n/)[0].trim();
        }
      });
    }

    function buildAccept(byUser) {
      console.log('  📝 [buildAccept] 开始构建Accept数据...');
      console.log('  当前rowModels数量:', rowModels.value.length);
      
      // 🔥 完全重建content，只基于当前显示的行
      console.log('  🔄 清空历史数据，重建content数组...');
      console.log('  历史content行数:', byUser.content ? byUser.content.length : 0);
      byUser.content = []; // 完全清空历史数据
      console.log('  清空后content行数:', byUser.content.length);
      
      let processedCount = 0;
      let skippedManual = 0;
      let skippedNoSelection = 0;
      
      rowModels.value.forEach((rm, index) => {
        console.log(`  处理第${index + 1}行 (索引${rm.index}):`);
        
        if (rm.isManual) {
          console.log('    ⏭️ 跳过手动行');
          skippedManual++;
          return;
        }
        
        const sel = rm.options[rm.selectedIndex];
        if (!sel) {
          console.log('    ⏭️ 跳过无选择行');
          skippedNoSelection++;
          return;
        }
        
        console.log('    选中的会计科目:', {
          selectedIndex: rm.selectedIndex,
          displayFull: sel.displayFull,
          displayBase: sel.displayBase
        });
        
        const itemName = rm.item.InvoiceItemName || (rm.item.llm_response && rm.item.llm_response.InvoiceItemName) || '';
        const saveIndex = String(generateSaveIndex(rm.item));
        const contentHash = createSafeContentHash(rm.item);
        const lr = ensureEntry(byUser, saveIndex, itemName, index, contentHash);
        console.log('    当前行数据 (处理前):', JSON.stringify(lr, null, 4));
        console.log('    索引信息: 原始=', rm.item.InvoiceItemIndex, 'v2=', rm.item.InvoiceItemIndex_v2, '保存格式=', saveIndex, '哈希=', contentHash);
        
        // 🔥 新增：VAT_item 字段 1:1 继承
        if (rm.item.VAT_item !== undefined) {
          lr['VAT_item'] = rm.item.VAT_item;
          console.log('    💡 继承 VAT_item 字段:', rm.item.VAT_item);
        }
        
        // 金额处理
        const aiAmount = rm.item.InvoiceItemAmount || rm.item['InvoiceItemAmount(Pre-tax)'] || '';
        if (aiAmount) {
          lr.InvoiceItemAmount = aiAmount;
          lr['InvoiceItemAmount(User)'] = aiAmount;
          console.log('    💰 设置金额:', aiAmount);
        }
        
        // 会计科目处理
        lr['accounting.Accounting_Item_No.'] = sel.displayFull;
        lr['accounting.Accounting_Item_No.(User)'] = sel.displayBase; // base without parentheses
        console.log('    📊 设置会计科目:', {
          full: sel.displayFull,
          user: sel.displayBase
        });
        
        // OCR文本处理 - 🌏 使用发票的region_country字段
        const regionCountry = props.invoice?.region_country || 'HK';
        const ocrRaw = getOcrDisplayValue(rm.item, regionCountry, props.invoice?.invoice_id);
        if (ocrRaw) {
          lr['Original OCR text line'] = ocrRaw;
          console.log('    📝 设置OCR文本 (地区:', regionCountry, '):', ocrRaw);
        }
        
        // 描述处理
        if (ocrRaw && (lr['Description(User)'] == null || lr['Description(User)'] === '')) {
          lr['Description(User)'] = ocrRaw;
          console.log('    📄 设置用户描述:', ocrRaw);
        }
        
        // Standard description 处理
        if (hasStandardDesc.value) {
          const aiStandardDesc = rm.item.Standard_description || (rm.item.llm_response && rm.item.llm_response.Standard_description) || '';
          if (aiStandardDesc && (lr['Standard_description(User)'] == null || lr['Standard_description(User)'] === '')) {
            lr['Standard_description(User)'] = aiStandardDesc;
            console.log('    📋 设置标准描述:', aiStandardDesc);
          }
        }
        
        // 项目名称处理
        if (!lr['InvoiceItemName(User)']) {
          const name = rm.item.InvoiceItemName || (rm.item.llm_response && rm.item.llm_response.InvoiceItemName) || '';
          if (name) {
            lr['InvoiceItemName(User)'] = name.split(/\r?\n/)[0].trim();
            console.log('    🏷️ 设置项目名称:', lr['InvoiceItemName(User)']);
          }
        }
        
        console.log('    当前行数据 (处理后):', JSON.stringify(lr, null, 4));
        processedCount++;
      });
      
      console.log('  📊 [buildAccept] 处理统计:', {
        总行数: rowModels.value.length,
        已处理: processedCount,
        跳过手动行: skippedManual,
        跳过无选择行: skippedNoSelection
      });
      
      console.log('  ✅ [buildAccept] Accept数据构建完成');
    }

    function submitToast() {
      submitToastVisible.value = true;
      if (submitToastTimer) clearTimeout(submitToastTimer);
      submitToastTimer = setTimeout(()=> submitToastVisible.value=false, 3000);
    }

    function updateUserInfoKeepFirstTime(byUser) {
      console.log('=== [Accept提交] 用户信息更新开始 ===');
      console.log('当前byUser状态:', JSON.stringify(byUser, null, 2));
      
      // 时间逻辑：只在首次设置
      const isFirstTime = !byUser.Confirmed_time;
      console.log('是否首次确认:', isFirstTime);
      
      if (isFirstTime) {
        const elapsed = stopAndConfirm();
        byUser.Confirmed_time = elapsed;
        byUser.confirmed_at = new Date().toISOString();
        console.log('设置首次确认时间:', {
          Confirmed_time: byUser.Confirmed_time,
          confirmed_at: byUser.confirmed_at
        });
      } else {
        console.log('保持原有确认时间:', {
          Confirmed_time: byUser.Confirmed_time,
          confirmed_at: byUser.confirmed_at
        });
      }
      
      // 用户名逻辑：每次都更新
      const previousUser = byUser.User_Name;
      byUser.User_Name = (window.ssoAuth && window.ssoAuth.getUserDisplayName && window.ssoAuth.getUserDisplayName()) || 'user';
      console.log('用户名更新:', {
        previous: previousUser,
        current: byUser.User_Name,
        changed: previousUser !== byUser.User_Name
      });
      
      console.log('=== [Accept提交] 用户信息更新完成 ===\n');
    }

    function onAcceptAI() {
      // 🚫 Accept功能已禁用
      console.log('🚫 [Accept按钮] Accept功能已被禁用');
      return;
      
      if (processing.value) return;
      if (!isEditable()) return;
      console.log('\n🚀 [Accept按钮] 提交开始 ===========================');
      console.log('时间戳:', new Date().toISOString());
      console.log('Invoice ID:', props.invoice?.invoice_id);
      
      processing.value = true; error.value='';
      try {
        console.log('\n📋 [构建初始数据] buildInitialByUser...');
        let byUser = buildInitialByUser();
        console.log('初始byUser数据:', JSON.stringify(byUser, null, 2));
        
        console.log('\n👤 [更新用户信息] updateUserInfoKeepFirstTime...');
        // 每次都更新用户信息，保持首次确认时间不变
        updateUserInfoKeepFirstTime(byUser);
        
        console.log('\n✅ [构建Accept数据] buildAccept...');
        buildAccept(byUser);
        console.log('Accept构建完成后的byUser:', JSON.stringify(byUser, null, 2));
        // Optimistic local update so Description(User) (and other accepted fields) appear immediately
        try {
          if (Array.isArray(byUser.content)) {
            byUser.content.forEach(entry => {
              const lr = entry && entry.llm_response_by_user;
              if (!lr) return;
              const idx = lr.InvoiceItemIndex;
              const target = rows.value.find(r => (r.InvoiceItemIndex || (r.llm_response_by_user && r.llm_response_by_user.InvoiceItemIndex)) === idx);
              if (target) {
                if (!target.llm_response_by_user) target.llm_response_by_user = {};
                Object.assign(target.llm_response_by_user, lr);
              }
            });
          }
        } catch {}
        console.log('\n🌐 [API提交] 准备发送到后端...');
        console.log('提交的完整数据:', JSON.stringify(byUser, null, 2));
        console.log('数据大小:', JSON.stringify(byUser).length, '字符');
        
        // If already confirmed, do NOT modify existing Confirmed_time / confirmed_at (firstConfirmIfNeeded skipped)
        patchAccountingMapping(props.invoice.invoice_id, byUser).then(updated => {
          console.log('\n✅ [API成功] 后端返回数据:');
          console.log('更新后的invoice:', JSON.stringify(updated, null, 2));
          // 引用替换 + recompute 触发行重建
          try { invoiceRef.value = updated; } catch {}
          try { recompute(); } catch {}
          emit('updated', updated);
          console.log('🎯 [完成] Accept提交成功，触发updated事件');
          console.log('=== [Accept按钮] 提交完成 ===========================\n');
          
          // Custom centered large green success popup (overrides any Element Plus default)
          try {
            const EXISTING_ID = 'accept-success-popup-global';
            const old = document.getElementById(EXISTING_ID);
            if (old) { try { old.remove(); } catch {} }
            const div = document.createElement('div');
            div.id = EXISTING_ID;
            div.textContent = 'Accept succeeded';
            Object.assign(div.style, {
              position:'fixed',
              left:'50%', top:'68px', transform:'translateX(-50%)',
              background:'rgba(217,247,229,0.9)', // light green with transparency
              color:'#145a32',
              padding:'14px 32px',
              fontSize:'16px',
              fontWeight:'500',
              borderRadius:'10px',
              border:'1px solid #b2e8cc',
              zIndex:10000,
              boxShadow:'0 6px 18px rgba(0,0,0,0.10)',
              letterSpacing:'0.3px',
              textAlign:'center',
              backdropFilter:'blur(2px)',
              WebkitBackdropFilter:'blur(2px)',
              fontFamily:'-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif'
            });
            // Fade-in animation
            div.style.opacity = '0';
            div.style.transition = 'opacity .25s ease';
            document.body.appendChild(div);
            requestAnimationFrame(()=> { div.style.opacity='1'; });
            setTimeout(()=> {
              div.style.opacity='0';
              setTimeout(()=> { try { div.remove(); } catch {} }, 250);
            }, 3000);
          } catch {}
        }).catch(e=> { 
          console.error('❌ [API错误] Accept提交失败:', e);
          console.error('错误详情:', {
            message: e.message,
            stack: e.stack,
            response: e.response,
            status: e.status
          });
          console.log('=== [Accept按钮] 提交失败 ===========================\n');
          error.value = e.message || 'Failed'; 
        }).finally(()=> processing.value=false);
      } catch(e){ 
        console.error('❌ [外层错误] Accept提交异常:', e);
        console.error('异常详情:', {
          message: e.message,
          stack: e.stack,
          line: e.lineNumber,
          column: e.columnNumber
        });
        console.log('=== [Accept按钮] 提交异常 ===========================\n');
        error.value = e.message || 'Failed outer'; 
        processing.value=false; 
      }
    }

    // 乐观本地写入，使提交后立即反映 User 列
    function applyEditFormOptimistic() {
      try {
        rowModels.value.forEach(rm => {
          const f = editForm.value[rm.uniqueId]; // 🔥 使用 uniqueId
          if (!f) return;
          // 🔥 使用有效索引，但在 llm_response_by_user 中保持原始格式
          const effectiveIdx = getEffectiveIndex(rm.item);
          if (!rm.item.llm_response_by_user) rm.item.llm_response_by_user = { InvoiceItemIndex: effectiveIdx };
          rm.item.llm_response_by_user['InvoiceItemAmount(User)'] = f.amount || '';
          if (f.accounting) rm.item.llm_response_by_user['accounting.Accounting_Item_No.(User)'] = f.accounting;
          rm.item.llm_response_by_user['Description(User)'] = f.description || '';
          // Standard description(User) 乐观更新
          if (hasStandardDesc.value && f.standardDesc !== undefined) {
            rm.item.llm_response_by_user['Standard_description(User)'] = f.standardDesc || '';
          }
          // Project Code 乐观更新
          if (f.projectCode !== undefined) {
            rm.item.llm_response_by_user['ProjectCode'] = (f.projectCode || '').trim();
          }
          if (!rm.item.llm_response_by_user['InvoiceItemName(User)']) {
            const name = rm.item.InvoiceItemName || (rm.item.llm_response && rm.item.llm_response.InvoiceItemName) || '';
            if (name) rm.item.llm_response_by_user['InvoiceItemName(User)'] = name.split(/\r?\n/)[0].trim();
          }
        });
      } catch(e){ console.warn('[AccountingMapping][optimistic submit] failed', e); }
    }

    function submitEdit() {
      if (processing.value) return;
      if (!isEditable()) return;
      console.log('\n🚀 [Submit编辑] 提交开始 ===========================');
      console.log('时间戳:', new Date().toISOString());
      
      processing.value = true; error.value='';
      try {
        console.log('\n📋 [构建初始数据] buildInitialByUser...');
        let byUser = buildInitialByUser();
        console.log('初始byUser数据:', JSON.stringify(byUser, null, 2));
        
        console.log('\n👤 [更新用户信息] updateUserInfoKeepFirstTime...');
        updateUserInfoKeepFirstTime(byUser);
        
        console.log('\n📝 [应用表单数据] applyEditFormToByUser...');
        applyEditFormToByUser(byUser, false); // 不是首次确认
        console.log('表单应用完成后的byUser:', JSON.stringify(byUser, null, 2));
        
        // 处理新增行（如果存在且正在添加中）
        if (addingManual.value && manualDraft.value.name && manualDraft.value.name.trim()) {
          console.log('\n➕ [新增行处理] 检测到正在添加的新行...');
          console.log('[新增行处理] 当前manualDraft数据:', JSON.stringify(manualDraft.value, null, 2));
          
          const md = manualDraft.value;
          const newEntry = {
            llm_response_by_user: {
              InvoiceItemIndex: md.index || '',
              InvoiceItemName: md.name.trim(),
              'InvoiceItemName(User)': md.name.trim(),
              InvoiceItemAmount: md.amount || '',
              'InvoiceItemAmount(User)': md.amount || '',
              'accounting.Accounting_Item_No.(User)': md.accounting || '',
              'Original OCR text line': '', // 新增行OCR为空
              'Description(User)': md.description || '',
              // Standard description(User) - 如果存在该功能
              ...(hasStandardDesc.value && { 'Standard_description(User)': md.standardDesc || '' }),
              // Project Code 字段
              'ProjectCode': md.projectCode || ''
            }
          };
          
          if (!Array.isArray(byUser.content)) byUser.content = [];
          byUser.content.push(newEntry);
          console.log('[新增行处理] ✅ 新增中的行已添加:', JSON.stringify(newEntry, null, 2));
        } else {
          console.log('\n➕ [新增行处理] 没有正在添加的新行');
        }
        
        console.log('\n📊 [最终检查] byUser.content最终状态:');
        if (Array.isArray(byUser.content)) {
          byUser.content.forEach((entry, i) => {
            const lr = entry?.llm_response_by_user;
            console.log(`  行${i}: ${lr?.InvoiceItemIndex} - ${lr?.['InvoiceItemName(User)'] || lr?.InvoiceItemName || '(无名称)'}`);
          });
        }
        
        applyEditFormOptimistic();
        console.log('\n🌐 [API提交] 准备发送到后端...');
        console.log('提交的完整数据:', JSON.stringify(byUser, null, 2));
        
        patchAccountingMapping(props.invoice.invoice_id, byUser).then(updated => {
          console.log('\n✅ [API成功] Submit编辑后端返回数据:');
          console.log('更新后的invoice:', JSON.stringify(updated, null, 2));
          
          // 如果有新增行，关闭新增界面
          if (addingManual.value) {
            console.log('🔄 [新增行] 关闭新增界面，清空草稿数据');
            addingManual.value = false;
            manualDraft.value = { index:'', name:'', amount:'', accounting:'', ocr:'', description:'', standardDesc:'', projectCode:'' };
          }
          
          try { invoiceRef.value = updated; } catch {}
          try { recompute(); } catch {}
          emit('updated', updated);
          editMode.value = false;
          submitToast();
          console.log('🎯 [完成] Submit编辑提交成功');
          console.log('=== [Submit编辑] 提交完成 ===========================\n');
        }).catch(e=> { 
          console.error('❌ [API错误] Submit编辑提交失败:', e);
          console.error('错误详情:', {
            message: e.message,
            stack: e.stack,
            response: e.response,
            status: e.status
          });
          console.log('=== [Submit编辑] 提交失败 ===========================\n');
          error.value = e.message || 'Failed'; 
        }).finally(()=> processing.value=false);
      } catch(e){ 
        console.error('❌ [外层错误] Submit编辑提交异常:', e);
        console.error('异常详情:', {
          message: e.message,
          stack: e.stack,
          line: e.lineNumber,
          column: e.columnNumber
        });
        console.log('=== [Submit编辑] 提交异常 ===========================\n');
        error.value = e.message || 'Failed outer'; 
        processing.value=false; 
      }
    }

    // Manual add remains same

    function beginAddManual() {
      if (addingManual.value) return;
      if (!isEditable()) return;
      
      console.log('[ADD_MANUAL] 🆕 开始添加新行');
      
      // 清空之前的错误信息
      error.value = '';
      
      // 初始化草稿数据
      manualDraft.value = { 
        index: nextManualIndex(rows.value), 
        name:'', 
        amount:'', 
        accounting:'', 
        ocr:'', 
        description:'', 
        standardDesc:'',
        projectCode:''
      };
      
      console.log('[ADD_MANUAL] 新行索引:', manualDraft.value.index);
      addingManual.value = true;
    }
    function cancelAddManual() { 
      addingManual.value = false;
      // 清空草稿数据
  manualDraft.value = { index:'', name:'', amount:'', accounting:'', ocr:'', description:'', standardDesc:'', projectCode:'' };
    }

    // restoreAIItemName removed per requirement

    function addKeywordForRow(rm) {
      const ks = window.keywordSelector;
      if (!ks) { console.warn('[Keyword] keywordSelector not available'); return; }
      // Priority: user override value (live), else current AI selection
      let accountingBase = '';
      const userOverride = rm.item.llm_response_by_user && rm.item.llm_response_by_user['accounting.Accounting_Item_No.(User)'];
      if (userOverride && userOverride.trim()) {
        accountingBase = userOverride.trim();
      } else {
        const selected = rm.options[rm.selectedIndex];
        accountingBase = selected ? selected.displayBase : '';
      }
      
      // 🔧 修复关键词生成时的 Item Name 优先级
      const itemNameForKeyword = rm.item.llm_response_by_user?.['InvoiceItemName(User)'] || 
                                rm.item.llm_response_by_user?.InvoiceItemName || 
                                rm.item.InvoiceItemName || 
                                '';
      const keyword = sanitizeItemName(itemNameForKeyword);
      console.log(`[FIX KEYWORD] 行 ${rm.index} 关键词生成使用名称: "${itemNameForKeyword}" -> 关键词: "${keyword}"`);
      
      if (typeof ks.prefillAndOpen === 'function') {
        ks.prefillAndOpen(keyword, accountingBase);
        return;
      }
      // Fallback: legacy DOM probing (兼容旧缓存)
      try { ks.open && ks.open(); } catch {}
      setTimeout(()=>{
        try {
          const addBtn = document.getElementById('addBtn');
          if (addBtn) addBtn.click();
          setTimeout(()=>{
            const kwEl = document.getElementById('addKeywordInput');
            const acctEl = document.getElementById('addAccountingSelect');
            if (kwEl) { kwEl.value = keyword; kwEl.dispatchEvent(new Event('input',{bubbles:true})); }
            if (acctEl && accountingBase) {
              acctEl.value = accountingBase; acctEl.dispatchEvent(new Event('change',{bubbles:true}));
            }
          }, 40);
        } catch(e){ console.warn('[Keyword fallback] failed', e); }
      }, 20);
    }

    const totalAmount = computed(()=> calculateAmountTotal(rows.value));
    const formattedTotal = computed(()=> {
      const v = totalAmount.value;
      if (Number.isNaN(v)) return '0.00';
      return Math.abs(v) >= 1000
        ? v.toLocaleString(undefined,{ minimumFractionDigits:2, maximumFractionDigits:2 })
        : v.toFixed(2);
    });

    // 基于可见性的计时器控制
    const tableContainerEl = ref(null);
    let visibilityObserver = null;
    
    function setupVisibilityObserver() {
      if (confirmed.value) return;
      if (visibilityObserver) { 
        visibilityObserver.disconnect(); 
        visibilityObserver = null; 
      }
      if (!tableContainerEl.value) return;
      
      visibilityObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            // 表格可见时启动/恢复计时器
            console.log('[Timer] Table visible - starting/resuming timer');
            if (!timerStarted.value) {
              startTimerAndMark();
            } else {
              resumeTimer();
            }
          } else {
            // 表格不可见时暂停计时器
            console.log('[Timer] Table hidden - pausing timer');
            pauseTimer();
          }
        });
      }, { 
        threshold: 0.25, // 25% 可见时触发
        rootMargin: '0px'
      });
      
      visibilityObserver.observe(tableContainerEl.value);
    }
    
    onMounted(() => {
      // 延迟设置观察器，确保DOM已渲染
      setTimeout(() => {
        setupVisibilityObserver();
      }, 100);
    });
    
    onBeforeUnmount(() => {
      if (visibilityObserver) {
        visibilityObserver.disconnect();
        visibilityObserver = null;
      }
      if (submitToastTimer) clearTimeout(submitToastTimer);
      try { window.removeEventListener('invoice-refresh-done', __onInvoiceRefresh); } catch {}
      try { window.removeEventListener('storecode-updated', __onStorecodeUpdated); } catch {}
    });

    function renderHeader() {
      const Btn = (window.ElementPlus && window.ElementPlus.ElButton) || 'button';
      // 金额比对chip渲染函数
      function renderAmountChip() {
        const cmp = comparison.value;
        
        if (cmp.unavailable) {
          return h('span', { class:'amount-compare-chip unavailable', style:'margin:0 12px;padding:4px 8px;border-radius:3px;font-size:11px;font-weight:500;font-family:\'Microsoft YaHei\', \'黑体\', \'SimHei\', Arial, sans-serif;background:transparent;color:#222;display:flex;align-items:center;justify-content:flex-start;' }, 'Amount comparison unavailable');
        }
        
        const chipBaseStyle = 'padding:4px 8px;border-radius:3px;font-size:11px;font-weight:500;font-family:\'Microsoft YaHei\', \'黑体\', \'SimHei\', Arial, sans-serif;color:#222;display:flex;align-items:center;justify-content:flex-start;margin-bottom:2px;';
        
        // AI comparison chip
        const aiText = cmp.ai?.comparisonText || cmp.comparisonText || '';
        const aiMatch = cmp.ai?.match !== undefined ? cmp.ai.match : cmp.match;
        const aiChip = h('div', { 
          class:'amount-compare-chip ai-chip', 
          style: chipBaseStyle + `background:transparent;`,
          innerHTML: aiText ? `${aiText} ${aiMatch ? '\u2713' : '\u2717'}` : 'AI data unavailable \u2717'
        });
        
        // User comparison chip
        const userText = cmp.user?.comparisonText || '';
        const userMatch = cmp.user?.match || false;
        const userChip = h('div', { 
          class:'amount-compare-chip user-chip', 
          style: chipBaseStyle + `background:transparent;margin-bottom:0;`,
          innerHTML: userText ? `${userText} ${userMatch ? '\u2713' : '\u2717'}` : 'User data calculating... \u2717'
        });
        
        return h('div', { 
          class:'amount-compare-chips-container', 
          style:'margin:0 12px;display:flex;flex-direction:column;align-items:flex-start;'
        }, [aiChip, userChip]);
      }
  const actionRowColspan = hasStandardDesc.value ? 13 : 11; // 包含 Project Code 列
      const actionRow = h('tr', { class:'acc-action-row' }, [
        h('th', { colspan: actionRowColspan, style:'padding:4px 6px;background:#fafafa;' }, [
          h('div', { style:'display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;' }, [
            // 按钮组
            h('div', { style:'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' }, [
              // Accept按钮已禁用隐藏
              // !editMode.value && h(Btn, { ref: el=> acceptBtnEl.value = el, class:'soft-action-btn', disabled: processing.value || !isEditable(), onClick:onAcceptAI, plain:true, style:`background:#FFC5C5;border:none;color:#222;${(!isEditable()||processing.value)?'opacity:.55;cursor:not-allowed;':''}` }, processing.value? '...' : 'Accept'),
              !editMode.value && h(Btn, { class:'soft-action-btn', disabled: processing.value || !isEditable(), onClick: enterEdit, plain:true, style:`background:#BBDEFB;border:none;color:#222;${(!isEditable()||processing.value)?'opacity:.55;cursor:not-allowed;':''}` }, 'Review'),
              editMode.value && h(Btn, { class:'soft-action-btn', disabled: processing.value || !isEditable(), onClick: submitEdit, plain:true, style:`background:#D4F8D4;border:none;color:#222;${(!isEditable()||processing.value)?'opacity:.55;cursor:not-allowed;':''}` }, processing.value? 'Saving...' : 'Submit'),
              editMode.value && h(Btn, { class:'soft-action-btn', disabled: processing.value, onClick: cancelEdit, plain:true, style:'background:#EAEAEA;border:none;color:#222;' }, 'Cancel'),
              error.value && h('span', { style:'color:#e74c3c;margin-left:4px;' }, error.value)
            ]),
            // 金额比对chip插入此处
            renderAmountChip(),
            // 秒数记录
            h('div', { style:'margin-left:auto;font-size:11px;color:#555;display:flex;align-items:center;gap:4px;min-width:42px;' }, [ h('span', { style:'opacity:.85;' }, '⏱'), h('span', {}, seconds.value + 's') ])
          ])
        ])
      ]);
      // 只保留表头，不渲染chip
      const titleRowCells = [
        h('th', { colspan: 2, style:'text-align:left;' }, 'Item Name'),
        h('th', { style:'width:110px;max-width:110px;text-align:left;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\';line-height:1.2;' }, [
          h('span', { style:'display:block;' }, 'Amount'),
          h('span', { style:'display:block;white-space:nowrap;' }, '(' + formattedTotal.value + ')')
        ]),
        h('th', { style:'width:120px;max-width:120px;text-align:left;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\';' }, 'Amount(User)'),
        h('th', { colspan:3, style:'text-align:left;' }, 'Accounting coding/semantic (AI)'),
        h('th', { style:'width:150px;max-width:150px;text-align:left;' }, 'Accounting Item No.(User)'),
        h('th', { style:'width:140px;max-width:160px;text-align:left;' }, 'Project Code'),
        h('th', { style:'width:220px;max-width:260px;text-align:left;' }, 'Original OCR text line'),
        h('th', { style:'width:260px;max-width:320px;text-align:left;' }, 'Description (User)')
      ];

      // 如果存在 Standard_description 字段，添加新的两列
      if (hasStandardDesc.value) {
        titleRowCells.push(
          h('th', { style:'width:220px;max-width:260px;text-align:left;' }, 'Standard description'),
          h('th', { style:'width:220px;max-width:260px;text-align:left;' }, 'Standard description(User)')
        );
      }

      const titleRow = h('tr', {}, titleRowCells);
      return h('thead', {}, [actionRow, titleRow]);
    }

    function renderRow(rm) {
      const userVal = rm.item.llm_response_by_user && rm.item.llm_response_by_user['accounting.Accounting_Item_No.(User)'] || '';
      const aiAmount = rm.item.InvoiceItemAmount || rm.item['InvoiceItemAmount(Pre-tax)'] || '';
      const userAmount = rm.item.llm_response_by_user && rm.item.llm_response_by_user['InvoiceItemAmount(User)'] || '';
      
      // 调试日志：渲染时的用户数据状态
      const logDisplayName = rm.item.llm_response_by_user?.['InvoiceItemName(User)'] || 
                            rm.item.llm_response_by_user?.InvoiceItemName || 
                            rm.item.InvoiceItemName || 
                            rm.index;
      console.log(`[DEBUG RENDER ROW] 渲染行 ${rm.index} (${logDisplayName}):`, {
        有用户数据: !!rm.item.llm_response_by_user,
        用户金额: userAmount,
        用户会计科目: userVal,
        用户描述: rm.item.llm_response_by_user && rm.item.llm_response_by_user['Description(User)'] || '',
        完整用户数据: rm.item.llm_response_by_user
      });
      
      // 🔍 Item Name 详细调试
      const debugDisplayName = rm.item.llm_response_by_user?.['InvoiceItemName(User)'] || 
                              rm.item.llm_response_by_user?.InvoiceItemName || 
                              rm.item.InvoiceItemName || 
                              rm.index;
      console.log(`[DEBUG ITEM_NAME] 行 ${rm.index} Item Name 数据源分析:`, {
        原始InvoiceItemName: rm.item.InvoiceItemName,
        用户InvoiceItemName: rm.item.llm_response_by_user?.InvoiceItemName,
        用户InvoiceItemNameUser: rm.item.llm_response_by_user?.['InvoiceItemName(User)'],
        修复后显示的名称: debugDisplayName,
        是否为新增行: rm.index && rm.index.includes('User.Add')
      });
      // 🔥 使用 uniqueId 确保每行的单选按钮组都是独立的
      const radioName = `ai-coding-${props.invoice.invoice_id}-${rm.uniqueId}`;
      const radioLogName = rm.item.llm_response_by_user?.['InvoiceItemName(User)'] || 
                          rm.item.llm_response_by_user?.InvoiceItemName || 
                          rm.item.InvoiceItemName || 
                          rm.index;
      console.log(`[DEBUG RADIO] Row ${rm.index} 位置 ${rm.rowPosition} (${radioLogName}) -> radioName: ${radioName}`);
      const radioGroup = rm.isManual ? '(Manual)' : h('div', { class:'ai-radio-group' }, rm.options.map((opt,i)=> {
        const baseSpan = h('span', {}, opt.displayBase);
        const SHOW_LABEL = opt.displayBase && opt.displayBase !== '(No AI coding)';
        
        // 处理合并选项的特殊渲染
        if (opt.kind === 'merged') {
          const keywordTag = h('span', { title:'Keyword', style:'display:inline-block;padding:1px 5px;background:#E5F3FF;color:#1B5E86;border:1px solid #B9DDF3;border-radius:10px;font-size:10px;line-height:1.2;' }, 'Keyword');
          const semanticTag = h('span', { style:'display:inline-block;padding:1px 5px;background:#F2E9FF;color:#6042A6;border:1px solid #D8C9F5;border-radius:10px;font-size:10px;line-height:1.2;' }, 'Semantic');
          
          return h('label', { title: opt.displayBase, style:`display:block;font-size:11px;line-height:1.4;${isEditable()?'cursor:pointer;':'cursor:not-allowed;opacity:0.6;'}` }, [
            h('div', { style:'display:flex;align-items:flex-start;' }, [
              h('input', { type:'radio', name:radioName, value: opt.code, checked: i===rm.selectedIndex, disabled: processing.value || !isEditable(), onChange:()=>{ rm.selectedIndex=i; if (editMode.value) { const f = editForm.value[rm.uniqueId]; if (f) { const base = opt.displayBase; if (ACCOUNTING_DROPDOWN_OPTIONS.includes(base)) f.accounting = base; } } }, style:'margin-top:2px;margin-right:6px;' }),
              h('div', { style:'flex:1;' }, [
                h('div', {}, baseSpan),
                h('div', { style:'margin-left:0;margin-top:4px;' }, [
                  keywordTag,
                  h('span', { style:'margin:0 4px;font-size:10px;color:#666;' }, '|'),
                  semanticTag
                ])
              ])
            ])
          ]);
        }
        
        // 处理普通选项的渲染
        let tagSpan = null;
        if (SHOW_LABEL) {
          if (opt.kind === 'primary') {
            tagSpan = h('span', { title:'Keyword', style:'display:inline-block;margin-left:6px;padding:1px 5px;background:#E5F3FF;color:#1B5E86;border:1px solid #B9DDF3;border-radius:10px;font-size:10px;line-height:1.2;' }, 'Keyword');
          } else if (opt.kind === 'semantic') {
            tagSpan = h('span', { style:'display:inline-block;margin-left:6px;padding:1px 5px;background:#F2E9FF;color:#6042A6;border:1px solid #D8C9F5;border-radius:10px;font-size:10px;line-height:1.2;' }, 'Semantic');
          }
        }
        return h('label', { title: opt.displayBase, style:`display:flex;align-items:flex-start;font-size:11px;white-space:nowrap;line-height:1.4;${isEditable()?'cursor:pointer;':'cursor:not-allowed;opacity:0.6;'}` }, [
          h('input', { type:'radio', name:radioName, value: opt.code, checked: i===rm.selectedIndex, disabled: processing.value || !isEditable(), onChange:()=>{ rm.selectedIndex=i; if (editMode.value) { const f = editForm.value[rm.uniqueId]; if (f) { const base = opt.displayBase; if (ACCOUNTING_DROPDOWN_OPTIONS.includes(base)) f.accounting = base; } } }, style:'margin-top:2px;margin-right:6px;' }),
          h('span', { style:'flex:1;' }, [baseSpan, tagSpan])
        ]);
      }));
      // Derive accounting number precedence: user value -> AI selected -> none
      let derivedNumber = '';
      const extractNumber = (str) => {
        if (!str || typeof str !== 'string') return '';
        const m = str.match(/\[(\d{3,})\]/); // capture digits inside first []
        return m ? m[1] : '';
      };
      if (userVal) {
        derivedNumber = extractNumber(userVal);
      }
      if (!derivedNumber) {
        const sel = rm.options && rm.options[rm.selectedIndex];
        if (sel) derivedNumber = extractNumber(sel.displayBase || sel.displayFull || '');
      }
      const addKeywordLabel = derivedNumber ? `Add Keyword to ${derivedNumber}` : 'Add Keyword';
      const addKeywordBtn = !rm.isManual ? h('button', { disabled:!isEditable(), onClick: ()=>addKeywordForRow(rm), style:`background:#B8EFD4;border:1px solid #9edfbf;color:#114d2d;font-size:11px;padding:4px 10px;border-radius:6px;margin-top:4px;${isEditable()?'cursor:pointer;':'cursor:not-allowed;opacity:.6;'} ` }, addKeywordLabel) : null;
      const rowChildren = [];
      
      // 🔧 Item Name 显示逻辑调整：取消多层优先级，仅使用原始字段 (rm.item.InvoiceItemName)
      // 如果原始字段为空，回退显示行索引（rm.index），避免出现空白
      const displayItemName = (rm.item.InvoiceItemName && rm.item.InvoiceItemName !== '')
        ? rm.item.InvoiceItemName
        : (rm.index || '');

      console.log(`[FIX ITEM_NAME] 行 ${rm.index} 现在仅使用原始 InvoiceItemName 显示: "${displayItemName}"`);
      
      // Item Name + button in next line
      rowChildren.push(h('td', { colspan:2, style:'text-align:left;' }, [
        h('div', { style:'line-height:1.3;' }, [ formatAccountingDisplay(rm.index)+'. ', displayItemName ]),
        addKeywordBtn && h('div', { style:'margin-top:2px;' }, [ addKeywordBtn ])
      ]));
  rowChildren.push(h('td', { class:'col-amount-ai', style:'width:110px;max-width:110px;text-align:left;font-variant-numeric:tabular-nums;font-feature-settings:tnum;white-space:nowrap;' }, aiAmount));
      if (editMode.value) {
        const f = editForm.value[rm.uniqueId] || { amount:'' }; // 🔥 使用 uniqueId
  rowChildren.push(h('td', { class:'col-amount-user', style:'width:120px;max-width:120px;text-align:left;vertical-align:top;' }, [ h('textarea', { rows:2, value:f.amount, onInput:e=> f.amount = e.target.value, style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 12px;text-align:left;font-variant-numeric:tabular-nums;font-feature-settings:tnum;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, onBlur:e=>{e.target.style.borderColor="#dcdfe6";} }) ]));
        editForm.value[rm.uniqueId] = f; // 🔥 使用 uniqueId
      } else {
        const amountHas = !!userAmount && String(userAmount).trim() !== '';
        rowChildren.push(h('td', {
          class: amountHas ? 'user-accounting-has user-field-has col-amount-user' : 'col-amount-user',
          style: (amountHas ? 'background:#bbdefb;color:#0d47a1;font-weight:600;' : '') + 'width:120px;max-width:120px;text-align:left;font-variant-numeric:tabular-nums;font-feature-settings:tnum;white-space:nowrap;'
        }, userAmount));
      }
      rowChildren.push(h('td', { colspan:3 }, radioGroup));
      if (editMode.value) {
        const f = editForm.value[rm.uniqueId] || { accounting:'' }; // 🔥 使用 uniqueId
        rowChildren.push(h('td', { style:'background:#f0f0f0;width:150px;max-width:150px;' }, [
          h('select', { class:'new-accounting-item', value:f.accounting, onChange:e=>{ f.accounting = e.target.value; if (!rm.item.llm_response_by_user) rm.item.llm_response_by_user = { InvoiceItemIndex: rm.index }; rm.item.llm_response_by_user['accounting.Accounting_Item_No.(User)'] = f.accounting || ''; }, style:'width:100%;padding:4px;border:1px solid #ddd;border-radius:3px;font-size:13px;' }, [
            ACCOUNTING_DROPDOWN_OPTIONS.map(opt => h('option', { value: opt }, opt === '' ? 'Select accounting item...' : opt))
          ])
        ]));
        editForm.value[rm.uniqueId] = f; // 🔥 使用 uniqueId
      } else {
        const formatted = formatAccountingDisplay(userVal);
        rowChildren.push(h('td', {
          class: userVal? 'user-accounting-has accounting-user-cell':'accounting-user-cell',
          title: formatted || '',
          style: (userVal?'background:#bbdefb;color:#0d47a1;font-weight:600;':'') + 'width:150px;max-width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;'
        }, formatted));
      }
      // Project Code 列（在 Accounting Item No.(User) 与 OCR 之间）
      if (editMode.value) {
        if (!editForm.value[rm.uniqueId]) {
          editForm.value[rm.uniqueId] = { projectCode:'' };
        } else if (!Object.prototype.hasOwnProperty.call(editForm.value[rm.uniqueId], 'projectCode')) {
          editForm.value[rm.uniqueId].projectCode = '';
        }
        const efPC = editForm.value[rm.uniqueId];
        rowChildren.push(h('td', { style:'width:140px;max-width:160px;vertical-align:top;background:#f0f0f0;' }, [
          h('textarea', { rows:2, value: efPC.projectCode, placeholder:'Project Code', onInput:e=> { efPC.projectCode = e.target.value; }, style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 12px;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color .2s;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, onBlur:e=>{e.target.style.borderColor="#dcdfe6";} })
        ]));
      } else {
        const pcVal = rm.item.llm_response_by_user && rm.item.llm_response_by_user.ProjectCode || '';
        const pcHas = !!pcVal && String(pcVal).trim() !== '';
        rowChildren.push(h('td', { class: pcHas ? 'user-accounting-has user-field-has col-project-code':'col-project-code', style: pcHas ? 'background:#bbdefb;color:#0d47a1;font-weight:600;white-space:pre-wrap;width:140px;max-width:160px;word-break:break-word;' : 'width:140px;max-width:160px;white-space:pre-wrap;word-break:break-word;' }, pcVal));
      }
      // Original OCR text line: now always read-only (no editing in Overwrite mode per new requirement)
      // 🌏 使用发票region_country字段处理OCR显示值 - CN地区特殊组合格式
      const regionCountry = props.invoice?.region_country || 'HK';
      const ocrDisplayVal = getOcrDisplayValue(rm.item, regionCountry, props.invoice?.invoice_id);
  rowChildren.push(h('td', { class:'col-ocr', style:'width:120px;max-width:140px;white-space:normal;word-break:break-word;' }, ocrDisplayVal));
      // Description(User) column
      if (editMode.value) {
        const f = editForm.value[rm.uniqueId] || { description:'' }; // 🔥 使用 uniqueId
        
        // 🌏 CN地区使用下拉框，其他地区使用文本框
        if (regionCountry === 'CN') {
          console.log(`[🌏 DESC_DROPDOWN] CN地区 - 渲染描述下拉框，当前值: "${f.description}"`);
          const descriptionOptions = getDescriptionOptions(regionCountry) || [];
          // 构建带序号的选项
            const indexedOptions = descriptionOptions.map((opt, idx) => ({
              value: opt,
              code: String(idx + 1).padStart(3, '0'),
              label: `${String(idx + 1).padStart(3,'0')} ${opt}`
            }));
          rowChildren.push(h('td', { style:'width:160px;max-width:180px;vertical-align:top;' }, [
            h('select', {
              value: f.description || '',
              onChange: e => {
                f.description = e.target.value;
                clearDescIndexBuffer();
              },
              onKeydown: e => handleDescIndexKey(e, e.currentTarget, f, indexedOptions),
              onBlur: () => clearDescIndexBuffer(),
              style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 10px;border:1px solid #dcdfe6;border-radius:4px;color:#303133;background:#fff;transition:border-color .2s;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;'
            }, [
              h('option', { value:'', 'data-code':'' }, '请选择描述...'),
              ...indexedOptions.map(o => h('option', { value:o.value, 'data-code':o.code }, o.label))
            ])
          ]));
        } else {
          // 其他地区保持原有的文本框
          rowChildren.push(h('td', { style:'width:140px;max-width:160px;vertical-align:top;' }, [ 
            h('textarea', { 
              rows:2, 
              value: f.description || '', 
              onInput:e=> f.description = e.target.value, 
              style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 12px;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', 
              onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, 
              onBlur:e=>{e.target.style.borderColor="#dcdfe6";} 
            }) 
          ]));
        }
        editForm.value[rm.uniqueId] = f; // 🔥 使用 uniqueId
      } else {
        const descVal = rm.item.llm_response_by_user && rm.item.llm_response_by_user['Description(User)'] || '';
        const descHas = !!descVal && String(descVal).trim() !== '';
        rowChildren.push(h('td', {
          class: descHas ? 'user-accounting-has user-field-has col-desc' : 'col-desc',
          style: descHas ? 'background:#bbdefb;color:#0d47a1;font-weight:600;white-space:pre-wrap;width:140px;max-width:160px;word-break:break-word;' : 'width:140px;max-width:160px;white-space:pre-wrap;word-break:break-word;'
        }, descVal));
      }

      // Standard description columns (如果存在 Standard_description 字段)
      if (hasStandardDesc.value) {
        // Standard description (AI) column - 只读显示
        const aiStandardDesc = rm.item.Standard_description || (rm.item.llm_response && rm.item.llm_response.Standard_description) || '';
        rowChildren.push(h('td', { 
          class:'col-standard-desc-ai', 
          style:'width:220px;max-width:260px;white-space:normal;word-break:break-word;' 
        }, aiStandardDesc));

        // Standard description(User) column - 可编辑
        if (editMode.value) {
          const f = editForm.value[rm.uniqueId] || { standardDesc:'' }; // 🔥 使用 uniqueId
          rowChildren.push(h('td', { style:'width:220px;max-width:260px;vertical-align:top;' }, [ 
            h('textarea', { 
              rows:2, 
              value: f.standardDesc || '', 
              onInput:e=> f.standardDesc = e.target.value, 
              style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 12px;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', 
              onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, 
              onBlur:e=>{e.target.style.borderColor="#dcdfe6";} 
            }) 
          ]));
          editForm.value[rm.uniqueId] = f; // 🔥 使用 uniqueId
        } else {
          const standardDescVal = rm.item.llm_response_by_user && rm.item.llm_response_by_user['Standard_description(User)'] || '';
          const standardDescHas = !!standardDescVal && String(standardDescVal).trim() !== '';
          rowChildren.push(h('td', {
            class: standardDescHas ? 'user-accounting-has user-field-has col-standard-desc-user' : 'col-standard-desc-user',
            style: standardDescHas ? 'background:#bbdefb;color:#0d47a1;font-weight:600;white-space:pre-wrap;width:220px;max-width:260px;word-break:break-word;' : 'width:220px;max-width:260px;white-space:pre-wrap;word-break:break-word;'
          }, standardDescVal));
        }
      }

      return h('tr', { class: rm.isManual?'manual-row':'' }, rowChildren);
    }

    // Inline Add Row trigger inside table body
    function renderAddTriggerRow() {
      if (addingManual.value || !editMode.value) return null; // 只在编辑模式且非新增状态下显示
      const baseStyle = 'text-align:center;padding:10px;border:1px dashed #ccc;background:#f9f9f9;';
  // 增加 Project Code 列后需要扩展 colspan
  const addRowColspan = hasStandardDesc.value ? 13 : 11;
      return h('tr', { class:'add-row-container' }, [
        h('td', { colspan: addRowColspan, style: baseStyle }, [
          h('button', {
            class:'add-row-button-vue',
            disabled: processing.value || !isEditable(),
            title:'Add New Item',
            onClick: beginAddManual,
            style: `background:#ffffff;color:#333333;border:1px solid #ddd;border-radius:50%;width:30px;height:30px;cursor:${(processing.value||!isEditable())?'not-allowed':'pointer'};font-size:16px;font-weight:600;box-shadow:0 2px 4px rgba(0,0,0,0.18);transition:all .2s;display:inline-flex;align-items:center;justify-content:center;${(processing.value||!isEditable())?'opacity:.55;':''}`
          }, '+')
        ])
      ]);
    }

    // Inline manual draft editing row
    function renderManualInlineRow() {
      if (!addingManual.value) return null;
      const md = manualDraft.value;
      return h('tr', { class:'manual-draft-inline' }, [
        // Item Name (colspan 2)
        h('td', { colspan:2, style:'vertical-align:top;padding:4px;' }, [
          h('div', { style:'font-size:11px;margin-bottom:4px;color:#666;' }, md.index),
          h('textarea', { rows:2, value: md.name, placeholder:'Item Name', onInput:e=> md.name = e.target.value, style:'width:100%;font-size:14px;padding:8px 12px;box-sizing:border-box;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, onBlur:e=>{e.target.style.borderColor="#dcdfe6";} })
        ]),
        // Amount(AI) blank
        h('td', { style:'padding:4px;' }, ''),
        // Amount(User)
        h('td', { style:'padding:4px;vertical-align:top;' }, [ h('textarea', { rows:2, value: md.amount, placeholder:'Amount', onInput:e=> md.amount = e.target.value, style:'width:100%;font-size:14px;padding:8px 12px;box-sizing:border-box;text-align:left;font-variant-numeric:tabular-nums;font-feature-settings:tnum;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, onBlur:e=>{e.target.style.borderColor="#dcdfe6";} }) ]),
        // Accounting coding/semantic (AI) (Manual)
        h('td', { colspan:3, style:'padding:4px;text-align:center;font-size:11px;color:#555;' }, '(Manual)'),
        // Accounting Item No.(User) dropdown (same as edit mode rows)
        h('td', { style:'padding:4px;background:#f0f0f0;' }, [
          h('select', {
            class:'manual-accounting-select',
            value: md.accounting,
            onChange: e => md.accounting = e.target.value,
            style:'width:100%;padding:4px;border:1px solid #ddd;border-radius:3px;font-size:13px;'
          }, [
            ACCOUNTING_DROPDOWN_OPTIONS.map(opt => h('option', { value: opt }, opt === '' ? 'Select accounting item...' : opt))
          ])
        ]),
        // Project Code (manual add, editable textarea)
        h('td', { style:'padding:4px;vertical-align:top;background:#f0f0f0;' }, [
          h('textarea', { rows:2, value: md.projectCode, placeholder:'Project Code', onInput:e=> md.projectCode = e.target.value, style:'width:100%;font-size:14px;padding:8px 12px;box-sizing:border-box;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color .2s;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, onBlur:e=>{e.target.style.borderColor="#dcdfe6";} })
        ]),
        // Original OCR text line (manual add: per requirement stay empty, not editable)
  h('td', { style:'padding:4px;' }, ''),
        // Description(User) + 操作按钮（如果没有 Standard description 列）
        h('td', { style:'padding:4px;vertical-align:top;' }, [
          // 🌏 CN地区使用下拉框，其他地区使用文本框
          (() => {
            const regionCountry = props.invoice?.region_country || 'HK';
            if (regionCountry === 'CN') {
              console.log(`[🌏 MANUAL_DESC] CN地区 - 手动添加行使用描述下拉框`);
              const descriptionOptions = getDescriptionOptions(regionCountry);
              return h('select', { 
                value: md.description || '', 
                onChange: e => {
                  md.description = e.target.value;
                  console.log(`[🌏 MANUAL_DESC] CN地区手动行描述选择: "${e.target.value}"`);
                },
                style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 12px;margin-bottom:6px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;'
              }, [
                h('option', { value: '' }, '请选择描述...'),
                ...descriptionOptions.map(option => h('option', { value: option }, option))
              ]);
            } else {
              return h('textarea', { 
                rows:2, 
                value: md.description, 
                placeholder:'Description (User)', 
                onInput:e=> md.description = e.target.value, 
                style:'width:100%;font-size:14px;padding:8px 12px;line-height:1.4;resize:vertical;min-height:40px;box-sizing:border-box;margin-bottom:6px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', 
                onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, 
                onBlur:e=>{e.target.style.borderColor="#dcdfe6";} 
              });
            }
          })(),
          // 如果没有 Standard description 列，在这里放置操作按钮
          !hasStandardDesc.value && h('div', { style:'display:flex;gap:6px;flex-wrap:wrap;' }, [
            h('button', { disabled: processing.value, onClick: cancelAddManual, style:`background:#EAEAEA;border:none;border-radius:4px;padding:4px 10px;font-size:12px;cursor:${processing.value?'not-allowed':'pointer'};${processing.value?'opacity:.6;':''}` }, 'Cancel')
          ])
        ]),
        
        // Standard description columns (如果存在)
        ...(hasStandardDesc.value ? [
          // Standard description (AI) - 手动添加时为空
          h('td', { style:'padding:4px;' }, ''),
          // Standard description(User) - 可输入 + 操作按钮
          h('td', { style:'padding:4px;vertical-align:top;' }, [
            h('textarea', { rows:2, value: md.standardDesc, placeholder:'Standard description (User)', onInput:e=> md.standardDesc = e.target.value, style:'width:100%;font-size:14px;padding:8px 12px;line-height:1.4;resize:vertical;min-height:40px;box-sizing:border-box;margin-bottom:6px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, onBlur:e=>{e.target.style.borderColor="#dcdfe6";} }),
            h('div', { style:'display:flex;gap:6px;flex-wrap:wrap;' }, [
              h('button', { disabled: processing.value, onClick: cancelAddManual, style:`background:#EAEAEA;border:none;border-radius:4px;padding:4px 10px;font-size:12px;cursor:${processing.value?'not-allowed':'pointer'};${processing.value?'opacity:.6;':''}` }, 'Cancel')
            ])
          ])
        ] : [])
      ]);
    }

    watch(rows, (val) => {
      emit('rows-updated', val); props.invoice.__accountingRowsForCmp = val;
      try {
        const evt = new CustomEvent('accounting-rows-updated', { detail: { invoice_id: props.invoice.invoice_id, ts: Date.now(), count: val.length } });
        window.dispatchEvent(evt);
      } catch {}
    }, { immediate: true });

    return () => h('div', { 
      ref: tableContainerEl,
      class:'accounting-mapping-vue-wrapper', 
      'data-vue-accounting':'true', 
      style:'position:relative;' 
    }, [
      h('table', { class:'accounting-table-vue', style:'width:100%;border-collapse:collapse;font-size:12px;' }, [
        renderHeader(),
        h('tbody', {}, [
          ...rowModels.value.map(renderRow),
          renderAddTriggerRow(),
          renderManualInlineRow()
        ])
      ]),
      submitToastVisible.value && h('div', { style:'position:absolute;top:4px;right:8px;background:rgba(0,0,0,0.8);color:#fff;padding:6px 10px;border-radius:4px;font-size:12px;z-index:10;' }, 'Submitted successfully')
    ]);
  }
};
