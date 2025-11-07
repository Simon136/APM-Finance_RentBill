/**
 * 会计映射表组件
 */
import { escapeHtml, formatPostingDate } from '../../utils/voucher-utils.js';
import { useVATLogic } from '../../composables/useVATLogic.js';

// Vue不需要导入，因为它是全局可用的

export default {
  name: 'AccountingMappingTable',
  props: {
    mappingArr: {
      type: Array,
      default: () => []
    },
    summaryRowHtml: {
      type: String,
      default: ''
    },
    yearMonth: {
      type: String,
      default: ''
    },
    documentNo: {
      type: String,
      default: ''
    },
    storeCode: {
      type: String,
      default: ''
    },
    currencyCode: {
      type: String,
      default: ''
    },
    invoiceTotalAmount: {
      type: String,
      default: ''
    },
    sourceNo: {
      type: String,
      default: ''
    },
    externalDocumentNo: {
      type: String,
      default: ''
    },
    mappingArrByUser: {
      type: Array,
      default: () => []
    },
    invoiceTotalTaxAmount: {
      type: String,
      default: ''
    },
    voucherType: {
      type: String,
      default: 'Z2'
    },
    invoice: {
      type: Object,
      required: true
    }
  },

  setup(props) {
    const { detectVATItem, hasVATItems, getStoreCodeByVAT, getTaxStoreCode, getVendorStoreCode } = useVATLogic();

    // 生成表格行数据
    const generateTableRows = () => {
      if (!Array.isArray(props.mappingArr) || props.mappingArr.length === 0) {
        return [];
      }

      // 准备 customObj 供 Vendor 行等字段使用
      let customObj = {};
      if (props.mappingArrByUser && props.mappingArrByUser.length > 0 && props.mappingArrByUser[0].llm_response_by_user) {
        customObj.Source_No = props.sourceNo;
        customObj.InvoiceTotalAmount = props.invoiceTotalAmount;
      }

      return props.mappingArr.map((item, index) => {
        const input = item.input || {};
        const resp = item.llm_response || {};
        const user = item.llm_response_by_user || {};
        const isVendor = user['Row_Type'] === 'vendor';

        // 处理账户号码和金额
        let accountNoRaw = '';
        let amountValue = '';
        let descriptionByUser = '';

        if (isVendor) {
          accountNoRaw = customObj.Source_No || '';
          amountValue = customObj.InvoiceTotalAmount ? Number(customObj.InvoiceTotalAmount) * -1 : '';
          descriptionByUser = `Invoice ${props.yearMonth} Landlord Invoice`;
        } else {
          accountNoRaw = user['accounting.Accounting_Item_No.(User)'] || user['Account_No'] || '';
          amountValue = user['Amount'] || user['InvoiceItemAmount(User)'] || user['InvoiceItemAmount'] || input.InvoiceItemAmount || input['InvoiceItemAmount(Pre-tax)'] || '';
          
          // Description 优先级处理
          descriptionByUser = getDescriptionByPriority(user, props.mappingArrByUser, index, input);
        }

        // Account No. 只显示数字部分
        let accountNoValue = '';
        if (typeof accountNoRaw === 'string') {
          const match = accountNoRaw.match(/(\d{4,})/);
          accountNoValue = match ? match[1] : accountNoRaw;
        } else {
          accountNoValue = accountNoRaw;
        }

        // 跳过 600000 账户
        if (accountNoValue === '600000') {
          return null;
        }

        // Description2
        let description2 = user['Description2'] || '';

        // 行样式处理
        const trStyle = getRowStyle(resp);

        // V2数据获取
        const v2Data = getV2Data(props.invoice, user, input, index);

        // VAT检测和Store Code处理
        const isVATItem = detectVATItem(props.mappingArrByUser, index);
        const finalStoreCode = getStoreCodeByVAT(props.invoice, isVATItem, props.storeCode);

        return {
          index,
          trStyle,
          cells: [
            escapeHtml(formatPostingDate(props.yearMonth) || ''),
            'INVOICE',
            escapeHtml(props.voucherType || 'Z2'),
            escapeHtml(props.documentNo || ''),
            escapeHtml(input.InvoiceItemIndex || ''), // hidden
            'G/L Account',
            escapeHtml(accountNoValue),
            escapeHtml(descriptionByUser || ''),
            escapeHtml(description2 || ''),
            escapeHtml(amountValue || ''),
            escapeHtml(props.currencyCode || ''),
            escapeHtml(resp["source file name"] || ''), // hidden
            escapeHtml(input.InvoiceItemName || ''), // hidden
            escapeHtml(finalStoreCode || ''),
            escapeHtml(props.externalDocumentNo || ''),
            escapeHtml(v2Data.v2OriginalOcr), // v2 fields
            escapeHtml(v2Data.v2ItemName),
            escapeHtml(v2Data.v2ItemDesc)
          ]
        };
      }).filter(row => row !== null);
    };

    // Description 优先级处理
    const getDescriptionByPriority = (user, mappingArrByUser, index, input) => {
      // Priority 1: user['Description'] 
      let descriptionByUser = user['Description'] || '';
      
      if (!descriptionByUser && Array.isArray(mappingArrByUser) && mappingArrByUser.length > 0) {
        try {
          // Try to match by InvoiceItemIndex first
          let fallbackItem = null;
          if (user['InvoiceItemIndex'] !== undefined && user['InvoiceItemIndex'] !== null) {
            fallbackItem = mappingArrByUser.find(item => 
              item.llm_response_by_user && item.llm_response_by_user['InvoiceItemIndex'] === user['InvoiceItemIndex']
            );
          }
          
          // If no match by InvoiceItemIndex, try array position as fallback
          if (!fallbackItem && index < mappingArrByUser.length) {
            fallbackItem = mappingArrByUser[index];
          }
          
          // Extract Description(User) if found
          if (fallbackItem && fallbackItem.llm_response_by_user && fallbackItem.llm_response_by_user['Description(User)']) {
            descriptionByUser = fallbackItem.llm_response_by_user['Description(User)'];
          }
        } catch (error) {
          console.warn('⚠️ [Description Priority 2] Error accessing mappingArrByUser:', error);
        }
      }
      
      // Priority 3: user['Original OCR text line']
      if (!descriptionByUser) {
        descriptionByUser = user['Original OCR text line'] || '';
      }
      
      // Priority 4: input['Original OCR text line']
      if (!descriptionByUser) {
        descriptionByUser = input['Original OCR text line'] || '';
      }

      return descriptionByUser;
    };

    // 获取行样式
    const getRowStyle = (resp) => {
      const isExclude = resp["accounting.Accounting_Item_Name"] === 'Exclude';
      const keywordMatch = resp["accounting.keyword-list.match.analysis"] || '';
      const semanticMatch = resp["accounting.semantic_definition.match.analysis"] || '';

      if (resp["accounting.Accounting_Item_Name"] === 'Exclude' && keywordMatch.includes('Completely-match')) {
        return 'style="background:#bfc3c7; color:#2c3e50;"';
      } else if (resp["accounting.Accounting_Item_Name"] !== 'Exclude' && keywordMatch.includes('Completely-match')) {
        return 'style="background:#e6f3ff; font-weight:bold;"';
      } else if (resp["accounting.Accounting_Item_Name"] !== 'Exclude' && !keywordMatch.includes('Completely-match') && semanticMatch.includes('Completely-match')) {
        return 'style="background:#f0f7ff;"';
      }
      
      return 'style="background:#fff4d6;"';
    };

    // 获取V2数据
    const getV2Data = (invoice, user, input, index) => {
      let v2OriginalOcr = '';
      let v2ItemName = '';
      let v2ItemDesc = '';
      
      try {
        if (invoice && invoice.llm_itemlist_accounting_mapping_response_v2) {
          let v2Data = invoice.llm_itemlist_accounting_mapping_response_v2;
          
          if (typeof v2Data === 'string') {
            v2Data = JSON.parse(v2Data);
          }
          
          if (Array.isArray(v2Data)) {
            const invoiceItemIndex = user['InvoiceItemIndex'] || input.InvoiceItemIndex;
            let v2Item = null;
            
            if (invoiceItemIndex) {
              v2Item = v2Data.find(item => item.InvoiceItemIndex === invoiceItemIndex);
            }
            
            if (!v2Item && index < v2Data.length) {
              v2Item = v2Data[index];
            }
            
            if (v2Item) {
              v2OriginalOcr = v2Item['Original OCR text line'] || '';
              v2ItemName = v2Item['InvoiceItemName'] || '';
              v2ItemDesc = v2Item['InvoiceItemDescription'] || '';
            }
          }
        }
      } catch (e) {
        console.warn('[V2数据] 获取v2数据时出错:', e);
      }

      return { v2OriginalOcr, v2ItemName, v2ItemDesc };
    };

    // 生成税行
    const generateTaxRow = () => {
      const taxValue = props.invoiceTotalTaxAmount;
      
      if (taxValue === undefined || taxValue === null || taxValue === '') {
        return null;
      }

      // 判断是否为零税额
      const taxAmount = parseFloat(taxValue);
      const isZeroTax = (taxAmount === 0);
      
      const rowStyle = isZeroTax ? 'background:#e0f7fa; position:relative;' : 'background:#e0f7fa;';
      const rowClass = isZeroTax ? ' class="zero-tax-line"' : '';
      
      // 税行Store Code处理
      const taxStoreCode = getTaxStoreCode(props.invoice, props.mappingArrByUser, props.storeCode);
      
      return {
        isZeroTax,
        rowStyle,
        rowClass,
        cells: [
          escapeHtml(formatPostingDate(props.yearMonth) || ''),
          'INVOICE',
          escapeHtml(props.voucherType || 'Z2'),
          escapeHtml(props.documentNo || ''),
          '', // hidden
          'G/L Account',
          '445660',
          `Invoice ${escapeHtml(props.yearMonth)} TOTAL GST`,
          '',
          escapeHtml(taxValue),
          escapeHtml(props.currencyCode || ''),
          '', // hidden
          '', // hidden
          escapeHtml(taxStoreCode || ''),
          escapeHtml(props.externalDocumentNo || ''),
          '', // v2 fields
          '',
          ''
        ]
      };
    };

    // 生成供应商行
    const generateVendorRow = () => {
      if (!(props.mappingArr.length > 0 && props.sourceNo !== '600000')) {
        return null;
      }

      const vendorStoreCode = getVendorStoreCode(props.invoice, props.storeCode);
      
      return {
        cells: [
          escapeHtml(formatPostingDate(props.yearMonth) || ''),
          'INVOICE',
          escapeHtml(props.voucherType || 'Z2'),
          escapeHtml(props.documentNo || ''),
          '', // hidden
          'Vendor',
          escapeHtml(props.sourceNo || ''),
          `Invoice ${escapeHtml(props.yearMonth)} Landlord Invoice`,
          '',
          escapeHtml(props.invoiceTotalAmount ? Number(props.invoiceTotalAmount) * -1 : ''),
          escapeHtml(props.currencyCode || ''),
          '', // hidden
          '', // hidden
          escapeHtml(vendorStoreCode || ''),
          escapeHtml(props.externalDocumentNo || ''),
          '', // v2 fields
          '',
          ''
        ]
      };
    };

    return {
      generateTableRows,
      generateTaxRow,
      generateVendorRow
    };
  },

  template: `
    <div>
      <!-- 表格内容由父组件通过方法调用生成 -->
    </div>
  `
};