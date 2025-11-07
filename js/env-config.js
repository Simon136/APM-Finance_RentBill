// 环境配置管理
window.ENV_CONFIG = {
  // 环境切换开关：true = 生产环境，false = 测试环境
  IS_PRODUCTION: false, // 修改这里来切换环境
  
  // HK Nginx代理模式开关：true = 使用HK代理，false = 直连AWS
  USE_HK_NGINX_PROXY: false, // 新增：使用HK Nginx代理模式
  
  // 生产环境配置
  // PRODUCTION: {
  //   BASE_URL: 'https://dev-ai-fin-rental.apmgroup.net',
  //   API_BASE_URL: 'https://mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com/dev',
  //   REDIRECT_URIS: {
  //     upload: 'https://dev-ai-fin-rental.apmgroup.net/upload.html',
  //     proofread: 'https://dev-ai-fin-rental.apmgroup.net/proofread.html',
  //     voucher: 'https://dev-ai-fin-rental.apmgroup.net/check.voucher.html',
  //     home: 'https://dev-ai-fin-rental.apmgroup.net/upload.html',
  //     login: 'https://dev-ai-fin-rental.apmgroup.net/Single_Sign-on/sso-login.html'
  //   }
  // },
  PRODUCTION: {
    BASE_URL: 'https://ai-fin-rental.apmgroup.net',
    API_BASE_URL: 'https://mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com/dev',
    REDIRECT_URIS: {
      upload: 'https://ai-fin-rental.apmgroup.net/upload.html',
      proofread: 'https://ai-fin-rental.apmgroup.net/proofread.html',
      voucher: 'https://ai-fin-rental.apmgroup.net/check.voucher.html',
      home: 'https://ai-fin-rental.apmgroup.net/upload.html',
      login: 'https://ai-fin-rental.apmgroup.net/Single_Sign-on/sso-login.html'
    }
  },
  
  // 测试环境配置
  DEVELOPMENT: {
    BASE_URL: 'http://localhost:8000',
    API_BASE_URL: 'https://dis5yt183hakp.cloudfront.net/dev', // API保持一样
    REDIRECT_URIS: {
      upload: 'http://localhost:8000/upload.html',
      proofread: 'http://localhost:8000/proofread.html',
      voucher: 'http://localhost:8000/check.voucher.html',
      home: 'http://localhost:8000/home.html',
      login: 'http://localhost:8000/Single_Sign-on/sso-login.html'
    }
  },
  
  // HK Nginx代理配置（通过HK服务器代理到AWS）
  HK_NGINX_PROXY: {
    BASE_URL: 'https://ai-fin-rental.apmgroup.net',
    API_BASE_URL: 'https://ai-fin-rental.apmgroup.net/aws-api', // 通过HK Nginx代理到AWS
    REDIRECT_URIS: {
      upload: 'https://ai-fin-rental.apmgroup.net/upload.html',
      proofread: 'https://ai-fin-rental.apmgroup.net/proofread.html',
      voucher: 'https://ai-fin-rental.apmgroup.net/check.voucher.html',
      home: 'https://ai-fin-rental.apmgroup.net/upload.html',
      login: 'https://ai-fin-rental.apmgroup.net/Single_Sign-on/sso-login.html'
    }
  },
  
  // 获取当前环境配置的方法
  getCurrentConfig() {
    // 优先使用HK Nginx代理模式
    if (this.USE_HK_NGINX_PROXY) {
      return this.HK_NGINX_PROXY;
    }
    // 否则使用原始环境配置
    return this.IS_PRODUCTION ? this.PRODUCTION : this.DEVELOPMENT;
  },
  
  // 获取当前环境名称
  getEnvironmentName() {
    return this.IS_PRODUCTION ? 'Production' : 'Development';
  },
  
  // 获取重定向URI
  getRedirectUri(page) {
    const config = this.getCurrentConfig();
    return config.REDIRECT_URIS[page] || config.REDIRECT_URIS.login;
  },
  
  // 获取API基础URL
  getApiBaseUrl() {
    return this.getCurrentConfig().API_BASE_URL;
  },
  
  // 获取基础URL
  getBaseUrl() {
    return this.getCurrentConfig().BASE_URL;
  }
};

// 控制台输出当前环境信息
console.log('🌍 Environment Config Loaded:');
console.log(`   Environment: ${window.ENV_CONFIG.getEnvironmentName()}`);
console.log(`   HK Proxy Mode: ${window.ENV_CONFIG.USE_HK_NGINX_PROXY ? 'ON' : 'OFF'}`);
console.log(`   Base URL: ${window.ENV_CONFIG.getBaseUrl()}`);
console.log(`   API URL: ${window.ENV_CONFIG.getApiBaseUrl()}`);
console.log('🔧 To switch environment, modify ENV_CONFIG.IS_PRODUCTION in js/env-config.js');
console.log('🚀 To toggle HK proxy, modify ENV_CONFIG.USE_HK_NGINX_PROXY in js/env-config.js');
