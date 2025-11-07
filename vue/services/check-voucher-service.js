/**
 * Check Voucher Service - API调用和数据处理服务
 */

const API_URL = "https://mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com/dev/invoices";

export class CheckVoucherService {
  constructor() {
    // 分页状态管理
    this.pageState = {
      currentLastKey: null,
      isLoadingMore: false,
      allDataLoaded: false,
      currentData: [],
      filteredCount: 0
    };
  }

  /**
   * 分页查询发票数据
   */
  async fetchInvoicesPaginated(region_country, year_month, pageSize = 10, lastKey = null) {
    console.log('🔄 [CHECK-VOUCHER] Starting paginated fetch:', {
      region_country, year_month, pageSize, hasLastKey: !!lastKey
    });

    let url = API_URL;
    let queryArr = [];
    if (region_country) queryArr.push(`region_country=${encodeURIComponent(region_country)}`);
    if (year_month) queryArr.push(`year_month=${encodeURIComponent(year_month)}`);
    queryArr.push(`pageSize=${pageSize}`);
    if (lastKey) queryArr.push(`lastKey=${encodeURIComponent(lastKey)}`);
    
    if (queryArr.length > 0) {
      url += '?' + queryArr.join('&');
    }

    const response = await window.ssoAuth.apiCall(url, {
      method: "GET",
      mode: "cors"
    });

    if (!response.ok) {
      throw new Error(`HTTP error ${response.status}`);
    }

    const data = await response.json();

    return {
      items: data.items || [],
      lastKey: data.lastKey,
      hasMore: !!data.lastKey
    };
  }

  /**
   * 后台加载剩余数据
   */
  async loadRemainingData(region_country, year_month, onProgress) {
    if (this.pageState.isLoadingMore || this.pageState.allDataLoaded) {
      return;
    }

    this.pageState.isLoadingMore = true;
    let batchCount = 0;

    try {
      while (this.pageState.currentLastKey && !this.pageState.allDataLoaded) {
        batchCount++;
        
        const nextPage = await this.fetchInvoicesPaginated(region_country, year_month, 20, this.pageState.currentLastKey);
        
        this.pageState.currentLastKey = nextPage.lastKey;
        this.pageState.allDataLoaded = !nextPage.hasMore;

        if (nextPage.items.length > 0) {
          // 追加数据
          this.pageState.currentData = this.pageState.currentData.concat(nextPage.items);
          
          // 通知进度更新
          if (onProgress) {
            const filteredData = this.filterDeletedInvoices(this.pageState.currentData);
            this.pageState.filteredCount = filteredData.length;
            
            onProgress({
              totalCount: this.pageState.currentData.length,
              displayedCount: this.pageState.filteredCount,
              deletedCount: this.pageState.currentData.length - this.pageState.filteredCount,
              allDataLoaded: this.pageState.allDataLoaded,
              filteredData: filteredData
            });
          }
        }

        // 防止无限循环
        if (batchCount >= 50) {
          break;
        }

        // 短暂延迟避免过于频繁的请求
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    } catch (error) {
      console.error('🔄 [CHECK-VOUCHER] Background loading error:', error);
      throw error;
    } finally {
      this.pageState.isLoadingMore = false;
    }
  }

  /**
   * 过滤掉已删除和已清除的发票
   */
  filterDeletedInvoices(invoices) {
    return invoices.filter(inv => inv.status !== 'Deleted' && inv.status !== 'Purged');
  }

  /**
   * 重置分页状态
   */
  resetPageState() {
    this.pageState = {
      currentLastKey: null,
      isLoadingMore: false,
      allDataLoaded: false,
      currentData: [],
      filteredCount: 0
    };
  }

  /**
   * 初始化数据加载
   */
  async initializeData(region_country, year_month, onProgress) {
    this.resetPageState();

    // 首次加载5条数据
    const firstPage = await this.fetchInvoicesPaginated(region_country, year_month, 5);
    
    this.pageState.currentLastKey = firstPage.lastKey;
    this.pageState.allDataLoaded = !firstPage.hasMore;
    
    if (!firstPage.items || firstPage.items.length === 0) {
      return {
        totalCount: 0,
        displayedCount: 0,
        deletedCount: 0,
        filteredData: []
      };
    }
    
    // 初始化数据
    this.pageState.currentData = [...firstPage.items];
    const filteredData = this.filterDeletedInvoices(this.pageState.currentData);
    this.pageState.filteredCount = filteredData.length;
    
    const result = {
      totalCount: this.pageState.currentData.length,
      displayedCount: this.pageState.filteredCount,
      deletedCount: this.pageState.currentData.length - this.pageState.filteredCount,
      filteredData: filteredData,
      hasMore: firstPage.hasMore
    };
    
    // 启动后台加载
    if (firstPage.hasMore && onProgress) {
      this.loadRemainingData(region_country, year_month, onProgress);
    }
    
    return result;
  }
}

export const checkVoucherService = new CheckVoucherService();