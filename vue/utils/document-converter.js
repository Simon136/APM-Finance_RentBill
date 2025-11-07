/**
 * Document No. 转换工具函数
 * 用于处理基于 Voucher Type 的 Document No. 转换
 */

/**
 * 根据 Voucher Type 转换 Document No.
 * @param {string} docNo - 原始 Document No.
 * @param {string} voucherType - 目标凭证类型 ('Z2' 或 'Z5')
 * @returns {string} 转换后的 Document No.
 */
export function convertDocumentNoByVoucherType(docNo, voucherType) {
  if (!docNo || typeof docNo !== 'string') {
    console.log('[DocumentConverter] 无效的 Document No.:', docNo);
    return docNo;
  }

  const originalDocNo = docNo;
  
  // Z2 ↔ Z5 转换逻辑
  if (voucherType === 'Z2' && docNo.startsWith('Z5')) {
    // Z5 → Z2: Z525105004 → Z225105004
    docNo = docNo.replace(/^Z5/, 'Z2');
    console.log('[DocumentConverter] Z5 → Z2 转换:', originalDocNo, '→', docNo);
  } else if (voucherType === 'Z5' && docNo.startsWith('Z2')) {
    // Z2 → Z5: Z225105004 → Z525105004
    docNo = docNo.replace(/^Z2/, 'Z5');
    console.log('[DocumentConverter] Z2 → Z5 转换:', originalDocNo, '→', docNo);
  } else {
    console.log('[DocumentConverter] 无需转换 - Voucher Type:', voucherType, 'Document No.:', docNo);
  }

  return docNo;
}