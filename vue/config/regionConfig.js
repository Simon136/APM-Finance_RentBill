/**
 * 地区配置文件
 * 处理不同地区的数据显示和处理差异
 */

export const REGION_CONFIGS = {
  HK: {
    currency: 'HKD',
    // HK地区保持原有逻辑
    ocrDisplayFormat: 'original'
  },
  SG: {
    currency: 'SGD', 
    ocrDisplayFormat: 'original'
  },
  CN: {
    currency: 'CNY',
    // CN地区需要组合显示格式
    ocrDisplayFormat: 'combined',
    // CN地区描述选项配置
    descriptionOptions: [
      '[电费]-[Electricity]',
      '[固定租]-[Fixed Rent]',
      '[管理费]-[Management Fee]',
      '[推广费]-[Promotion Fee]',
      '[Pos机使用费]-[POS Machine Rental cost]',
      '[固定租]-[Promotion Fee]',
      '[推广费]-[Management fee]',
      '[管理费]-[Management fee_Warehouse]',
      '[管理费_储物室]-[Management fee_Warehouse]',
      '[管理费_储物室]-[Management fee]',
      '[手续费]-[Handling charge]',
      '[提成租]-[% Rent]',
      '[销售费用_***]-[Publicity and marketing expenses]',
      '[办公用品]-[Stationery]',
      '[法律服务费_续约合同]-[Legal and Professional fees]',
      '[增值税9%]-[VAT9%]',
      '[增值税13%]-[VAT13%]',
      '[增值税6%]-[VAT6%]',
      '[增值税*]-[VAT*]'
    ]
  }
};

/**
 * 获取OCR显示值 - CN地区特殊处理
 * @param {Object} item - 数据项
 * @param {string} regionCountry - 地区国家代码 ('HK', 'SG', 'CN')
 * @param {string} invoiceId - 发票ID，用于日志标识
 * @returns {string} 处理后的OCR显示值
 */
export function getOcrDisplayValue(item, regionCountry = 'HK', invoiceId = '') {
  console.log(`[🌏 OCR_REGION] 开始处理OCR显示值 - 发票ID: ${invoiceId}, 地区: ${regionCountry}`);
  
  // 获取基础OCR文本
  const originalOcr = item['Original OCR text line'] || 
                     (item.llm_response && item.llm_response['Original OCR text line']) || '';
  
  console.log(`[🌏 OCR_REGION] 原始OCR文本: "${originalOcr}"`);
  
  // 非CN地区保持原逻辑
  if (regionCountry !== 'CN') {
    console.log(`[🌏 OCR_REGION] ${regionCountry}地区 - 使用原始OCR格式`);
    return originalOcr;
  }
  
  // CN地区的特殊组合逻辑：originalOcr + "_" + itemName + "_" + itemDesc
  console.log(`[🌏 OCR_REGION] CN地区 - 开始组合OCR格式`);
  
  const itemName = item.InvoiceItemName || 
                  (item.llm_response && item.llm_response.InvoiceItemName) || '';
  const itemDesc = item.InvoiceItemDescription || 
                  (item.llm_response && item.llm_response.InvoiceItemDescription) || '';
  
  console.log(`[🌏 OCR_REGION] CN地区数据提取:`, {
    原始OCR: originalOcr,
    项目名称: itemName,
    项目描述: itemDesc
  });
  
  // 组合格式：[项目名称]_[项目描述]_[原始OCR]
  const combinedOcr = `[${itemName}]_[${itemDesc}]_[${originalOcr}]`;
  console.log(`[🌏 OCR_REGION] CN地区组合结果: "${combinedOcr}"`);
  
  return combinedOcr;
}

/**
 * 获取地区配置
 * @param {string} region - 地区代码
 * @returns {Object} 地区配置对象
 */
export function getRegionConfig(region) {
  return REGION_CONFIGS[region] || REGION_CONFIGS.HK;
}

/**
 * 获取CN地区的描述选项
 * @param {string} regionCountry - 地区国家代码
 * @returns {Array} 描述选项数组
 */
export function getDescriptionOptions(regionCountry) {
  if (regionCountry === 'CN') {
    console.log(`[🌏 DESC_OPTIONS] 获取CN地区描述选项，共${REGION_CONFIGS.CN.descriptionOptions.length}个选项`);
    return REGION_CONFIGS.CN.descriptionOptions;
  }
  return [];
}