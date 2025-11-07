/**
 * Voucher数据管理组合函数
 */
import { checkVoucherService } from '../services/check-voucher-service.js';

const { ref, reactive, computed } = Vue;

export function useVoucherData() {
  // 响应式状态
  const loading = ref(false);
  const error = ref(null);
  const invoices = ref([]);
  const status = ref('');

  // 统计信息
  const stats = reactive({
    totalCount: 0,
    displayedCount: 0,
    deletedCount: 0,
    hasMore: false
  });

  /**
   * 加载发票数据
   */
  const loadInvoices = async (region_country, year_month) => {
    loading.value = true;
    error.value = null;
    status.value = 'Loading first batch...';
    
    try {
      const result = await checkVoucherService.initializeData(
        region_country, 
        year_month,
        onDataProgress
      );

      // 更新状态
      invoices.value = result.filteredData;
      stats.totalCount = result.totalCount;
      stats.displayedCount = result.displayedCount;
      stats.deletedCount = result.deletedCount;
      stats.hasMore = result.hasMore;

      // 更新状态文本
      updateStatusText();

    } catch (err) {
      console.error('🔄 [CHECK-VOUCHER] Error:', err);
      error.value = err.message;
      
      // 如果是认证错误，提供更友好的错误信息
      if (err.message === 'No access token available') {
        error.value = '认证失败，请重新登录';
        // 重定向到登录页面
        setTimeout(() => {
          window.location.href = 'Single_Sign-on/sso-login.html';
        }, 2000);
      }
      
      invoices.value = [];
    } finally {
      loading.value = false;
    }
  };

  /**
   * 数据加载进度回调
   */
  const onDataProgress = (progressData) => {
    invoices.value = progressData.filteredData;
    stats.totalCount = progressData.totalCount;
    stats.displayedCount = progressData.displayedCount;
    stats.deletedCount = progressData.deletedCount;
    
    updateStatusText(progressData.allDataLoaded);
  };

  /**
   * 更新状态文本
   */
  const updateStatusText = (allDataLoaded = stats.hasMore === false) => {
    const { totalCount, displayedCount, deletedCount } = stats;
    
    if (totalCount === 0) {
      status.value = '';
      return;
    }

    if (allDataLoaded) {
      status.value = `Loaded ${totalCount} invoices, showing ${displayedCount} (${deletedCount} deleted and purged excluded)`;
    } else {
      status.value = `Loaded ${totalCount} invoices, showing ${displayedCount} (${deletedCount} deleted and purged excluded, loading more in background...)`;
    }
  };

  /**
   * 重新加载数据
   */
  const reloadData = () => {
    const params = new URLSearchParams(window.location.search);
    const region_country = params.get('region_country');
    const year_month = params.get('year_month');
    return loadInvoices(region_country, year_month);
  };

  // 计算属性
  const hasData = computed(() => invoices.value.length > 0);
  const isLoadingMore = computed(() => checkVoucherService.pageState.isLoadingMore);

  return {
    // 状态
    loading,
    error,
    invoices,
    status,
    stats,
    
    // 计算属性
    hasData,
    isLoadingMore,
    
    // 方法
    loadInvoices,
    reloadData
  };
}