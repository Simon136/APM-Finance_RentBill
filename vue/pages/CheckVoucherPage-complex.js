/**
 * Check Voucher 主页面组件
 */
import { useVoucherData } from '../composables/useVoucherData.js';
import { 
  escapeHtml, 
  getVoucherType, 
  getDocumentNoWithPriority, 
  extractInvoiceField,
  extractInvoiceFieldWithFallback 
} from '../utils/voucher-utils.js';
import { generateVoucherTablePreview } from '../utils/voucher-preview.js';

export default {
  name: 'CheckVoucherPage',

  setup() {
    // Vue API 从全局对象获取
    const { ref, onMounted } = Vue;
    
    const { 
      loading, 
      error, 
      invoices, 
      status, 
      hasData, 
      loadInvoices 
    } = useVoucherData();



    // 初始化页面
    onMounted(async () => {
      // 获取URL参数
      const params = new URLSearchParams(window.location.search);
      const region_country = params.get('region_country');
      const year_month = params.get('year_month');

      await loadInvoices(region_country, year_month);
      
      // 监听地区年月变化事件
      window.addEventListener('region-year-changed', async (event) => {
        console.log('[CheckVoucherPage] 地区年月变化:', event.detail);
        const { region, yearMonth } = event.detail;
        await loadInvoices(region, yearMonth);
      });
    });

    /**
     * 生成单个发票HTML (完整表格渲染)
     */
    const generateInvoiceHTML = (inv) => {
      try {
        console.log('[CheckVoucherPage] 开始渲染发票:', inv.voucher_filename);
        
        // 获取凭证类型
        const voucherType = getVoucherType(inv);
        console.log('[CheckVoucherPage] 凭证类型:', voucherType);
        
        // 检查是否有自定义数据
        let hasCustomData = false;
        try {
          if (inv.llm_customtext_by_user) {
            const customObj = typeof inv.llm_customtext_by_user === 'string' 
              ? JSON.parse(inv.llm_customtext_by_user) 
              : inv.llm_customtext_by_user;
            hasCustomData = customObj && Array.isArray(customObj.content) && customObj.content.length > 0;
          }
        } catch (e) {
          console.warn('[CheckVoucherPage] 解析自定义数据失败:', e);
        }

        // 使用完整的表格渲染逻辑
        const tableHtml = generateVoucherTablePreview(inv, voucherType);
        
        return `
          <div class="invoice-block">
            ${tableHtml}
          </div>
        `;
      } catch (error) {
        console.error('[CheckVoucherPage] 渲染发票失败:', error, inv);
        const filename = escapeHtml(inv.voucher_filename || 'No filename');
        return `
          <div class="invoice-block">
            <div class="error">
              <strong>发票渲染失败:</strong> ${filename}<br>
              <small>错误: ${escapeHtml(error.message)}</small>
            </div>
          </div>
        `;
      }
    };

    return {
      loading,
      error,
      invoices,
      status,
      hasData,
      generateInvoiceHTML
    };
  },

  template: `
    <div>
      <div v-if="error" class="error">
        加载数据失败: {{ error }}
      </div>
      
      <div v-else-if="loading" class="loading">
        {{ status }}
      </div>
      
      <div v-else-if="!hasData">
        <div>No invoices found.</div>
      </div>
      
      <div v-else>
        <!-- 发票列表 -->
        <div v-html="invoices.map(generateInvoiceHTML).join('')"></div>
      </div>
    </div>
  `
};