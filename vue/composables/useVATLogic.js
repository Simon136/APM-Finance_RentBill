/**
 * VAT相关业务逻辑组合函数
 */
const { ref, computed } = Vue;

export function useVATLogic() {
  
  /**
   * 检测单行是否为VAT item
   */
  const detectVATItem = (mappingArrByUser, index) => {
    try {
      if (mappingArrByUser && Array.isArray(mappingArrByUser) && index < mappingArrByUser.length) {
        const byUserItem = mappingArrByUser[index];
        const llmResponseByUser = byUserItem ? byUserItem.llm_response_by_user : null;
        
        if (llmResponseByUser && llmResponseByUser.VAT_item === "true") {
          return true;
        }
      }
      return false;
    } catch (e) {
      console.warn('[VAT检测] VAT_item字段解析失败:', e);
      return false;
    }
  };

  /**
   * 检测是否存在VAT items
   */
  const hasVATItems = (mappingArrByUser) => {
    if (!mappingArrByUser || !Array.isArray(mappingArrByUser)) {
      return false;
    }
    return mappingArrByUser.some(item => 
      item && item.llm_response_by_user && item.llm_response_by_user.VAT_item === "true"
    );
  };

  /**
   * 根据VAT状态获取Store Code
   */
  const getStoreCodeByVAT = (invoice, isVATItem, defaultStoreCode) => {
    if (!isVATItem) {
      return defaultStoreCode;
    }

    // VAT item使用 vendor_Shopcode
    try {
      if (invoice && invoice.llm_storecode_response_by_user) {
        const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
          ? JSON.parse(invoice.llm_storecode_response_by_user)
          : invoice.llm_storecode_response_by_user;
        
        if (storeObj && storeObj.vendor_Shopcode !== undefined && storeObj.vendor_Shopcode !== null) {
          return storeObj.vendor_Shopcode;
        }
      }
    } catch (e) {
      console.warn('[VAT Store Code] 解析vendor_Shopcode失败:', e);
    }

    return defaultStoreCode;
  };

  /**
   * 获取税行的Store Code（基于是否存在VAT items）
   */
  const getTaxStoreCode = (invoice, mappingArrByUser, defaultStoreCode) => {
    try {
      if (invoice && invoice.llm_storecode_response_by_user) {
        const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
          ? JSON.parse(invoice.llm_storecode_response_by_user)
          : invoice.llm_storecode_response_by_user;
        
        // 检查是否有任何VAT item存在
        const hasVAT = hasVATItems(mappingArrByUser);
        
        if (hasVAT && storeObj && storeObj.vendor_Shopcode !== undefined && storeObj.vendor_Shopcode !== null) {
          return storeObj.vendor_Shopcode;
        }
      }
    } catch (e) {
      console.warn('[税行VAT Store Code] 解析失败:', e);
    }
    
    return defaultStoreCode;
  };

  /**
   * 获取供应商行的Store Code（优先使用vendor_Shopcode）
   */
  const getVendorStoreCode = (invoice, defaultStoreCode) => {
    try {
      if (invoice && invoice.llm_storecode_response_by_user) {
        const storeObj = typeof invoice.llm_storecode_response_by_user === 'string'
          ? JSON.parse(invoice.llm_storecode_response_by_user)
          : invoice.llm_storecode_response_by_user;
        
        if (storeObj.vendor_Shopcode !== undefined && storeObj.vendor_Shopcode !== null) {
          return storeObj.vendor_Shopcode;
        }
      }
    } catch (e) {
      console.warn('[供应商行VAT Store Code] 解析失败:', e);
    }
    
    return defaultStoreCode;
  };

  return {
    detectVATItem,
    hasVATItems,
    getStoreCodeByVAT,
    getTaxStoreCode,
    getVendorStoreCode
  };
}