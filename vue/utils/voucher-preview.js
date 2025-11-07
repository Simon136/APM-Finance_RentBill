/**
 * Voucher Preview 工具类
 * 负责处理发票凭证预览表格的生成逻辑
 * 支持多种数据源回退和表格格式化
 */

// 导入 Document No. 转换工具函数
import { convertDocumentNoByVoucherType } from './document-converter.js';

/**
 * 生成表格收缩功能的CSS和JavaScript
 * @returns {string} CSS样式和JavaScript函数
 */
function generateTableToggleStyle() {
  return `
    <style>
      /* 详细列默认显示 */
      .detail-column {
        display: table-cell !important;
      }
      
      /* 收缩状态隐藏详细列 */
      .hide-detail-columns .detail-column {
        display: none !important;
      }
      
      /* 收缩按钮样式 */
      .toggle-detail-btn {
        margin-left: 8px;
        padding: 2px 6px;
        background: #f8f9fa;
        border: 1px solid #dee2e6;
        border-radius: 3px;
        cursor: pointer;
        font-size: 11px;
        font-family: monospace;
        color: #6c757d;
        transition: all 0.2s ease;
      }
      
      .toggle-detail-btn:hover {
        background: #e9ecef;
        border-color: #adb5bd;
        color: #495057;
      }
      
      .toggle-detail-btn:active {
        background: #dee2e6;
      }
    </style>
  `;
}

/**
 * HTML 转义函数
 * @param {*} str 需要转义的字符串
 * @returns {string} 转义后的字符串
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>]/g, function(s) {
    switch (s) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      default: return s;
    }
  });
}



/**
 * 格式化发票日期
 * @param {string} ym 年月字符串 (YYYYMM)
 * @returns {string} 格式化的日期 (MM/01/YYYY)
 */
function formatPostingDate(ym) {
  if (!ym || typeof ym !== 'string' || ym.length !== 6) return '';
  const year = ym.slice(0, 4);
  const month = ym.slice(4, 6);
  return `${month}/01/${year}`;
}

/**
 * 从发票数据中提取基本信息
 * @param {Object} invoice 发票对象
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {Object} 包含基本信息的对象
 */
function extractBasicInfo(invoice, voucherType = 'Z2') {
  // 优先从 document_number 字段读取 Document No.
  let docNo = '';
  let storeCode = '';
  let externalDocNo = '';
  let sourceNo = '';
  let currencyCode = '';
  
  // 首先尝试从 llm_storecode_response_by_user.document_number 获取
  try {
    if (invoice.llm_storecode_response_by_user) {
      const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
        ? JSON.parse(invoice.llm_storecode_response_by_user)
        : invoice.llm_storecode_response_by_user;
      
      if (storeObj.document_number) {
        docNo = storeObj.document_number;
        console.log('[VoucherPreview] 使用 document_number 字段:', docNo);
      }
    }
  } catch (e) {
    console.warn('[VoucherPreview] 解析 document_number 失败:', e);
  }
  
  // 如果没有 document_number，按现有优先级获取
  if (!docNo) {
    docNo = invoice.voucher_filename || '';
    console.log('[VoucherPreview] 使用回退逻辑获取 Document No.:', docNo);
  }
  
  // 尝试从 llm_customtext_by_user 获取（如果还没有 Document No.）
  if (invoice.llm_customtext_by_user) {
    try {
      const customObj = typeof invoice.llm_customtext_by_user === 'string'
        ? JSON.parse(invoice.llm_customtext_by_user)
        : invoice.llm_customtext_by_user;
      
      // 只在没有 document_number 时才从 customtext 获取 Document No.
      if (!docNo) {
        docNo = customObj.Document_No || '';
      }
      storeCode = customObj.Store_Code || '';
      externalDocNo = customObj.External_Document_No || '';
      sourceNo = customObj.Source_No || '';
    } catch (e) {
      console.warn('[VoucherPreview] Failed to parse llm_customtext_by_user:', e);
    }
  }
  
  // 如果 llm_customtext_by_user 没有提供数据，尝试从其他来源获取
  if (invoice.llm_storecode_response_by_user) {
    try {
      const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
        ? JSON.parse(invoice.llm_storecode_response_by_user)
        : invoice.llm_storecode_response_by_user;
      
      // 尝试多种可能的字段名格式（基于check.voucher.html的实际实现）
      if (!storeCode) {
        storeCode = storeObj["Store Code"]?.value_by_user || storeObj["Store Code"]?.value ||
                   storeObj.StoreCode?.value_by_user || storeObj.StoreCode?.value || 
                   storeObj.Store_Code?.value_by_user || storeObj.Store_Code?.value || '';
      }
      if (!externalDocNo) {
        externalDocNo = storeObj["External Document No."]?.value_by_user || storeObj["External Document No."]?.value ||
                       storeObj.ExternalDocumentNo?.value_by_user || storeObj.ExternalDocumentNo?.value || 
                       storeObj.External_Document_No?.value_by_user || storeObj.External_Document_No?.value || '';
      }
      if (!sourceNo) {
        sourceNo = storeObj["Source No."]?.value_by_user || storeObj["Source No."]?.value ||
                  storeObj.SourceNo?.value_by_user || storeObj.SourceNo?.value || 
                  storeObj.Source_No?.value_by_user || storeObj.Source_No?.value || '';
      }
      
      // 获取货币代码
      currencyCode = storeObj.InvoiceCurrencyCode?.value_by_user || storeObj.InvoiceCurrencyCode?.value || '';
    } catch (e) {
      console.warn('[VoucherPreview] Failed to parse llm_storecode_response_by_user:', e);
    }
  }
  
  // 如果还是没有数据，尝试从 llm_itemlist_accounting_mapping_response_by_user 获取
  const needsMoreData = !docNo || !storeCode || !externalDocNo;
  
  if (needsMoreData && invoice.llm_itemlist_accounting_mapping_response_by_user) {
    try {
      const mappingObj = typeof invoice.llm_itemlist_accounting_mapping_response_by_user === 'string'
        ? JSON.parse(invoice.llm_itemlist_accounting_mapping_response_by_user)
        : invoice.llm_itemlist_accounting_mapping_response_by_user;
      
      if (!docNo && mappingObj.Document_No) {
        docNo = mappingObj.Document_No;
      }
      if (!storeCode && mappingObj.Store_Code) {
        storeCode = mappingObj.Store_Code;
      }
      if (!externalDocNo && mappingObj.External_Document_No) {
        externalDocNo = mappingObj.External_Document_No;
      }
      if (!sourceNo && mappingObj.Source_No) {
        sourceNo = mappingObj.Source_No;
      }
    } catch (e) {
      console.warn('[VoucherPreview] Failed to parse llm_itemlist_accounting_mapping_response_by_user for basic info:', e);
    }
  }
  
  // 在预览时根据当前 voucherType 进行临时转换（不影响数据源）
  let displayDocNo = docNo;
  if (docNo && voucherType) {
    const convertedDocNo = convertDocumentNoByVoucherType(docNo, voucherType);
    if (convertedDocNo !== docNo) {
      displayDocNo = convertedDocNo;
      console.log('[VoucherPreview] 预览临时转换 Document No.:', docNo, '→', displayDocNo, '(Voucher Type:', voucherType, ')');
    }
  }
  
  const finalResult = {
    docNo: displayDocNo,
    storeCode,
    externalDocNo,
    sourceNo,
    currencyCode,
    yearMonth: invoice.year_month || ''
  };
  
  // 记录基本信息的数据来源
  const basicInfoSources = {
    'Document No.': displayDocNo ? `数据源: ${docNo} ${displayDocNo !== docNo ? '→ 预览转换: ' + displayDocNo : '(无转换)'} | 来源: document_number → 回退逻辑` : '未找到',
    'Store Code': storeCode ? '多层回退获取 (customtext → storecode → mapping)' : '未找到',
    'External Document No.': externalDocNo ? '多层回退获取 (customtext → storecode → mapping)' : '未找到',
    'Source No.': sourceNo ? '多层回退获取 (customtext → storecode → mapping)' : '未找到',
    'Currency Code': currencyCode ? 'llm_storecode_response_by_user.InvoiceCurrencyCode' : '未找到',
    'Year Month': finalResult.yearMonth ? 'invoice.year_month' : '未找到'
  };
  
  console.log('[VoucherPreview] 基本信息数据来源:', basicInfoSources);
  
  return finalResult;
}

/**
 * 获取v2响应数据中指定索引的项目信息
 * @param {Object} invoice 发票对象
 * @param {string} invoiceItemIndex 发票项目索引
 * @returns {Object} 包含OCR、ItemName、ItemDescription的对象
 */
function getV2ItemData(invoice, invoiceItemIndex) {
  console.log(`[VoucherPreview-V2-DEBUG] ===== 开始获取v2数据 =====`);
  console.log(`[VoucherPreview-V2-DEBUG] 输入参数 - InvoiceItemIndex: "${invoiceItemIndex}", 类型: ${typeof invoiceItemIndex}`);
  console.log(`[VoucherPreview-V2-DEBUG] Invoice对象存在: ${!!invoice}`);
  console.log(`[VoucherPreview-V2-DEBUG] Invoice ID: ${invoice?.invoice_id || 'Unknown'}`);
  
  try {
    // 检查v2数据源是否存在
    if (!invoice.llm_itemlist_accounting_mapping_response_v2) {
      console.error('[VoucherPreview-V2-DEBUG] ❌ llm_itemlist_accounting_mapping_response_v2 不存在');
      console.log('[VoucherPreview-V2-DEBUG] Invoice可用字段:', Object.keys(invoice || {}));
      return { ocrText: '', itemName: '', itemDescription: '' };
    }
    
    console.log('[VoucherPreview-V2-DEBUG] ✅ v2数据源存在，原始类型:', typeof invoice.llm_itemlist_accounting_mapping_response_v2);
    
    let v2Data = invoice.llm_itemlist_accounting_mapping_response_v2;
    if (typeof v2Data === 'string') {
      console.log('[VoucherPreview-V2-DEBUG] 🔄 解析JSON字符串...');
      v2Data = JSON.parse(v2Data);
    }
    
    console.log('[VoucherPreview-V2-DEBUG] 解析后数据类型:', typeof v2Data);
    console.log('[VoucherPreview-V2-DEBUG] 是否为数组:', Array.isArray(v2Data));
    
    if (!Array.isArray(v2Data)) {
      console.error('[VoucherPreview-V2-DEBUG] ❌ v2数据不是数组格式，实际类型:', typeof v2Data);
      console.log('[VoucherPreview-V2-DEBUG] v2数据内容:', v2Data);
      return { ocrText: '', itemName: '', itemDescription: '' };
    }
    
    console.log('[VoucherPreview-V2-DEBUG] ✅ v2数组长度:', v2Data.length);
    
    // 打印所有可用的索引
    const availableIndexes = v2Data.map((item, index) => ({
      arrayIndex: index,
      InvoiceItemIndex: item.InvoiceItemIndex || '(空)',
      InvoiceItemIndex_v2: item.InvoiceItemIndex_v2 || '(空)',
      hasOCR: !!(item['Original OCR text line']),
      hasItemName: !!(item['InvoiceItemName']),
      hasItemDesc: !!(item['InvoiceItemDescription']),
      itemName: item['InvoiceItemName'] ? item['InvoiceItemName'].substring(0, 20) + '...' : '(空)'
    }));
    console.log('[VoucherPreview-V2-DEBUG] 📋 所有可用的v2项目索引:');
    availableIndexes.forEach(idx => {
      console.log(`[VoucherPreview-V2-DEBUG]   [${idx.arrayIndex}] InvoiceItemIndex: "${idx.InvoiceItemIndex}", InvoiceItemIndex_v2: "${idx.InvoiceItemIndex_v2}", ItemName: "${idx.itemName}"`);
    });
    
    // 🎯 索引处理：提取纯数字部分
    let cleanIndex = invoiceItemIndex;
    let originalIndex = invoiceItemIndex;
    
    // 如果是 "[5]" 格式，提取数字部分
    if (typeof invoiceItemIndex === 'string' && invoiceItemIndex.includes('[') && invoiceItemIndex.includes(']')) {
      const match = invoiceItemIndex.match(/\[(\d+)\]/);
      if (match) {
        cleanIndex = match[1]; // 提取 "5"
        console.log(`[VoucherPreview-V2-DEBUG] 🔧 索引格式转换: "${originalIndex}" → "${cleanIndex}"`);
      }
    }
    
    console.log(`[VoucherPreview-V2-DEBUG] 🔍 开始多层匹配策略...`);
    console.log(`[VoucherPreview-V2-DEBUG] - 原始索引: "${originalIndex}"`);
    console.log(`[VoucherPreview-V2-DEBUG] - 清理索引: "${cleanIndex}"`);
    
    let matchedItem = null;
    let matchMethod = '';
    
    // 🥇 优先级1: 匹配 InvoiceItemIndex_v2 (清理后的索引)
    if (!matchedItem) {
      console.log(`[VoucherPreview-V2-DEBUG] 🥇 策略1: 匹配InvoiceItemIndex_v2="${cleanIndex}"...`);
      matchedItem = v2Data.find(item => {
        const itemIndexV2 = item.InvoiceItemIndex_v2;
        const isMatch = itemIndexV2 === cleanIndex;
        console.log(`[VoucherPreview-V2-DEBUG] 比较: "${itemIndexV2}" === "${cleanIndex}" ? ${isMatch}`);
        return isMatch;
      });
      if (matchedItem) {
        matchMethod = `InvoiceItemIndex_v2="${cleanIndex}"`;
        console.log(`[VoucherPreview-V2-DEBUG] ✅ 策略1成功！通过${matchMethod}匹配`);
      }
    }
    
    // 🥈 优先级2: 匹配 InvoiceItemIndex_v2 (原始索引)
    if (!matchedItem && originalIndex !== cleanIndex) {
      console.log(`[VoucherPreview-V2-DEBUG] 🥈 策略2: 匹配InvoiceItemIndex_v2="${originalIndex}"...`);
      matchedItem = v2Data.find(item => {
        const itemIndexV2 = item.InvoiceItemIndex_v2;
        const isMatch = itemIndexV2 === originalIndex;
        console.log(`[VoucherPreview-V2-DEBUG] 比较: "${itemIndexV2}" === "${originalIndex}" ? ${isMatch}`);
        return isMatch;
      });
      if (matchedItem) {
        matchMethod = `InvoiceItemIndex_v2="${originalIndex}"`;
        console.log(`[VoucherPreview-V2-DEBUG] ✅ 策略2成功！通过${matchMethod}匹配`);
      }
    }
    
    // 🥉 优先级3: 回退匹配 InvoiceItemIndex (清理后的索引)
    if (!matchedItem) {
      console.log(`[VoucherPreview-V2-DEBUG] 🥉 策略3: 回退匹配InvoiceItemIndex="${cleanIndex}"...`);
      matchedItem = v2Data.find(item => {
        const itemIndex = item.InvoiceItemIndex;
        const isMatch = itemIndex === cleanIndex;
        console.log(`[VoucherPreview-V2-DEBUG] 比较: "${itemIndex}" === "${cleanIndex}" ? ${isMatch}`);
        return isMatch;
      });
      if (matchedItem) {
        matchMethod = `InvoiceItemIndex="${cleanIndex}"`;
        console.log(`[VoucherPreview-V2-DEBUG] ✅ 策略3成功！通过${matchMethod}匹配`);
      }
    }
    
    // 🏅 优先级4: 回退匹配 InvoiceItemIndex (原始索引)
    if (!matchedItem && originalIndex !== cleanIndex) {
      console.log(`[VoucherPreview-V2-DEBUG] 🏅 策略4: 回退匹配InvoiceItemIndex="${originalIndex}"...`);
      matchedItem = v2Data.find(item => {
        const itemIndex = item.InvoiceItemIndex;
        const isMatch = itemIndex === originalIndex;
        console.log(`[VoucherPreview-V2-DEBUG] 比较: "${itemIndex}" === "${originalIndex}" ? ${isMatch}`);
        return isMatch;
      });
      if (matchedItem) {
        matchMethod = `InvoiceItemIndex="${originalIndex}"`;
        console.log(`[VoucherPreview-V2-DEBUG] ✅ 策略4成功！通过${matchMethod}匹配`);
      }
    }
    
    if (matchedItem) {
      const result = {
        ocrText: matchedItem['Original OCR text line'] || '',
        itemName: matchedItem['InvoiceItemName'] || '',
        itemDescription: matchedItem['InvoiceItemDescription'] || ''
      };
      console.log(`[VoucherPreview-V2-DEBUG] ✅ 精确匹配成功！匹配方式: ${matchMethod}`);
      console.log(`[VoucherPreview-V2-DEBUG] 📄 完整匹配项数据:`, matchedItem);
      console.log(`[VoucherPreview-V2-DEBUG] 🎯 提取的结果:`, result);
      console.log(`[VoucherPreview-V2-DEBUG] 💎 字段检查 - OCR: ${!!result.ocrText}, ItemName: ${!!result.itemName}, ItemDesc: ${!!result.itemDescription}`);
      return result;
    } else {
      console.error(`[VoucherPreview-V2-DEBUG] ❌ 所有精确匹配策略均失败`);
      console.log(`[VoucherPreview-V2-DEBUG] � 跳过数组位置回退方案，直接返回空值`);
      console.log(`[VoucherPreview-V2-DEBUG] � 索引"${originalIndex}"无法匹配v2数据中的任何项目`);
      console.error(`[VoucherPreview-V2-DEBUG] 💥 所有匹配策略均失败，返回空值`);
      return { ocrText: '', itemName: '', itemDescription: '' };
    }
    
  } catch (e) {
    console.error('[VoucherPreview-V2-DEBUG] 💥 解析v2数据时发生异常:', e);
    console.error('[VoucherPreview-V2-DEBUG] 异常堆栈:', e.stack);
    return { ocrText: '', itemName: '', itemDescription: '' };
  } finally {
    console.log(`[VoucherPreview-V2-DEBUG] ===== v2数据获取结束 =====`);
  }
}

/**
 * 获取 VAT 项目的 Store Code
 * @param {Object} invoice 发票对象
 * @param {string} fallbackStoreCode 回退的 Store Code
 * @returns {string} VAT 项目的 Store Code
 */
function getVATStoreCode(invoice, fallbackStoreCode) {
  console.log(`[VoucherPreview-VAT-StoreCode] ===== getVATStoreCode调用开始 =====`);
  console.log(`[VoucherPreview-VAT-StoreCode] 输入参数 - fallbackStoreCode:`, fallbackStoreCode);
  console.log(`[VoucherPreview-VAT-StoreCode] invoice存在:`, !!invoice);
  
  try {
    console.log(`[VoucherPreview-VAT-StoreCode] 检查llm_storecode_response_by_user...`);
    if (invoice.llm_storecode_response_by_user) {
      console.log(`[VoucherPreview-VAT-StoreCode] ✅ llm_storecode_response_by_user存在`);
      console.log(`[VoucherPreview-VAT-StoreCode] 原始数据类型:`, typeof invoice.llm_storecode_response_by_user);
      
      const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
        ? JSON.parse(invoice.llm_storecode_response_by_user)
        : invoice.llm_storecode_response_by_user;
      
      console.log(`[VoucherPreview-VAT-StoreCode] 解析后的storeObj:`, storeObj);
      console.log(`[VoucherPreview-VAT-StoreCode] storeObj可用字段:`, Object.keys(storeObj || {}));
      console.log(`[VoucherPreview-VAT-StoreCode] vendor_Shopcode字段值:`, storeObj.vendor_Shopcode);
      console.log(`[VoucherPreview-VAT-StoreCode] vendor_Shopcode类型:`, typeof storeObj.vendor_Shopcode);
      console.log(`[VoucherPreview-VAT-StoreCode] vendor_Shopcode !== undefined:`, storeObj.vendor_Shopcode !== undefined);
      console.log(`[VoucherPreview-VAT-StoreCode] vendor_Shopcode !== null:`, storeObj.vendor_Shopcode !== null);
      
      if (storeObj.vendor_Shopcode !== undefined && storeObj.vendor_Shopcode !== null) {
        console.log('[VoucherPreview-VAT-StoreCode] ✅ 找到vendor_Shopcode，使用该值:', storeObj.vendor_Shopcode);
        return storeObj.vendor_Shopcode;
      } else {
        console.log('[VoucherPreview-VAT-StoreCode] ❌ vendor_Shopcode为空或不存在');
      }
    } else {
      console.log(`[VoucherPreview-VAT-StoreCode] ❌ llm_storecode_response_by_user不存在`);
      console.log(`[VoucherPreview-VAT-StoreCode] Invoice可用字段:`, Object.keys(invoice || {}));
    }
  } catch (e) {
    console.error('[VoucherPreview-VAT-StoreCode] ❌ 解析异常:', e);
    console.error('[VoucherPreview-VAT-StoreCode] 异常堆栈:', e.stack);
  }
  
  console.log('[VoucherPreview-VAT-StoreCode] 🔄 回退到基本 Store Code:', fallbackStoreCode);
  console.log(`[VoucherPreview-VAT-StoreCode] ===== getVATStoreCode调用结束 =====`);
  return fallbackStoreCode;
}

/**
 * 判断是否为445664账户（迁移自原445660特殊逻辑）
 * @param {string} accountingItemNo 会计项目编号，格式如 "[445664]-[描述]"
 * @returns {boolean} 是否为445664账户
 */
function is445664Account(accountingItemNo) {
  if (!accountingItemNo) return false;
  const match = String(accountingItemNo).match(/\[?(\d{6})\]?/);
  const accountNumber = match ? match[1] : null;
  console.log(`[VoucherPreview-445664-Check] 检查账户: "${accountingItemNo}" -> 提取数字: "${accountNumber}"`);
  return accountNumber === '445664';
}

/**
 * 获取税额信息
 * @param {Object} invoice 发票对象
 * @param {Array} rowArr 数据行数组（可选，用于从数据中查找税行）
 * @returns {string} 税额
 */
function getInvoiceTotalTaxAmount(invoice, rowArr = []) {
  // 方法1: 从 llm_storecode_response_by_user 获取
  try {
    if (invoice.llm_storecode_response_by_user) {
      let obj = typeof invoice.llm_storecode_response_by_user === 'string'
        ? JSON.parse(invoice.llm_storecode_response_by_user)
        : invoice.llm_storecode_response_by_user;
      const taxAmount = obj.InvoiceTotalTaxAmount?.value_by_user || obj.InvoiceTotalTaxAmount?.value || '';
      if (taxAmount) {
        return taxAmount;
      }
    }
  } catch (e) {
    console.warn('[VoucherPreview] Failed to get tax amount from llm_storecode_response_by_user:', e);
  }
  
  // 方法2: 从数据行中查找税行
  if (Array.isArray(rowArr)) {
    const taxRow = rowArr.find(row => 
      row.llm_response_by_user?.['Row_Type'] === 'Tax' || 
      row.llm_response_by_user?.['Row_Type'] === 'tax'
    );
    if (taxRow && taxRow.llm_response_by_user?.['Amount']) {
      const taxAmount = taxRow.llm_response_by_user['Amount'];
      return taxAmount;
    }
  }
  
  return '';
}

/**
 * 生成摘要行 HTML
 * @param {Object} invoice 发票对象
 * @returns {string} 摘要行 HTML
 */
function generateSummaryRowHtml(invoice) {
  // 动态计算列数：基础18列 + CN地区2列
  const isCN = isCNRegion(invoice);
  const colSpan = isCN ? 20 : 18;
  
  return `<tr>
    <td colspan="${colSpan}" style="background:#f9f9f9; color:#2c3e50; font-size:15px; font-weight:500;">
      voucher_filename(${escapeHtml(invoice.voucher_filename || '')}),
      uploaded(${escapeHtml((invoice.uploaded_at || '').slice(0,16))}),
      processed(${escapeHtml((invoice.processed_at || '').slice(0,16))}),
      ${escapeHtml(invoice.status || '')},
      [${escapeHtml(invoice.file_key_s3 || '')}]
    </td>
  </tr>`;
}

/**
 * 检查当前地区是否为CN
 * @param {Object} invoice 发票对象或其他包含地区信息的对象
 * @returns {boolean} 是否为CN地区
 */
function isCNRegion(invoice) {
  try {
    // 从URL参数获取地区信息
    if (typeof window !== 'undefined' && window.location) {
      const urlParams = new URLSearchParams(window.location.search);
      // 实际系统使用 region_country 参数
      const region = urlParams.get('region_country') || urlParams.get('country') || urlParams.get('region') || '';
      const isCN = region.toUpperCase() === 'CN';
      console.log(`[VoucherPreview-CN-Region] URL检测 - region_country: "${region}", 是否CN地区: ${isCN}`);
      console.log(`[VoucherPreview-CN-Region] 完整URL参数: ${window.location.search}`);
      
      // 如果找到了有效的地区信息，直接返回
      if (region) {
        return isCN;
      }
    }
    
    // 尝试从全局变量或其他来源获取地区信息
    if (typeof window !== 'undefined') {
      // 检查是否有全局的地区状态
      if (window.currentRegion) {
        const isCN = window.currentRegion.toUpperCase() === 'CN';
        console.log(`[VoucherPreview-CN-Region] 全局变量检测 - currentRegion: "${window.currentRegion}", 是否CN地区: ${isCN}`);
        return isCN;
      }
      
      // 检查 Vue 应用状态
      if (window.app && window.app.config && window.app.config.globalProperties && window.app.config.globalProperties.$region) {
        const region = window.app.config.globalProperties.$region;
        const isCN = region.toUpperCase() === 'CN';
        console.log(`[VoucherPreview-CN-Region] Vue状态检测 - $region: "${region}", 是否CN地区: ${isCN}`);
        return isCN;
      }
    }
    
    // 检查invoice对象中是否有地区信息
    if (invoice && invoice.region) {
      const isCN = invoice.region.toUpperCase() === 'CN';
      console.log(`[VoucherPreview-CN-Region] Invoice检测 - region: "${invoice.region}", 是否CN地区: ${isCN}`);
      return isCN;
    }
    
    console.log('[VoucherPreview-CN-Region] 未检测到地区信息，默认非CN地区');
    return false;
  } catch (e) {
    console.error('[VoucherPreview-CN-Region] 地区检测异常:', e);
    return false;
  }
}

/**
 * 解析Description字段中的中英文内容
 * @param {string} description 原始描述文本
 * @returns {Object} 包含中文和英文部分的对象 {cn: string, en: string}
 */
function parseDescriptionCNEN(description) {
  if (!description || typeof description !== 'string') {
    return { cn: '', en: '' };
  }
  
  // 匹配格式：[中文内容]-[英文内容] 或 中文内容-英文内容
  const patterns = [
    /^\[([^\]]+)\]-\[([^\]]+)\]$/,  // [中文]-[英文]
    /^([^-]+)-([^-]+)$/,            // 中文-英文（简单格式）
  ];
  
  for (const pattern of patterns) {
    const match = description.match(pattern);
    if (match) {
      return {
        cn: match[1].trim(),
        en: match[2].trim()
      };
    }
  }
  
  // 如果无法解析，返回空值
  return { cn: '', en: '' };
}

/**
 * 构建 CN 地区且会计账号为 445664 的专用 Description 串（迁移自原 445660）
 * 结构: 预付_{YYYYMM}月_{Description_CN}_增值税5%_{StoreCode}_{ShopCode}
 * 规则:
 *  - year_month 不合法 => 对应段为空 (仍保留下划线结构)
 *  - Description_CN 可能为空 -> 保留空段
 *  - StoreCode / ShopCode 缺失 -> 保留空段
 *  - 仅覆盖主表格的 Description 列；不影响已经解析出的 Description_CN/EN 展示
 * @param {Object} invoice 发票对象
 * @param {string} descriptionCN 已解析中文描述
 * @returns {string}
 */
function buildPrepaidDescriptionFor445664(invoice, descriptionCN) {
  let ymSegment = '';
  try {
    const ym = invoice?.year_month;
    if (typeof ym === 'string' && ym.length === 6) {
      ymSegment = ym + '月';
    }
  } catch (e) {
    // 忽略异常, 保持空段
  }

  let storeCodeVal = '';
  let shopCodeVal = '';
  try {
    if (invoice?.llm_storecode_response_by_user) {
      const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
        ? JSON.parse(invoice.llm_storecode_response_by_user)
        : invoice.llm_storecode_response_by_user;
      if (storeObj && storeObj['Store Code']) {
        storeCodeVal = storeObj['Store Code'].value_by_user || storeObj['Store Code'].value || '';
      }
      shopCodeVal = storeObj.vendor_Shopcode || storeObj.vendor_shopcode || '';
    }
  } catch (e) {
    // 忽略解析异常
  }

  const segments = [
    '预付',
    ymSegment,
    descriptionCN || '',
    '增值税5%',
    storeCodeVal || '',
    shopCodeVal || ''
  ];
  return segments.join('_');
}

/**
 * 构建 CN 地区且会计账号为 480000 的专用 Description 串
 * 结构: 预付_{YYYYMM}月_{Description_CN}_{StoreCode}
 * 不包含税率段与 ShopCode 段。
 * @param {Object} invoice
 * @param {string} descriptionCN
 * @returns {string}
 */
function buildPrepaidDescriptionFor480000(invoice, descriptionCN) {
  let ymSegment = '';
  try {
    const ym = invoice?.year_month;
    if (typeof ym === 'string' && ym.length === 6) {
      ymSegment = ym + '月';
    }
  } catch (_) {}

  let storeCodeVal = '';
  try {
    if (invoice?.llm_storecode_response_by_user) {
      const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
        ? JSON.parse(invoice.llm_storecode_response_by_user)
        : invoice.llm_storecode_response_by_user;
      if (storeObj && storeObj['Store Code']) {
        storeCodeVal = storeObj['Store Code'].value_by_user || storeObj['Store Code'].value || '';
      }
    }
  } catch (_) {}

  return [
    '预付',
    ymSegment,
    descriptionCN || '',
    storeCodeVal || ''
  ].join('_');
}

/**
 * 生成表格头部 HTML
 * @param {Object} invoice 发票对象（用于判断地区）
 * @returns {string} 表格头部 HTML
 */
function generateTableHeaderHtml(invoice = null) {
  const isCN = isCNRegion(invoice);
  
  console.log(`[VoucherPreview-TableHeader] 生成表格头部 - CN地区: ${isCN}`);
  console.log(`[VoucherPreview-TableHeader] Invoice对象:`, invoice ? 'exists' : 'null');
  
  // 构建CN地区专用列HTML
  const cnColumnsHtml = isCN ? `
      <th class="detail-column cn-column" style="background:#F0F0F0; color:#333; padding:12px 15px; text-align:left;">Description_CN</th>
      <th class="detail-column cn-column" style="background:#F0F0F0; color:#333; padding:12px 15px; text-align:left;">Description_EN</th>` : '';
  
  console.log(`[VoucherPreview-TableHeader] CN列HTML: ${cnColumnsHtml ? '已添加' : '未添加'}`);
  
  const headerHtml = `
    <tr>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Posting Date</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Document Type</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Voucher Type</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Document No.</th>
      <th style="display:none">Item Index</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Account Type</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Account No.</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Description</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Description2</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Amount</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Currency Code</th>
      <th style="display:none">Source File Name</th>
      <th style="display:none">Item Name</th>
  <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Store Code</th>
  <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Project Code</th>
      <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">
        External Document No.
        <button class="toggle-detail-btn" onclick="
          try {
            console.log('[VoucherPreview] 开始切换详细列显示状态');
            const tables = document.querySelectorAll('table');
            console.log('[VoucherPreview] 找到表格数量:', tables.length);
            if (tables.length === 0) { console.error('[VoucherPreview] 未找到表格'); return; }
            const firstTable = tables[0];
            const isCurrentlyHidden = firstTable.classList.contains('hide-detail-columns');
            const shouldHide = !isCurrentlyHidden;
            console.log('[VoucherPreview] 当前状态:', isCurrentlyHidden ? '隐藏' : '显示');
            console.log('[VoucherPreview] 切换到状态:', shouldHide ? '隐藏' : '显示');
            tables.forEach((table, index) => {
              if (shouldHide) { table.classList.add('hide-detail-columns'); } 
              else { table.classList.remove('hide-detail-columns'); }
              console.log('[VoucherPreview] 表格', index + 1, '状态已更新');
            });
            const buttons = document.querySelectorAll('.toggle-detail-btn');
            buttons.forEach((button, index) => {
              button.textContent = shouldHide ? '<|>' : '|<>';
              button.title = shouldHide ? '显示详细列' : '隐藏详细列';
              console.log('[VoucherPreview] 按钮', index + 1, '文字已更新:', button.textContent);
            });
            console.log('[VoucherPreview] 切换完成，详细列状态:', shouldHide ? '已隐藏' : '已显示');
          } catch (error) {
            console.error('[VoucherPreview] 切换详细列时发生错误:', error);
          }
        " title="隐藏详细列">|<></button>
      </th>${cnColumnsHtml}
      <th class="detail-column" style="background:#F0F0F0; color:#333; padding:12px 15px; text-align:left;">Original OCR text line</th>
      <th class="detail-column" style="background:#F0F0F0; color:#333; padding:12px 15px; text-align:left;">InvoiceItemName</th>
      <th class="detail-column" style="background:#F0F0F0; color:#333; padding:12px 15px; text-align:left;">InvoiceItemDescription</th>
    </tr>
  `;
  
  return headerHtml;
}

/**
 * 生成数据行 HTML
 * @param {Array} rowArr 数据行数组
 * @param {Object} basicInfo 基本信息对象
 * @param {Object} invoice 发票对象（用于Description优先级回退）
 * @param {string} dataSource 数据源类型 ('customtext' 或 'mapping')
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 数据行 HTML
 */
function generateDataRowsHtml(rowArr, basicInfo, invoice, dataSource = 'mapping', voucherType = 'Z2') {

  
  const { docNo, storeCode, externalDocNo, currencyCode, yearMonth } = basicInfo;
  const isCN = isCNRegion(invoice); // 🆕 在函数开始声明，避免重复声明
  // 🆕 缓存并解析原始 mapping 数据用于 ProjectCode fallback（与 Description 的回退一致思想）
  let __projectCodeMappingCache = null;
  try {
    if (invoice && invoice.llm_itemlist_accounting_mapping_response_by_user) {
      let rawMapping = invoice.llm_itemlist_accounting_mapping_response_by_user;
      if (typeof rawMapping === 'string') {
        try { rawMapping = JSON.parse(rawMapping); } catch (_) {}
      }
      if (Array.isArray(rawMapping)) {
        __projectCodeMappingCache = rawMapping;
      } else if (rawMapping && Array.isArray(rawMapping.content)) {
        __projectCodeMappingCache = rawMapping.content;
      }
    }
  } catch (e) {
    console.warn('[VoucherPreview][ProjectCode-Fallback] 解析原始mapping失败:', e);
  }
  

  
  return rowArr
    .filter(row => row.llm_response_by_user?.['Row_Type'] !== 'vendor')
    .map((row, idx) => {
      const isTax = row.llm_response_by_user?.['Row_Type'] === 'Tax';
      
      // Account No. 只显示数字部分
      let accountNoRaw = row.llm_response_by_user?.['accounting.Accounting_Item_No.(User)'] || row.llm_response_by_user?.['Account_No'] || '';
      let accountNo = '';
      if (typeof accountNoRaw === 'string') {
        const match = accountNoRaw.match(/(\d{4,})/);
        accountNo = match ? match[1] : accountNoRaw;
      } else {
        accountNo = accountNoRaw;
      }
      
      // 跳过 600000 账户
      if (accountNo === '600000') return '';
      
      // 🆕 VAT 项目检查
      const isVATItem = row.llm_response_by_user?.['VAT_item'] === 'true';
      
  // 🆕 445664 账户检查（仅CN地区适用，原445660迁移）
  const is445664Item = isCN && is445664Account(row.llm_response_by_user?.['accounting.Accounting_Item_No.(User)']);
      
  // 🆕 Store Code 逻辑：VAT 项目和 445664 账户(CN地区)使用特殊 Store Code
  const useSpecialStoreCode = isVATItem || is445664Item;
      let rowStoreCode = storeCode; // 默认使用基本信息的 Store Code
      console.log(`[VoucherPreview-SpecialStoreCode-DEBUG] - 基本Store Code:`, storeCode);
      console.log(`[VoucherPreview-SpecialStoreCode-DEBUG] - 当前地区CN:`, isCN);
      console.log(`[VoucherPreview-SpecialStoreCode-DEBUG] - 行 ${idx + 1} VAT项目:`, isVATItem);
  console.log(`[VoucherPreview-SpecialStoreCode-DEBUG] - 行 ${idx + 1} 445664项目(CN地区限定):`, is445664Item);
      console.log(`[VoucherPreview-SpecialStoreCode-DEBUG] - 行 ${idx + 1} 使用特殊Store Code:`, useSpecialStoreCode);
      
      if (useSpecialStoreCode) {
        rowStoreCode = getVATStoreCode(invoice, storeCode);
        const reason = isVATItem ? 'VAT项目' : '445660账户';
        console.log(`[VoucherPreview-SpecialStoreCode-DEBUG] ✅ 行 ${idx + 1} ${reason}，使用特殊Store Code: "${rowStoreCode}"`);
      } else {
        console.log(`[VoucherPreview-SpecialStoreCode-DEBUG] 🔄 行 ${idx + 1} 普通项目，使用基本Store Code: "${rowStoreCode}"`);
      }
      
      // Description 优先级逻辑（根据数据源类型选择不同处理方式）
      let description = '';
      const user = row.llm_response_by_user || {};
      const input = row || {};
      

      
      if (dataSource === 'customtext') {
        // 对于 llm_customtext_by_user.content 数据源，使用简单的2级回退
        if (user['Description']) {
          description = user['Description'];
        } else if (user['Original OCR text line']) {
          description = user['Original OCR text line'];
        } else {
          description = '';
        }
      } 
      else {
        // 对于 llm_itemlist_accounting_mapping_response_by_user 数据源，使用复杂的优先级逻辑
        
        // Priority 1: llm_itemlist_accounting_mapping_response_by_user[number].llm_response_by_user['Description(User)']
        if (invoice && invoice.llm_itemlist_accounting_mapping_response_by_user) {
          try {
            let mappingArrByUser = invoice.llm_itemlist_accounting_mapping_response_by_user;
            if (typeof mappingArrByUser === 'string') {
              mappingArrByUser = JSON.parse(mappingArrByUser);
            }
            
            // Handle both direct array and content structure
            let targetArray = null;
            if (Array.isArray(mappingArrByUser)) {
              targetArray = mappingArrByUser;
            } else if (mappingArrByUser && mappingArrByUser.content && Array.isArray(mappingArrByUser.content)) {
              targetArray = mappingArrByUser.content;
            }
            
            if (targetArray) {
              // Try to match by InvoiceItemIndex first
              let fallbackItem = null;
              if (user['InvoiceItemIndex'] !== undefined && user['InvoiceItemIndex'] !== null) {
                fallbackItem = targetArray.find(item => 
                  item.llm_response_by_user && item.llm_response_by_user['InvoiceItemIndex'] === user['InvoiceItemIndex']
                );
              }
              
              // If no match by InvoiceItemIndex, try array position as fallback
              if (!fallbackItem && idx < targetArray.length) {
                fallbackItem = targetArray[idx];
              }
              
              // Extract Description(User) if found
              if (fallbackItem && fallbackItem.llm_response_by_user && fallbackItem.llm_response_by_user['Description(User)']) {
                description = fallbackItem.llm_response_by_user['Description(User)'];

              }
            }
          } catch (error) {
            console.warn('⚠️ [VoucherPreview-Mapping Priority 1] Error:', error);
          }
        }
        
        // Priority 2: llm_itemlist_accounting_mapping_response_by_user.content[number].llm_response_by_user['Original OCR text line']
        if (!description) {
          description = user['Original OCR text line'] || '';
        }
        
        // Priority 3: input['Original OCR text line']
        if (!description) {
          description = input['Original OCR text line'] || '';
        }
      }
      
      const description2 = row.llm_response_by_user?.['Description2'] || '';
      const amount = row.llm_response_by_user?.['Amount'] || '';
      
      // 记录每列数据的来源信息
      const dataSources = {
        'Document No.': docNo ? 'invoice.voucher_filename' : '空值',
        'Store Code': rowStoreCode ? (useSpecialStoreCode 
          ? (rowStoreCode === storeCode 
            ? `基本信息 (${isVATItem ? 'VAT项目' : '445664账户-CN地区'}回退)` 
            : `llm_storecode_response_by_user.vendor_Shopcode (${isVATItem ? 'VAT项目' : '445664账户-CN地区'}专用)`) 
          : (dataSource === 'customtext' 
            ? 'llm_customtext_by_user → llm_storecode_response_by_user (普通)' 
            : 'llm_itemlist_accounting_mapping_response_by_user → llm_storecode_response_by_user (普通)')) : '空值',
        'External Document No.': externalDocNo ? (dataSource === 'customtext' ? 'llm_customtext_by_user → llm_storecode_response_by_user' : 'llm_itemlist_accounting_mapping_response_by_user → llm_storecode_response_by_user') : '空值',
        'Account No.': accountNo ? `row.llm_response_by_user['accounting.Accounting_Item_No.(User)'] or ['Account_No'] (${accountNoRaw} → ${accountNo})` : '空值',
        'Description': description ? (dataSource === 'customtext' ? 
          (user['Description'] ? "row.llm_response_by_user['Description'] [P1]" : "row.llm_response_by_user['Original OCR text line'] [P2]") :
          (description === user['Original OCR text line'] ? 
            "row.llm_response_by_user['Original OCR text line'] [P2]" : 
            (description === input['Original OCR text line'] ? 
              "row['Original OCR text line'] [P3]" : 
              "llm_itemlist_accounting_mapping_response_by_user[n].llm_response_by_user['Description(User)'] [P1]")
          )
        ) : '空值',
        'Amount': amount ? "row.llm_response_by_user['Amount']" : '空值',
  'Row Type': isVATItem ? 'VAT项目' : (is445664Item ? '445664账户(CN地区)' : (row.llm_response_by_user?.['Row_Type'] || '普通行'))
      };
      
      console.log(`[VoucherPreview] 行 ${idx + 1} 数据来源:`, dataSources);
      
      // 🆕 特殊Store Code项目专用日志
      if (useSpecialStoreCode) {
  const itemType = isVATItem ? 'VAT项目' : '445664账户(CN地区)';
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] 🎯 行 ${idx + 1} ${itemType}总结:`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - 项目类型: ${itemType}`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - 地区限制: ${isVATItem ? '全局' : 'CN地区限定'}`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - 当前地区CN: ${isCN}`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - 会计项目编号: "${row.llm_response_by_user?.['accounting.Accounting_Item_No.(User)']}"`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - 基本Store Code: "${storeCode}"`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - 最终Store Code: "${rowStoreCode}"`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - Store Code是否改变: ${storeCode !== rowStoreCode}`);
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] - 改变详情: "${storeCode}" → "${rowStoreCode}"`);
      } else {
        console.log(`[VoucherPreview-SpecialStoreCode-SUMMARY] 🔄 行 ${idx + 1} 普通项目，Store Code: "${rowStoreCode}"`);
      }
      
      // 🆕 获取v2数据中的三个新字段
      const invoiceItemIndex = row.llm_response_by_user?.['InvoiceItemIndex'] || '';
      
      const v2ItemData = getV2ItemData(invoice, invoiceItemIndex);
      
      // 🆕 CN地区：解析Description为Description_CN和Description_EN
      let descriptionCN = '';
      let descriptionEN = '';
      
      if (isCN) {
        const parsed = parseDescriptionCNEN(description);
        descriptionCN = parsed.cn;
        descriptionEN = parsed.en;
        console.log(`[VoucherPreview-CN] 行 ${idx + 1} Description解析: "${description}" → CN: "${descriptionCN}", EN: "${descriptionEN}"`);
      }

      // 覆盖逻辑: CN 地区特定账号描述重写
      if (isCN && accountNo === '445664') {
        description = buildPrepaidDescriptionFor445664(invoice, descriptionCN);
      } else if (isCN && accountNo === '480000') {
        description = buildPrepaidDescriptionFor480000(invoice, descriptionCN);
      }
      
      // ProjectCode 基本值（主行直接携带）
      let projectCodeVal = user.ProjectCode || '';
      // 若当前行缺失且可用原始 mapping 缓存，则尝试通过 InvoiceItemIndex 或位置回退
      if (!projectCodeVal && __projectCodeMappingCache) {
        try {
          let fallbackItem = null;
          const currentIndexKey = user['InvoiceItemIndex'];
          if (currentIndexKey !== undefined && currentIndexKey !== null && currentIndexKey !== '') {
            fallbackItem = __projectCodeMappingCache.find(it => it.llm_response_by_user && it.llm_response_by_user['InvoiceItemIndex'] === currentIndexKey);
          }
          if (!fallbackItem && idx < __projectCodeMappingCache.length) {
            fallbackItem = __projectCodeMappingCache[idx];
          }
          if (fallbackItem && fallbackItem.llm_response_by_user && fallbackItem.llm_response_by_user.ProjectCode) {
            projectCodeVal = fallbackItem.llm_response_by_user.ProjectCode;
          }
        } catch (e) {
          console.warn('[VoucherPreview][ProjectCode-Fallback] 行', idx + 1, '匹配失败:', e);
        }
      }
      // 取消高亮：无论是否有值，保持普通样式
      const projectCodeCell = `<td>${escapeHtml(projectCodeVal)}</td>`;
      const rowHtml = `
        <tr style="${isTax ? 'background:#e0f7fa;' : 'background:#e6f3ff;'}">
          <td>${escapeHtml(formatPostingDate(yearMonth) || '')}</td>
          <td>INVOICE</td>
          <td>${escapeHtml(voucherType)}</td>
          <td>${escapeHtml(docNo || '')}</td>
          <td style="display:none">${idx + 1}</td>
          <td>G/L Account</td>
          <td>${escapeHtml(accountNo)}</td>
          <td>${escapeHtml(description || '')}</td>
          <td>${escapeHtml(description2 || '')}</td>
          <td>${escapeHtml(amount || '')}</td>
          <td>${escapeHtml(currencyCode || '')}</td>
          <td style="display:none"></td>
          <td style="display:none"></td>
          <td>${escapeHtml(rowStoreCode || '')}</td>
          ${projectCodeCell}
          <td>${escapeHtml(externalDocNo || '')}</td>
          ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(descriptionCN || '')}</td>` : ''}
          ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(descriptionEN || '')}</td>` : ''}
          <td class="detail-column" style="background:#F0F0F0;">${escapeHtml(v2ItemData.ocrText || '')}</td>
          <td class="detail-column" style="background:#F0F0F0;">${escapeHtml(v2ItemData.itemName || '')}</td>
          <td class="detail-column" style="background:#F0F0F0;">${escapeHtml(v2ItemData.itemDescription || '')}</td>
        </tr>
      `;
      

      return rowHtml;
    })
    .filter(row => row !== '')
    .join('');
}

/**
 * 生成税行 HTML
 * @param {Object} invoice 发票对象
 * @param {Object} basicInfo 基本信息对象
 * @param {Array} rowArr 数据行数组
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 税行 HTML
 */
function generateTaxRowHtml(invoice, basicInfo, rowArr = [], voucherType = 'Z2') {
  const { docNo, storeCode, externalDocNo, currencyCode, yearMonth } = basicInfo;
  const invoiceTotalTaxAmount = getInvoiceTotalTaxAmount(invoice, rowArr);
  
  if (invoiceTotalTaxAmount !== undefined && invoiceTotalTaxAmount !== null && invoiceTotalTaxAmount !== '') {
    // 判断是否为零税额，决定是否显示划线
    const taxAmount = parseFloat(invoiceTotalTaxAmount);
    const isZeroTax = (taxAmount === 0);
    
    // 使用伪元素实现整行横线覆盖
    const rowStyle = isZeroTax 
      ? `background:#e0f7fa; position:relative;` 
      : 'background:#e0f7fa;';
    
    const pseudoElementStyle = isZeroTax 
      ? `<style>.zero-tax-line::after { content: ''; position: absolute; top: 50%; left: 0; right: 0; height: 2px; background: #ff0000; z-index: 10; pointer-events: none; }</style>` 
      : '';
    
    const rowClassAttr = isZeroTax ? ' class="zero-tax-line"' : '';
    
    // 记录税行的数据来源
    const taxRowSources = {
      'Account No.': '445660 (固定值)',
      'Description': `Invoice ${yearMonth} TOTAL GST (模板生成)`,
      'Amount': 'llm_storecode_response_by_user.InvoiceTotalTaxAmount 或 数据行中 Row_Type=Tax',
      '基本字段': '继承自基本信息',
      'Special Status': isZeroTax ? '零税额 - 显示划线（不参与计算）' : '正常税额'
    };
    console.log('[VoucherPreview] 税行数据来源:', taxRowSources);
    // CN地区专用：税行的Description解析
    const isCN = isCNRegion(invoice);
    const taxDescription = `Invoice ${yearMonth} TOTAL GST`;
    let taxDescriptionCN = '';
    let taxDescriptionEN = '';
    
    if (isCN) {
      const parsed = parseDescriptionCNEN(taxDescription);
      taxDescriptionCN = parsed.cn;
      taxDescriptionEN = parsed.en;
    }
    
    return `
      ${pseudoElementStyle}
      <tr style="${rowStyle}"${rowClassAttr}>
        <td>${escapeHtml(formatPostingDate(yearMonth) || '')}</td>
        <td>INVOICE</td>
        <td>${escapeHtml(voucherType)}</td>
        <td>${escapeHtml(docNo || '')}</td>
        <td style="display:none"></td>
        <td>G/L Account</td>
        <td>445660</td>
        <td>${escapeHtml(taxDescription)}</td>
        <td></td>
        <td>${escapeHtml(invoiceTotalTaxAmount)}</td>
        <td>${escapeHtml(currencyCode || '')}</td>
        <td style="display:none"></td>
        <td style="display:none"></td>
  <td>${escapeHtml(storeCode || '')}</td>
  <td></td>
  <td>${escapeHtml(externalDocNo || '')}</td>
        ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(taxDescriptionCN)}</td>` : ''}
        ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(taxDescriptionEN)}</td>` : ''}
        <td class="detail-column" style="background:#F0F0F0;"></td>
        <td class="detail-column" style="background:#F0F0F0;"></td>
        <td class="detail-column" style="background:#F0F0F0;"></td>
      </tr>
    `;
  }
  return '';
}

/**
 * 计算总金额（用于供应商行）
 * @param {Array} rowArr 数据行数组
 * @param {Object} invoice 发票对象
 * @returns {string} 总金额
 */
function calculateTotalAmount(rowArr, invoice) {
  // 方法1: 查找 vendor 行的金额
  const vendorRow = rowArr.find(row => row.llm_response_by_user?.['Row_Type'] === 'vendor');
  if (vendorRow && vendorRow.llm_response_by_user?.['Amount']) {
    return vendorRow.llm_response_by_user['Amount'];
  }
  
  // 方法2: 从 llm_storecode_response_by_user 获取总金额
  try {
    if (invoice.llm_storecode_response_by_user) {
      const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
        ? JSON.parse(invoice.llm_storecode_response_by_user)
        : invoice.llm_storecode_response_by_user;
      
      // 首先尝试 InvoiceTotalAmount
      let totalAmount = storeObj.InvoiceTotalAmount?.value_by_user || 
                       storeObj.InvoiceTotalAmount?.value || '';
      
      // 如果没有找到，尝试 InvoiceTotalAmount(Post-tax) 作为备选
      if (!totalAmount && storeObj["InvoiceTotalAmount(Post-tax)"]) {
        totalAmount = storeObj["InvoiceTotalAmount(Post-tax)"].value_by_user || 
                     storeObj["InvoiceTotalAmount(Post-tax)"].value || '';

      }
      
      // 最后尝试 TotalAmount 作为最后的备选
      if (!totalAmount) {
        totalAmount = storeObj.TotalAmount?.value_by_user || 
                     storeObj.TotalAmount?.value || '';
      }
      
      if (totalAmount) {

        return totalAmount;
      }
    }
  } catch (e) {
    console.warn('[VoucherPreview] Failed to get total amount from llm_storecode_response_by_user:', e);
  }
  
  // 方法3: 计算所有非vendor行的总和
  let calculatedTotal = 0;
  let hasValidAmounts = false;
  
  rowArr.forEach(row => {
    if (row.llm_response_by_user?.['Row_Type'] !== 'vendor') {
      const amount = row.llm_response_by_user?.['Amount'] || '';
      const numAmount = parseFloat(amount);
      if (!isNaN(numAmount)) {
        calculatedTotal += numAmount;
        hasValidAmounts = true;
      }
    }
  });
  
  if (hasValidAmounts) {
    return calculatedTotal.toString();
  }
  
  return '';
}

/**
 * 生成新增供应商行 HTML
 * @param {Object} invoice 发票对象
 * @param {Object} basicInfo 基本信息对象
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 新增供应商行 HTML
 */
function generateNewAdditionVendorRowsHtml(invoice, basicInfo, voucherType = 'Z2') {
  const { docNo, storeCode, externalDocNo, currencyCode, yearMonth } = basicInfo;
  
  try {
    if (!invoice.llm_storecode_response_by_user) return '';
    
    const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
      ? JSON.parse(invoice.llm_storecode_response_by_user)
      : invoice.llm_storecode_response_by_user;
    
    const newAdditions = storeObj.new_additions;
    if (!newAdditions || !Array.isArray(newAdditions) || newAdditions.length === 0) {
      return '';
    }
    
    console.log(`[VoucherPreview] 生成 ${newAdditions.length} 个新增供应商行`);
    
    return newAdditions.map((addition, index) => {
      // Account No. → Source No.
      const accountNo = addition["Source No."] || '';
      
      // 🎯 修正：根据是否存在税行选择不同的金额字段
      let rawAmount;
      if (addition["InvoiceTotalTaxAmount"]) {
        // 存在税行 → 使用 Post-tax 金额
        rawAmount = addition["InvoiceTotalAmount(Post-tax)"] || '';
        console.log(`[VoucherPreview] 新增供应商${index+1}存在税行，使用Post-tax金额: ${rawAmount}`);
      } else {
        // 不存在税行 → 使用普通金额
        rawAmount = addition["InvoiceTotalAmount"] || '';
        console.log(`[VoucherPreview] 新增供应商${index+1}无税行，使用普通金额: ${rawAmount}`);
      }
      const vendorAmount = rawAmount ? (Number(rawAmount) * -1) : '';
      
      // External Document No.
      const newExternalDocNo = addition["External Document No."] || externalDocNo;
      
      // Store Code 继承逻辑 (vendor_Shopcode优先，否则基本信息)
      let newStoreCode = storeCode;
      if (storeObj.vendor_Shopcode !== undefined && storeObj.vendor_Shopcode !== null) {
        newStoreCode = storeObj.vendor_Shopcode;
      }
      
      // 记录新增供应商行的数据来源
      const amountSource = addition["InvoiceTotalTaxAmount"] 
        ? `new_additions[${index}]["InvoiceTotalAmount(Post-tax)"] * -1 (存在税行)`
        : `new_additions[${index}]["InvoiceTotalAmount"] * -1 (无税行)`;
      const newVendorRowSources = {
        'Account No.': `new_additions[${index}]["Source No."] = ${accountNo}`,
        'Amount': `${amountSource} = ${rawAmount} → ${vendorAmount}`,
        'External Document No.': `new_additions[${index}]["External Document No."] = ${newExternalDocNo}`,
        'Store Code': newStoreCode === storeCode 
          ? '继承自基本信息 storeCode' 
          : 'llm_storecode_response_by_user.vendor_Shopcode (优先)',
        '其他字段': '继承自基本信息和模板'
      };
      console.log(`[VoucherPreview] 新增供应商行 ${index + 1} 数据来源:`, newVendorRowSources);
      
      // CN地区专用：新增供应商行的Description解析
      const isCN = isCNRegion(invoice);
      const newVendorDescription = `Invoice ${yearMonth} Landlord Invoice`;
      let newVendorDescriptionCN = '';
      let newVendorDescriptionEN = '';
      
      if (isCN) {
        const parsed = parseDescriptionCNEN(newVendorDescription);
        newVendorDescriptionCN = parsed.cn;
        newVendorDescriptionEN = parsed.en;
      }
      
      return `
        <tr style="background:#f0f0f0;">
          <td>${escapeHtml(formatPostingDate(yearMonth) || '')}</td>
          <td>INVOICE</td>
          <td>${escapeHtml(voucherType)}</td>
          <td>${escapeHtml(docNo || '')}</td>
          <td style="display:none"></td>
          <td>Vendor</td>
          <td>${escapeHtml(accountNo)}</td>
          <td>${escapeHtml(newVendorDescription)}</td>
          <td></td>
          <td>${escapeHtml(vendorAmount)}</td>
          <td>${escapeHtml(currencyCode || '')}</td>
          <td style="display:none"></td>
          <td style="display:none"></td>
          <td>${escapeHtml(newStoreCode || '')}</td>
          <td>${escapeHtml(newExternalDocNo || '')}</td>
          ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(newVendorDescriptionCN)}</td>` : ''}
          ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(newVendorDescriptionEN)}</td>` : ''}
          <td class="detail-column" style="background:#F0F0F0;"></td>
          <td class="detail-column" style="background:#F0F0F0;"></td>
          <td class="detail-column" style="background:#F0F0F0;"></td>
        </tr>
      `;
    }).join('');
    
  } catch (e) {
    console.warn('[VoucherPreview] 生成新增供应商行失败:', e);
    return '';
  }
}

/**
 * 生成新增税行 HTML
 * @param {Object} invoice 发票对象
 * @param {Object} basicInfo 基本信息对象
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 新增税行 HTML
 */
function generateNewAdditionTaxRowsHtml(invoice, basicInfo, voucherType = 'Z2') {
  const { docNo, storeCode, externalDocNo, currencyCode, yearMonth } = basicInfo;
  
  try {
    if (!invoice.llm_storecode_response_by_user) return '';
    
    const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
      ? JSON.parse(invoice.llm_storecode_response_by_user)
      : invoice.llm_storecode_response_by_user;
    
    const newAdditions = storeObj.new_additions;
    if (!newAdditions || !Array.isArray(newAdditions) || newAdditions.length === 0) {
      return '';
    }
    
    // 筛选出有税行的新增项
    const taxAdditions = newAdditions.filter((addition, index) => {
      const hasTax = !!(addition["InvoiceTotalTaxAmount"] && addition["InvoiceTotalTaxAmount"] !== '' && addition["InvoiceTotalTaxAmount"] !== '0');
      if (hasTax) {
        console.log(`[VoucherPreview] 新增项${index+1}存在税行，税额: ${addition["InvoiceTotalTaxAmount"]}`);
      }
      return hasTax;
    });
    
    if (taxAdditions.length === 0) return '';
    
    console.log(`[VoucherPreview] 生成 ${taxAdditions.length} 个新增税行`);
    
    return taxAdditions.map((addition, index) => {
      const taxAmount = addition["InvoiceTotalTaxAmount"];
      
      // 判断是否为零税额，决定是否显示划线
      const parsedTaxAmount = parseFloat(taxAmount);
      const isZeroTax = (parsedTaxAmount === 0);
      
      const rowStyle = isZeroTax 
        ? `background:#e0f7fa; position:relative;` 
        : 'background:#e0f7fa;';
      
      const pseudoElementStyle = isZeroTax 
        ? `<style>.zero-tax-line-addition-${index}::after { content: ''; position: absolute; top: 50%; left: 0; right: 0; height: 2px; background: #ff0000; z-index: 10; pointer-events: none; }</style>` 
        : '';
      
      const rowClassAttr = isZeroTax ? ` class="zero-tax-line-addition-${index}"` : '';
      
      // 记录新增税行的数据来源
      const newTaxRowSources = {
        'Account No.': '445660 (固定值)',
        'Description': `Invoice ${yearMonth} TOTAL GST (模板生成)`,
        'Amount': `new_additions[${index}]["InvoiceTotalTaxAmount"] = ${taxAmount}`,
        '基本字段': '继承自基本信息',
        'Special Status': isZeroTax ? '零税额 - 显示划线（不参与计算）' : '正常税额'
      };
      console.log(`[VoucherPreview] 新增税行 ${index + 1} 数据来源:`, newTaxRowSources);
      
      // CN地区专用：新增税行的Description解析
      const isCN = isCNRegion(invoice);
      const newTaxDescription = `Invoice ${yearMonth} TOTAL GST`;
      let newTaxDescriptionCN = '';
      let newTaxDescriptionEN = '';
      
      if (isCN) {
        const parsed = parseDescriptionCNEN(newTaxDescription);
        newTaxDescriptionCN = parsed.cn;
        newTaxDescriptionEN = parsed.en;
      }
      
      return `
        ${pseudoElementStyle}
        <tr style="${rowStyle}"${rowClassAttr}>
          <td>${escapeHtml(formatPostingDate(yearMonth) || '')}</td>
          <td>INVOICE</td>
          <td>${escapeHtml(voucherType)}</td>
          <td>${escapeHtml(docNo || '')}</td>
          <td style="display:none"></td>
          <td>G/L Account</td>
          <td>445660</td>
          <td>${escapeHtml(newTaxDescription)}</td>
          <td></td>
          <td>${escapeHtml(taxAmount)}</td>
          <td>${escapeHtml(currencyCode || '')}</td>
          <td style="display:none"></td>
          <td style="display:none"></td>
          <td>${escapeHtml(storeCode || '')}</td>
          <td>${escapeHtml(externalDocNo || '')}</td>
          ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(newTaxDescriptionCN)}</td>` : ''}
          ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(newTaxDescriptionEN)}</td>` : ''}
          <td class="detail-column" style="background:#F0F0F0;"></td>
          <td class="detail-column" style="background:#F0F0F0;"></td>
          <td class="detail-column" style="background:#F0F0F0;"></td>
        </tr>
      `;
    }).join('');
    
  } catch (e) {
    console.warn('[VoucherPreview] 生成新增税行失败:', e);
    return '';
  }
}

/**
 * 生成供应商行 HTML
 * @param {Array} rowArr 数据行数组
 * @param {Object} basicInfo 基本信息对象
 * @param {Object} invoice 发票对象
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 供应商行 HTML
 */
function generateVendorRowHtml(rowArr, basicInfo, invoice, voucherType = 'Z2') {
  const { docNo, storeCode, externalDocNo, sourceNo, currencyCode, yearMonth } = basicInfo;
  
  // 获取供应商行的金额
  const vendorAmount = calculateTotalAmount(rowArr, invoice);
  
  // 如果有数据行且sourceNo不是600000且有金额，则生成供应商行
  if (rowArr.length > 0 && sourceNo !== '600000' && vendorAmount) {
    const vendorAmountValue = Number(vendorAmount) * -1;
    
    // 🆕 供应商行专用的 Store Code 逻辑：优先使用 vendor_Shopcode
    let vendorStoreCode = storeCode; // 默认使用基本信息的 storeCode
    try {
      if (invoice.llm_storecode_response_by_user) {
        const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
          ? JSON.parse(invoice.llm_storecode_response_by_user)
          : invoice.llm_storecode_response_by_user;
        
        if (storeObj.vendor_Shopcode !== undefined && storeObj.vendor_Shopcode !== null) {
          vendorStoreCode = storeObj.vendor_Shopcode;
          console.log('[VoucherPreview] 供应商行使用 vendor_Shopcode:', vendorStoreCode);
        }
      }
    } catch (e) {
      console.warn('[VoucherPreview] 供应商行解析 vendor_Shopcode 失败:', e);
    }
    
    // 记录供应商行的数据来源
    const vendorRowSources = {
      'Vendor No.': sourceNo + ' (来源: 基本信息 Source_No)',
      'Description': `Invoice ${yearMonth} Landlord Invoice (模板生成)`,
      'Amount': `${vendorAmountValue} (负数计算: ${vendorAmount} * -1, 来源: 数据行总和计算或 llm_storecode_response_by_user)`,
      'Store Code': vendorStoreCode === storeCode 
        ? '继承自基本信息 storeCode' 
        : 'llm_storecode_response_by_user.vendor_Shopcode (优先)',
      '基本字段': '继承自基本信息'
    };
    console.log('[VoucherPreview] 供应商行数据来源:', vendorRowSources);
    
    // CN地区专用：供应商行的Description解析
    const isCN = isCNRegion(invoice);
    const vendorDescription = `Invoice ${yearMonth} Landlord Invoice`;
    let vendorDescriptionCN = '';
    let vendorDescriptionEN = '';
    
    if (isCN) {
      const parsed = parseDescriptionCNEN(vendorDescription);
      vendorDescriptionCN = parsed.cn;
      vendorDescriptionEN = parsed.en;
    }
    
    // Project Code 不适用于供应商汇总行，留空占位
    return `
      <tr style="background:#f0f0f0;">
        <td>${escapeHtml(formatPostingDate(yearMonth) || '')}</td>
        <td>INVOICE</td>
        <td>${escapeHtml(voucherType)}</td>
        <td>${escapeHtml(docNo || '')}</td>
        <td style="display:none"></td>
        <td>Vendor</td>
        <td>${escapeHtml(sourceNo || '')}</td>
        <td>${escapeHtml(vendorDescription)}</td>
        <td></td>
        <td>${escapeHtml(vendorAmountValue || '')}</td>
        <td>${escapeHtml(currencyCode || '')}</td>
        <td style="display:none"></td>
        <td style="display:none"></td>
        <td>${escapeHtml(vendorStoreCode || '')}</td>
        <td></td>
        <td>${escapeHtml(externalDocNo || '')}</td>
        ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(vendorDescriptionCN)}</td>` : ''}
        ${isCN ? `<td class="detail-column cn-column" style="background:#F0F0F0;">${escapeHtml(vendorDescriptionEN)}</td>` : ''}
        <td class="detail-column" style="background:#F0F0F0;"></td>
        <td class="detail-column" style="background:#F0F0F0;"></td>
        <td class="detail-column" style="background:#F0F0F0;"></td>
      </tr>
    `;
  }
  return '';
}

/**
 * 生成自定义表格 HTML
 * @param {Array} rowArr 数据行数组
 * @param {Object} invoice 发票对象
 * @param {string} dataSource 数据源类型 ('customtext' 或 'mapping')
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 完整的表格 HTML
 */
export function generateCustomVoucherTableHtml(rowArr, invoice, dataSource = 'mapping', voucherType = 'Z2') {
  console.log(`[VoucherPreview] 生成凭证表格 - 数据源: ${dataSource}, 行数: ${rowArr?.length || 0}, Voucher Type: ${voucherType}`);
  
  const basicInfo = extractBasicInfo(invoice, voucherType);
  const summaryRowHtml = generateSummaryRowHtml(invoice);
  const headerHtml = generateTableHeaderHtml(invoice);
  const dataRows = generateDataRowsHtml(rowArr, basicInfo, invoice, dataSource, voucherType);
  
  const taxRow = generateTaxRowHtml(invoice, basicInfo, rowArr, voucherType);
  // 🎯 新增：生成新增项的税行
  const newAdditionTaxRows = generateNewAdditionTaxRowsHtml(invoice, basicInfo, voucherType);
  const vendorRowHtml = generateVendorRowHtml(rowArr, basicInfo, invoice, voucherType);
  
  // 🎯 新增：生成额外的供应商行
  const newAdditionVendorRows = generateNewAdditionVendorRowsHtml(invoice, basicInfo, voucherType);
  
  const finalHtml = `
    ${generateTableToggleStyle()}
    <div class="invoice-block" style="margin-bottom: 2em; border: 1px solid #eee; padding: 1.5em; border-radius: 12px; background: #f8fafb;">
      <table style="border-collapse: collapse; width: 100%; background: #fff; border-radius: 8px; overflow: hidden;">
        <thead>
          ${summaryRowHtml}
          ${headerHtml}
        </thead>
        <tbody>
          ${dataRows}
          ${taxRow}
          ${newAdditionTaxRows}
          ${vendorRowHtml}
          ${newAdditionVendorRows}
        </tbody>
      </table>
    </div>
  `;
  
  console.log(`[VoucherPreview] 表格生成完成 - HTML长度: ${finalHtml.length} 字符`);
  return finalHtml;
}

/**
 * 处理 llm_itemlist_accounting_mapping_response_by_user 数据
 * @param {Object} invoice 发票对象
 * @returns {Array} 处理后的映射数组
 */
export function processAccountingMappingData(invoice) {
  console.log(`[VoucherPreview-ProcessMapping] ===== processAccountingMappingData开始 =====`);
  let mappingArrByUser = [];
  
  if (!invoice.llm_itemlist_accounting_mapping_response_by_user) {
    console.log(`[VoucherPreview-ProcessMapping] ❌ llm_itemlist_accounting_mapping_response_by_user不存在`);
    return mappingArrByUser;
  }
  let userMappingData = invoice.llm_itemlist_accounting_mapping_response_by_user;
  console.log(`[VoucherPreview-ProcessMapping] ✅ 原始mapping数据存在，类型:`, typeof userMappingData);
  
  if (typeof userMappingData === 'string') {
    try {
      userMappingData = JSON.parse(userMappingData);
    } catch (e) {
      console.error('[VoucherPreview] Failed to parse llm_itemlist_accounting_mapping_response_by_user:', e);
      return mappingArrByUser;
    }
  }
  
  // 优先检查 mappingArrByUser 结构
  if (userMappingData.mappingArrByUser && Array.isArray(userMappingData.mappingArrByUser)) {
    mappingArrByUser = userMappingData.mappingArrByUser;
    return mappingArrByUser;
  }
  
  // 回退到 content 结构
  if (userMappingData.content && Array.isArray(userMappingData.content)) {
    console.log(`[VoucherPreview-ProcessMapping] 🔄 使用content结构，项目数:`, userMappingData.content.length);
    
    mappingArrByUser = userMappingData.content.map((contentItem, index) => {
      const llmResponseByUser = contentItem.llm_response_by_user || {};
      
      // 🔍 检查VAT_item字段
      console.log(`[VoucherPreview-ProcessMapping] 项目[${index}] VAT检查:`);
      console.log(`[VoucherPreview-ProcessMapping] - InvoiceItemIndex:`, llmResponseByUser['InvoiceItemIndex']);
      console.log(`[VoucherPreview-ProcessMapping] - VAT_item字段:`, llmResponseByUser['VAT_item']);
      console.log(`[VoucherPreview-ProcessMapping] - VAT_item类型:`, typeof llmResponseByUser['VAT_item']);
      console.log(`[VoucherPreview-ProcessMapping] - 完整llmResponseByUser:`, llmResponseByUser);
      
      // 构造完整对象结构
      return {
        'Original OCR text line': llmResponseByUser['Original OCR text line'] || '',
        'InvoiceItemAmount': llmResponseByUser.InvoiceItemAmount || '',
        'InvoiceCurrencyCode': llmResponseByUser.InvoiceCurrencyCode || '',
        'InvoiceItemName': llmResponseByUser.InvoiceItemName || '',
        // 添加 llm_response 结构
        llm_response: {
          'accounting.Accounting_Item_No.': llmResponseByUser['accounting.Accounting_Item_No.(User)'] || llmResponseByUser['accounting.Accounting_Item_No.'] || '',
          'Original OCR text line': llmResponseByUser['Original OCR text line'] || '',
          'InvoiceNumber': llmResponseByUser.InvoiceNumber || '',
          'accounting.Accounting_Item_Name': llmResponseByUser['accounting.Accounting_Item_No.(User)'] === '[600000]-[Exclude]' ? 'Exclude' : 'Include',
          'accounting.keyword-list.match.analysis': 'Completely-match',
          'accounting.semantic_definition.match.analysis': 'Completely-match'
        },
        // 添加 llm_response_by_user 结构（与 customtext 格式兼容）
        llm_response_by_user: {
          'accounting.Accounting_Item_No.(User)': llmResponseByUser['accounting.Accounting_Item_No.(User)'] || '',
          'Original OCR text line': llmResponseByUser['Original OCR text line'] || '',
          'Amount': llmResponseByUser['InvoiceItemAmount(User)'] || llmResponseByUser.InvoiceItemAmount || '',
          'Row_Type': contentItem.Row_Type || 'item', // 默认为 item
          'InvoiceItemIndex': llmResponseByUser['InvoiceItemIndex'] || '',
          // 🔍 确保 VAT_item 字段被正确传递
          ...(llmResponseByUser['VAT_item'] !== undefined && { 'VAT_item': llmResponseByUser['VAT_item'] }),
          // 🆕 透传 ProjectCode 字段，保持与原始结构一致
          ...(llmResponseByUser['ProjectCode'] !== undefined && { 'ProjectCode': llmResponseByUser['ProjectCode'] })
        }
      };
    });
    
    console.log(`[VoucherPreview-ProcessMapping] ✅ content处理完成，生成项目数:`, mappingArrByUser.length);
    
    // 🔍 最终检查每个项目的VAT_item字段
    mappingArrByUser.forEach((item, index) => {
      const vatItem = item.llm_response_by_user?.['VAT_item'];
      if (vatItem !== undefined) {
        console.log(`[VoucherPreview-ProcessMapping] 最终项目[${index}] 包含VAT_item:`, vatItem);
      }
    });
  } else {
    console.log(`[VoucherPreview-ProcessMapping] ❌ content结构不存在或不是数组`);
  }
  
  console.log(`[VoucherPreview-ProcessMapping] ===== processAccountingMappingData结束 =====`);
  return mappingArrByUser;
}

/**
 * 处理 llm_customtext_by_user 数据
 * @param {Object} invoice 发票对象
 * @returns {Array} 处理后的自定义数组
 */
export function processCustomTextData(invoice) {

  let customArr = [];
  
  if (!invoice.llm_customtext_by_user) {

    return customArr;
  }
  
  try {
    let customObj = typeof invoice.llm_customtext_by_user === 'string'
      ? JSON.parse(invoice.llm_customtext_by_user)
      : invoice.llm_customtext_by_user;
    
    if (customObj && Array.isArray(customObj.content) && customObj.content.length > 0) {
      customArr = customObj.content;

    }
  } catch (err) {
    console.error('[VoucherPreview] llm_customtext_by_user parsing failed:', err);
  }
  
  return customArr;
}

/**
 * 生成空数据凭证表格 HTML（显示标准凭证表格格式但无数据）
 * @param {Object} invoice 发票对象
 * @param {string} voucherType 凭证类型
 * @returns {string} 空数据凭证表格 HTML
 */
function generateEmptyVoucherTableHtml(invoice, voucherType = 'Z2') {
  const summaryRowHtml = generateSummaryRowHtml(invoice);
  const headerHtml = generateTableHeaderHtml(invoice);
  
  // 动态计算列数：基础18列 + CN地区2列
  const isCN = isCNRegion(invoice);
  const colSpan = isCN ? 20 : 18;
  
  console.log(`[VoucherPreview-EmptyTable] 空表格列数: ${colSpan} (CN地区: ${isCN})`);
  
  return `
    ${generateTableToggleStyle()}
    <div class="invoice-block" style="margin-bottom: 2em; border: 1px solid #eee; padding: 1.5em; border-radius: 12px; background: #f8fafb;">
      <table style="border-collapse: collapse; width: 100%; background: #fff; border-radius: 8px; overflow: hidden;">
        <thead>
          ${summaryRowHtml}
          ${headerHtml}
        </thead>
        <tbody>
          <tr><td colspan="${colSpan}" style="text-align:center; padding:20px; color:#7f8c8d;">No data available</td></tr>
        </tbody>
      </table>
    </div>
  `;
}

/**
 * 生成基本信息表格 HTML（当没有详细数据时使用）
 * @param {Object} invoice 发票对象
 * @returns {string} 基本信息表格 HTML
 */
export function generateBasicInfoTableHtml(invoice) {

  return `
    <div style="margin-bottom: 2em; border: 1px solid #eee; padding: 1.5em; border-radius: 12px; background: #f8fafb;">
      <table style="border-collapse: collapse; width: 100%; background: #fff; border-radius: 8px; overflow: hidden;">
        <thead>
          <tr>
            <td colspan="4" style="background:#f9f9f9; color:#2c3e50; font-size:15px; font-weight:500; padding:12px 15px;">
              voucher_filename(${escapeHtml(invoice.voucher_filename || '')}),
              uploaded(${escapeHtml((invoice.uploaded_at || '').slice(0,16))}),
              processed(${escapeHtml((invoice.processed_at || '').slice(0,16))}),
              ${escapeHtml(invoice.status || '')},
              [${escapeHtml(invoice.file_key_s3 || '')}]
            </td>
          </tr>
          <tr>
            <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Field</th>
            <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Value</th>
            <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Status</th>
            <th style="background:#34495e; color:white; padding:12px 15px; text-align:left;">Year Month</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding:12px 15px; border: 1px solid #bdc3c7;">Invoice ID</td>
            <td style="padding:12px 15px; border: 1px solid #bdc3c7;">${escapeHtml(invoice.invoice_id || '')}</td>
            <td style="padding:12px 15px; border: 1px solid #bdc3c7;">${escapeHtml(invoice.status || '')}</td>
            <td style="padding:12px 15px; border: 1px solid #bdc3c7;">${escapeHtml(invoice.year_month || '')}</td>
          </tr>
          <tr>
            <td colspan="4" style="text-align:center; padding:20px; color:#7f8c8d;">
              No detailed voucher data available. Please ensure llm_customtext_by_user or mapping data is present.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

/**
 * 主要的凭证预览表格生成函数
 * @param {Object} invoice 发票对象
 * @param {string} voucherType 凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 完整的表格 HTML
 */
export function generateVoucherTablePreview(invoice, voucherType = 'Z2') {

  console.log('[VoucherPreview-Main] 📊 ===== 凭证表格预览开始 =====');
  console.log('[VoucherPreview-Main] 发票ID:', invoice?.invoice_id || 'Unknown');
  console.log('[VoucherPreview-Main] 发票对象存在?', !!invoice);
  console.log('[VoucherPreview-Main] Voucher Type:', voucherType);
  
  // 🆕 立即测试CN地区检测
  const isCNMain = isCNRegion(invoice);
  console.log('[VoucherPreview-Main] 🌍 CN地区检测结果:', isCNMain);
  if (isCNMain) {
    console.log('[VoucherPreview-Main] ✅ 当前为CN地区，将显示Description_CN和Description_EN列');
  } else {
    console.log('[VoucherPreview-Main] ❌ 当前非CN地区，不显示CN专用列');
  }
  
  if (!invoice) {
    console.log('[VoucherPreview-Main] ❌ 发票对象不存在，返回默认消息');
    return '<div style="padding:20px;text-align:center;color:#888;">No invoice data available</div>';
  }
  
  console.log('[VoucherPreview-Main] 📋 发票对象字段:', Object.keys(invoice));
  
  // 🆕 专门检查v2数据源
  console.log('[VoucherPreview-Main] 🔍 检查v2数据源:');
  console.log('[VoucherPreview-Main] - llm_itemlist_accounting_mapping_response_v2存在:', !!(invoice.llm_itemlist_accounting_mapping_response_v2));
  if (invoice.llm_itemlist_accounting_mapping_response_v2) {
    try {
      let v2Check = invoice.llm_itemlist_accounting_mapping_response_v2;
      if (typeof v2Check === 'string') v2Check = JSON.parse(v2Check);
      console.log('[VoucherPreview-Main] - v2数据是数组:', Array.isArray(v2Check));
      console.log('[VoucherPreview-Main] - v2数据长度:', Array.isArray(v2Check) ? v2Check.length : 'N/A');
      if (Array.isArray(v2Check) && v2Check.length > 0) {
        console.log('[VoucherPreview-Main] - v2第一项示例:', v2Check[0]);
      }
    } catch (e) {
      console.error('[VoucherPreview-Main] ❌ v2数据解析失败:', e);
    }
  }
  
  // 优先检查 llm_customtext_by_user
  console.log('[VoucherPreview-Main] 步骤1: 检查 llm_customtext_by_user');
  const customArr = processCustomTextData(invoice);
  if (customArr.length > 0) {
    console.log('[VoucherPreview-Main] ✅ 使用 llm_customtext_by_user 数据，行数:', customArr.length);
    return generateCustomVoucherTableHtml(customArr, invoice, 'customtext', voucherType);
  }
  
  // 回退到 llm_itemlist_accounting_mapping_response_by_user
  console.log('[VoucherPreview-Main] 步骤2: 检查 llm_itemlist_accounting_mapping_response_by_user');
  const mappingArrByUser = processAccountingMappingData(invoice);
  if (mappingArrByUser.length > 0) {
    console.log('[VoucherPreview-Main] ✅ 使用 llm_itemlist_accounting_mapping_response_by_user 数据，行数:', mappingArrByUser.length);
    return generateCustomVoucherTableHtml(mappingArrByUser, invoice, 'mapping', voucherType);
  }
  
  // 如果没有可用数据，显示标准凭证表格格式但无数据
  console.log('[VoucherPreview-Main] ❌ 没有找到可用的数据源，显示空数据凭证表格');
  return generateEmptyVoucherTableHtml(invoice, voucherType);
}