// API配置统一管理
const API_CONFIG = {
  // 获取API Gateway基础URL（使用环境配置）
  get BASE_URL() {
    if (window.ENV_CONFIG) {
      return window.ENV_CONFIG.getApiBaseUrl();
    }
    // 如果环境配置未加载，使用默认的生产环境URL
    console.warn('⚠️  ENV_CONFIG not available, using default production API URL');
    return "https://mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com/dev";
  },
  
  // 具体端点
  ENDPOINTS: {
    // 发票相关
    INVOICES: "/invoices",
    INVOICE_BY_ID: "/invoices/{id}",
    
    // S3相关
    S3_UPLOAD_URL: "/s3/upload-url", 
    S3_DOWNLOAD_URL: "/s3/download-url",
    
    // PDF相关
    PDF_URL: "/pdf-url/{proxy+}",
    
    // 模板相关
    INVOICE_TEMPLATES: "/invoice-templates/{region}/{template-type}"
  },
  
  // 获取完整URL的辅助函数
  getUrl: function(endpoint, params = {}) {
    let url = this.BASE_URL + endpoint;
    
    // 替换URL中的参数占位符
    Object.keys(params).forEach(key => {
      url = url.replace(`{${key}}`, encodeURIComponent(params[key]));
    });
    
    return url;
  },
  
  // 发起认证API调用的辅助函数
  apiCall: async function(endpoint, options = {}, params = {}) {
    const url = this.getUrl(endpoint, params);
    
    // 确保使用SSO认证
    if (window.ssoAuth && window.ssoAuth.apiCall) {
      return await window.ssoAuth.apiCall(url, options);
    } else {
      throw new Error('SSO认证未初始化');
    }
  }
};

// 导出配置
window.API_CONFIG = API_CONFIG;
