/**
 * Voucher工具函数
 */

/**
 * DynamoDB格式转换为普通JSON
 */
export function dynamoDBToNormalJson(obj) {
  if (obj == null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(dynamoDBToNormalJson);
  const typeKeys = ['S', 'N', 'BOOL', 'NULL', 'M', 'L', 'SS', 'NS', 'BS'];
  const keys = Object.keys(obj);
  if (keys.length === 1 && typeKeys.includes(keys[0])) {
    switch (keys[0]) {
      case 'S': return obj.S;
      case 'N': return Number(obj.N);
      case 'BOOL': return obj.BOOL;
      case 'NULL': return null;
      case 'M': return dynamoDBToNormalJson(obj.M);
      case 'L': return obj.L.map(dynamoDBToNormalJson);
      case 'SS': return obj.SS;
      case 'NS': return obj.NS.map(Number);
      case 'BS': return obj.BS;
    }
  }
  const out = {};
  for (const k in obj) {
    out[k] = dynamoDBToNormalJson(obj[k]);
  }
  return out;
}

/**
 * HTML转义
 */
export function escapeHtml(str) {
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
 * 格式化发布日期
 */
export function formatPostingDate(ym) {
  if (!ym || typeof ym !== 'string' || ym.length !== 6) return '';
  const year = ym.slice(0, 4);
  const month = ym.slice(4, 6);
  return `${month}/01/${year}`;
}

/**
 * 获取凭证类型
 */
export function getVoucherType(inv) {
  try {
    if (!inv.llm_storecode_response_by_user) {
      return 'Z2';
    }
    
    let obj = inv.llm_storecode_response_by_user;
    if (typeof obj === 'string') {
      obj = JSON.parse(obj);
    }
    
    const voucherType = obj.voucher_type || 'Z2';
    return voucherType;
  } catch (error) {
    console.error('getVoucherType: Error parsing llm_storecode_response_by_user for voucher_type:', error, 'defaulting to Z2');
    return 'Z2';
  }
}

/**
 * 提取括号内的第一个值
 */
export function extractFirstBracketValue(str) {
  if (!str || typeof str !== 'string') return str;
  const match = str.match(/\[([^\]]+)\]/);
  return match ? match[1] : str;
}

/**
 * 获取Document No.优先级处理
 */
export function getDocumentNoWithPriority(inv) {
  // 优先从 document_number 字段读取
  try {
    if (inv.llm_storecode_response_by_user) {
      const storeObj = typeof inv.llm_storecode_response_by_user === 'string'
        ? JSON.parse(inv.llm_storecode_response_by_user)
        : inv.llm_storecode_response_by_user;
      
      if (storeObj.document_number) {
        return storeObj.document_number;
      }
    }
  } catch (e) {
    console.warn('[CheckVoucher-Utils] 解析 document_number 失败:', e);
  }
  
  // 回退到现有逻辑
  const fallbackDocNo = inv.voucher_filename || '';
  return fallbackDocNo;
}

/**
 * 从发票数据中提取字段的通用函数
 */
export function extractInvoiceField(inv, fieldName, options = {}) {
  const { fallbackField, useDynamoDB = true } = options;
  
  try {
    if (!inv.llm_storecode_response_by_user) {
      return '';
    }
    
    let obj = inv.llm_storecode_response_by_user;
    if (typeof obj === 'string') {
      obj = JSON.parse(obj);
    }
    
    if (!obj.hasOwnProperty(fieldName)) {
      return '';
    }
    
    const result = obj[fieldName].value_by_user || obj[fieldName].value || '';
    return result;
  } catch (e) {
    console.log(`❌ Error parsing llm_storecode_response_by_user for ${fieldName}:`, e.message);
    
    // 尝试使用DynamoDB格式
    if (useDynamoDB) {
      try {
        const obj = dynamoDBToNormalJson(inv.llm_storecode_response);
        return obj && obj[fieldName] ? obj[fieldName].value : '';
      } catch (e2) {
        return '';
      }
    }
    
    return '';
  }
}

/**
 * 从发票数据中提取多个可能字段的值
 */
export function extractInvoiceFieldWithFallback(inv, fieldNames, options = {}) {
  for (const fieldName of fieldNames) {
    const value = extractInvoiceField(inv, fieldName, options);
    if (value) return value;
  }
  return '';
}