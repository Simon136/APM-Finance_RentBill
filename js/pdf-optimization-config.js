// PDF加载优化配置
const PDF_OPTIMIZATION_CONFIG = {
  // 加载超时设置
  timeouts: {
    base: 15000,        // 基础超时15秒
    perMB: 3000,        // 每MB额外3秒
    maximum: 60000,     // 最大60秒超时
    precheck: 5000      // 预检查超时5秒
  },
  
  // PDF显示优化参数
  displayParams: {
    toolbar: 0,         // 隐藏工具栏
    navpanes: 0,        // 隐藏导航面板
    scrollbar: 1,       // 显示滚动条
    view: 'FitH',       // 适合宽度
    zoom: 100,          // 100%缩放
    pagemode: 'none'    // 无页面模式
  },
  
  // 进度监控设置
  monitoring: {
    progressInterval: 2000,    // 每2秒更新进度
    maxProgressTime: 30000,    // 最多显示30秒进度
    retryAttempts: 2,          // 最多重试2次
    retryDelay: 1000           // 重试延迟1秒
  },
  
  // 缓存设置
  cache: {
    enabled: true,
    maxSize: 10,              // 最多缓存10个PDF
    preloadNext: true,        // 预加载下一个PDF
    preloadDelay: 2000        // 预加载延迟2秒
  },
  
  // 文件大小优化
  sizeOptimization: {
    smallFileThreshold: 2,    // 小文件阈值2MB
    largeFileThreshold: 10,   // 大文件阈值10MB
    compressionHint: true,    // 启用压缩提示
    qualityHint: 'medium'     // 中等质量
  },
  
  // 用户体验设置
  userExperience: {
    showProgress: true,           // 显示加载进度
    showFileSize: true,           // 显示文件大小
    showLoadTime: true,           // 显示加载时间
    animateTransitions: true,     // 动画过渡
    progressiveLoading: true      // 渐进式加载
  },
  
  // 错误处理设置
  errorHandling: {
    showDetailedErrors: true,     // 显示详细错误
    enableAutoRetry: true,        // 启用自动重试
    fallbackToStandard: true,     // 回退到标准加载
    logErrors: true               // 记录错误
  }
};

// PDF URL参数构建器
function buildOptimizedPDFUrl(baseUrl) {
  const params = new URLSearchParams();
  
  Object.entries(PDF_OPTIMIZATION_CONFIG.displayParams).forEach(([key, value]) => {
    params.append(key, value.toString());
  });
  
  return `${baseUrl}#${params.toString()}`;
}

// 动态计算超时时间
function calculateOptimizedTimeout(fileSizeMB) {
  const config = PDF_OPTIMIZATION_CONFIG.timeouts;
  const size = parseFloat(fileSizeMB) || 5; // 默认5MB
  const dynamicTimeout = config.base + (size * config.perMB);
  return Math.min(dynamicTimeout, config.maximum);
}

// 获取加载策略
function getLoadingStrategy(fileSizeMB) {
  const config = PDF_OPTIMIZATION_CONFIG.sizeOptimization;
  const size = parseFloat(fileSizeMB) || 5;
  
  if (size <= config.smallFileThreshold) {
    return 'fast'; // 快速加载小文件
  } else if (size <= config.largeFileThreshold) {
    return 'progressive'; // 渐进式加载中等文件
  } else {
    return 'chunked'; // 分块加载大文件
  }
}

// 导出配置和工具函数
window.PDF_OPTIMIZATION_CONFIG = PDF_OPTIMIZATION_CONFIG;
window.buildOptimizedPDFUrl = buildOptimizedPDFUrl;
window.calculateOptimizedTimeout = calculateOptimizedTimeout;
window.getLoadingStrategy = getLoadingStrategy;

console.log('📊 PDF Optimization Config loaded:', PDF_OPTIMIZATION_CONFIG);
