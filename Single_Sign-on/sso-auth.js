// Azure AD Single Sign-On Authentication Module
// 集中管理所有页面的 SSO 认证逻辑

class SSOAuthManager {
  constructor(options = {}) {
    console.log('🔐 Initializing SSOAuthManager with options:', options);
    
    // 检查环境配置是否已加载
    if (!window.ENV_CONFIG) {
      console.error('❌ ENV_CONFIG not loaded! Make sure env-config.js is included before sso-auth.js');
      throw new Error('Environment configuration not loaded');
    }
    
    console.log('🌍 Using environment:', window.ENV_CONFIG.getEnvironmentName());
    
    // 完全禁用缓存清除，因为它导致登录状态丢失
    // if (options.clearCache === true) {
    //   console.log('🔐 Force clearing cache on initialization...');
    //   this.clearAuthCacheImmediate();
    // }
    
    console.log('🔐 Cache clearing disabled to preserve login state');
    
    // 动态确定redirectUri - 使用环境配置
    const currentPath = window.location.pathname;
    let redirectUri;
    
    if (currentPath.includes('upload.html')) {
      redirectUri = window.ENV_CONFIG.getRedirectUri('upload');
    } else if (currentPath.includes('proofread.html')) {
      redirectUri = window.ENV_CONFIG.getRedirectUri('proofread');
    } else if (currentPath.includes('check.voucher.html')) {
      redirectUri = window.ENV_CONFIG.getRedirectUri('voucher');
    } else if (currentPath.includes('sso-login.html')) {
      // 如果当前在登录页面，检查是否有重定向目标页面
      const targetPage = localStorage.getItem('sso_redirect_after_login');
      if (targetPage) {
        // 从目标页面URL中提取页面名称并设置对应的redirectUri
        if (targetPage.includes('upload.html')) {
          redirectUri = window.ENV_CONFIG.getRedirectUri('upload');
        } else if (targetPage.includes('proofread.html')) {
          redirectUri = window.ENV_CONFIG.getRedirectUri('proofread');
        } else if (targetPage.includes('check.voucher.html')) {
          redirectUri = window.ENV_CONFIG.getRedirectUri('voucher');
        } else {
          // 默认返回upload页面，而不是sso-login页面
          redirectUri = window.ENV_CONFIG.getRedirectUri('upload');
        }
      } else {
        // 没有保存的目标页面时，默认返回upload页面
        redirectUri = window.ENV_CONFIG.getRedirectUri('upload');
      }
    } else {
      // 从其他页面访问时，默认返回upload页面
      redirectUri = window.ENV_CONFIG.getRedirectUri('upload');
    }
    
    console.log('🔐 Using redirectUri:', redirectUri);
    
    this.msalConfig = {
      auth: {
        clientId: '8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff',
        authority: 'https://login.microsoftonline.com/003eb209-7464-4ea7-a971-ae1d22b94ab4',
        redirectUri: redirectUri
      },
      cache: {
        cacheLocation: 'localStorage',
        storeAuthStateInCookie: false
      }
    };

    // 分离不同资源的scopes - 避免AADSTS28000错误
    this.loginRequest = {
      scopes: [
        'openid',
        'profile',
        'https://graph.microsoft.com/User.Read'  // 只包含Microsoft Graph资源
      ],
      prompt: 'select_account'
    };

    // 专门用于API调用的请求配置
    this.apiRequest = {
      scopes: [
        'api://8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff/access_as_user'
      ]
    };

    this.msalInstance = null;
    this.currentUser = null;
    this.accessToken = null;
    this.apiAccessToken = null; // 专门用于API调用的token
    // 新增：用户Profile与显示名缓存
    this.userProfile = null; // { displayName, mail, userPrincipalName }
    try {
      this.lastDisplayName = localStorage.getItem('sso_last_display_name') || null;
    } catch(_) { this.lastDisplayName = null; }
  }

  // 立即清除缓存的方法（用于构造函数）
  clearAuthCacheImmediate() {
    if (typeof Storage !== "undefined") {
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (
          key.includes('msal') || 
          key.includes('token') ||
          key.includes('account') ||
          key.includes('credential') ||
          key.includes('cache') ||
          key.startsWith('msal.') ||
          key.startsWith('Account') ||
          key.startsWith('AccessToken') ||
          key.startsWith('RefreshToken') ||
          key.startsWith('IdToken')
        ) && !key.includes('sso_redirect_after_login') && !key.includes('last_redirect_time')) {
          // 排除重定向相关的项目，避免影响登录流程
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(key => {
        localStorage.removeItem(key);
      });
    }
  }

  // 添加手动清除缓存的方法
  clearAuthCache() {
    console.log('🔐 Clearing all authentication caches...');
    
    if (typeof Storage !== "undefined") {
      // 清除所有MSAL相关的localStorage项
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (
          key.includes('msal') || 
          key.includes('login') || 
          key.includes('token') ||
          key.includes('account') ||
          key.includes('credential') ||
          key.includes('cache') ||
          key.startsWith('msal.') ||
          key.startsWith('Account') ||
          key.startsWith('AccessToken') ||
          key.startsWith('RefreshToken') ||
          key.startsWith('IdToken')
        )) {
          keysToRemove.push(key);
        }
      }
      
      console.log('🔐 Removing cache keys:', keysToRemove);
      keysToRemove.forEach(key => {
        localStorage.removeItem(key);
      });
      
      // 清除sessionStorage中的MSAL数据
      if (typeof sessionStorage !== "undefined") {
        const sessionKeysToRemove = [];
        for (let i = 0; i < sessionStorage.length; i++) {
          const key = sessionStorage.key(i);
          if (key && (key.includes('msal') || key.includes('login') || key.includes('token'))) {
            sessionKeysToRemove.push(key);
          }
        }
        sessionKeysToRemove.forEach(key => {
          sessionStorage.removeItem(key);
        });
      }
    }
    
    console.log('🔐 Authentication cache cleared');
  }

  async initialize() {
    try {
      console.log('🔐 Initializing MSAL with clean configuration...');
      
      // 确保 MSAL 库已加载
      if (typeof msal === 'undefined') {
        throw new Error('MSAL library not loaded');
      }

      // 创建MSAL实例（不包含任何scopes）
      this.msalInstance = new msal.PublicClientApplication(this.msalConfig);
      console.log('🔐 MSAL instance created successfully');
      
      // 仅在非登录页面处理重定向回调
      if (!window.location.pathname.includes('sso-login.html')) {
        console.log('🔐 Handling redirect promise...');
        const response = await this.msalInstance.handleRedirectPromise();
        if (response) {
          this.currentUser = response.account;
          console.log('🔐 Login redirect handled:', this.currentUser.name || this.currentUser.username);
          // 立即尝试加载用户 profile（异步，不影响流程）
          this.loadUserProfile && this.loadUserProfile().catch(()=>{});
        }
      } else {
        console.log('🔐 Skipping redirect handling on login page');
      }

      console.log('🔐 MSAL initialization completed successfully');
      if (this.currentUser && !this.userProfile) {
        this.loadUserProfile && this.loadUserProfile().catch(()=>{});
      }
      return true;
    } catch (error) {
      console.error('🔐 MSAL initialization failed:', error);
      this.showError('认证系统初始化失败: ' + error.message);
      return false;
    }
  }

  async checkAuthStatus() {
    console.log('🔐 Starting checkAuthStatus...');
    
    if (!this.msalInstance) {
      console.log('🔐 MSAL instance not initialized');
      return false;
    }

    // 如果已经有当前用户（比如刚刚通过重定向回调设置的），直接返回true
    if (this.currentUser) {
      console.log('🔐 Current user already set:', this.currentUser.name || this.currentUser.username);
      
      // 尝试获取token以确认用户状态仍然有效
      try {
        const silentRequest = {
          scopes: this.loginRequest.scopes,
          account: this.currentUser
        };
        
        console.log('🔐 Attempting silent token acquisition for existing user...');
        const response = await this.msalInstance.acquireTokenSilent(silentRequest);
        this.accessToken = response.accessToken;
        console.log('🔐 Token acquired for existing user - authentication confirmed');
        return true;
      } catch (error) {
        console.log('🔐 Token acquisition failed for existing user:', error.message);
        console.log('🔐 Will check all accounts as fallback...');
        // 如果token获取失败，继续检查accounts
      }
    }

    const accounts = this.msalInstance.getAllAccounts();
    console.log('🔐 Available accounts:', accounts.length);
    
    if (accounts.length === 0) {
      console.log('🔐 No accounts found - user needs to login');
      this.currentUser = null;
      return false;
    }

    this.currentUser = accounts[0];
    console.log('🔐 Current user set from accounts:', this.currentUser.name || this.currentUser.username);
    
    // 尝试静默获取 token (只使用Microsoft Graph scopes)
    try {
      const silentRequest = {
        scopes: this.loginRequest.scopes,
        account: this.currentUser
      };
      
      console.log('🔐 Attempting silent token acquisition for Graph scopes...');
      const response = await this.msalInstance.acquireTokenSilent(silentRequest);
  this.accessToken = response.accessToken;
  console.log('🔐 Graph Token acquired successfully - authentication confirmed');
  this.loadUserProfile().catch(()=>{}); // 异步加载profile
  return true;
    } catch (error) {
      console.log('🔐 Silent token acquisition failed:', error.message);
      console.log('🔐 Error name:', error.name);
      console.log('🔐 Error code:', error.errorCode);
      
      // 如果是交互式错误，不要返回false，而是尝试交互式获取
      if (error.name === 'InteractionRequiredAuthError') {
        console.log('🔐 Interaction required, but user is logged in - considering as authenticated');
        this.loadUserProfile().catch(()=>{});
        return true; // 用户已登录，只是需要交互式获取token
      }
      
      console.log('🔐 Authentication check failed - user needs to re-login');
      this.currentUser = null;
      return false;
    }
  }

  async login() {
    try {
      if (!this.msalInstance) {
        throw new Error('MSAL not initialized');
      }

      console.log('🔐 Starting login with Microsoft Graph scopes only...');
      
      // 确保只使用Microsoft Graph scopes，避免混合资源
      const cleanLoginRequest = {
        scopes: [
          'openid',
          'profile', 
          'https://graph.microsoft.com/User.Read'
        ],
        prompt: 'select_account'
      };
      
      console.log('🔐 Login scopes:', cleanLoginRequest.scopes);
      this.showLoading('Redirecting to login page...');
      
      // 使用重定向登录
      await this.msalInstance.loginRedirect(cleanLoginRequest);
    } catch (error) {
      console.error('🔐 Login failed:', error);
      this.showError('登录失败: ' + error.message);
    }
  }

  async logout() {
    try {
      if (!this.msalInstance) {
        return;
      }

      const logoutRequest = {
        account: this.currentUser,
        postLogoutRedirectUri: window.location.origin + '/Single_Sign-on/sso-login.html'
      };

      await this.msalInstance.logoutRedirect(logoutRequest);
    } catch (error) {
      console.error('Logout failed:', error);
    }
  }

  // 强制使用v2.0端点重新认证（清除缓存的v1.0 token）
  async forceV2Login() {
    try {
      console.log('🔄 Forcing v2.0 authentication with clean scopes...');
      
      // 1. 清除所有缓存
      this.clearAuthCache();
      
      // 2. 清除MSAL缓存
      if (this.msalInstance) {
        const accounts = this.msalInstance.getAllAccounts();
        for (const account of accounts) {
          this.msalInstance.getTokenCache().removeAccount(account);
        }
      }
      
      // 3. 重置当前用户状态
      this.currentUser = null;
      this.accessToken = null;
      this.apiAccessToken = null; // 也清除API token
      
      // 4. 使用强制提示重新登录，只用Microsoft Graph scopes
      const forceLoginRequest = {
        scopes: [
          'openid',
          'profile', 
          'https://graph.microsoft.com/User.Read'
        ],
        prompt: 'login', // 强制重新输入凭据
        forceRefresh: true,
        extraQueryParameters: {
          'domain_hint': 'organizations'
        }
      };
      
      console.log('🔄 Force login scopes:', forceLoginRequest.scopes);
      this.showLoading('Forcing v2.0 re-authentication...');
      await this.msalInstance.loginRedirect(forceLoginRequest);
      
    } catch (error) {
      console.error('🔄 Force v2.0 login failed:', error);
      this.showError('强制v2.0认证失败: ' + error.message);
    }
  }

  async getAccessToken() {
    if (!this.currentUser) {
      return null;
    }

    try {
      const silentRequest = {
        scopes: ['https://graph.microsoft.com/User.Read'],
        account: this.currentUser
      };
      
      const response = await this.msalInstance.acquireTokenSilent(silentRequest);
      this.accessToken = response.accessToken;
      return this.accessToken;
    } catch (error) {
      console.error('Token acquisition failed:', error);
      return null;
    }
  }

  // 专门为API调用获取token的方法
  async getApiAccessToken() {
    if (!this.currentUser) {
      console.error('🔐 No current user available for API token acquisition');
      return null;
    }

    try {
      // 使用专门的API请求配置
      const apiRequest = {
        ...this.apiRequest,
        account: this.currentUser
      };
      
      console.log('🔐 Attempting API token acquisition...', apiRequest);
      const response = await this.msalInstance.acquireTokenSilent(apiRequest);
      
      this.apiAccessToken = response.accessToken;
      console.log('🔐 API Token acquired successfully');
      console.log('🔐 Token audience should be:', '8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff');
      if (!this.userProfile) {
        this.loadUserProfile().catch(()=>{});
      }
      
      // 验证token内容
      try {
        const tokenPayload = JSON.parse(atob(response.accessToken.split('.')[1]));
        console.log('🔐 API Token payload:', {
          aud: tokenPayload.aud,
          iss: tokenPayload.iss,
          scp: tokenPayload.scp,
          exp: new Date(tokenPayload.exp * 1000)
        });
        
        // 验证audience是否正确
        if (tokenPayload.aud !== '8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff') {
          console.warn('🔐 Warning: Token audience mismatch!', 'Expected:', '8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff', 'Got:', tokenPayload.aud);
        }
      } catch (e) {
        console.log('🔐 Could not decode API token payload');
      }
      
      return this.apiAccessToken;
    } catch (error) {
      console.error('🔐 API token acquisition failed:', error);
      
      // 如果需要交互，尝试popup
      if (error.name === 'InteractionRequiredAuthError') {
        try {
          console.log('🔐 Attempting popup API token acquisition...');
          const response = await this.msalInstance.acquireTokenPopup({
            ...this.apiRequest,
            account: this.currentUser
          });
          console.log('🔐 API Token acquired via popup');
          this.apiAccessToken = response.accessToken;
          return this.apiAccessToken;
        } catch (popupError) {
          console.error('🔐 Popup API token acquisition also failed:', popupError);
        }
      }
      
      return null;
    }
  }

  getCurrentUser() {
    return this.currentUser;
  }

  getUserDisplayName() {
    // 1. 已加载的 profile 显示名
    if (this.userProfile && this.userProfile.displayName) return this.userProfile.displayName;
    // 2. 懒加载账户
    if (!this.currentUser && this.msalInstance) {
      try {
        const accts = this.msalInstance.getAllAccounts();
        if (accts && accts.length) this.currentUser = accts[0];
      } catch(_) {}
    }
    // 3. 从 currentUser / claims 拿
    if (this.currentUser) {
      const claims = this.currentUser.idTokenClaims || {};
      const claimName = claims.name || claims.preferred_username || '';
      const base = this.currentUser.name || claimName || this.currentUser.username || '';
      if (base) return base;
    }
    // 4. 使用缓存
    if (this.lastDisplayName) return this.lastDisplayName;
    // 5. 兜底
    return 'User';
  }

  getUserEmail() {
    if (!this.currentUser) {
      return '';
    }
    return this.currentUser.username || this.currentUser.homeAccountId || '';
  }

  // 新增：确保用户同意API权限
  async ensureApiPermissions() {
    try {
      console.log('🔐 Checking API permissions...');
      
      // 尝试获取API token，这会触发同意流程（如果需要的话）
      const apiToken = await this.getApiAccessToken();
      
      if (apiToken) {
        console.log('🔐 API permissions confirmed');
        return true;
      } else {
        console.log('🔐 API permissions not available, requesting consent...');
        
        // 使用popup请求API权限
        try {
          const response = await this.msalInstance.acquireTokenPopup({
            ...this.apiRequest,
            account: this.currentUser
          });
          
          this.apiAccessToken = response.accessToken;
          console.log('🔐 API permissions granted via popup');
          return true;
        } catch (popupError) {
          console.error('🔐 Failed to get API permissions:', popupError);
          return false;
        }
      }
    } catch (error) {
      console.error('🔐 Error checking API permissions:', error);
      return false;
    }
  }

  // API 调用助手 - 自动添加认证头，使用专门的API token
  async apiCall(url, options = {}) {
    const token = await this.getApiAccessToken();  // 使用API专用token
    if (!token) {
      throw new Error('No API access token available - authentication required');
    }

    console.log('🔐 Making API call with API token to:', url);
    console.log('🔐 Token preview:', token.substring(0, 50) + '...');

    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers || {})
    };

    const requestOptions = {
      ...options,
      headers
    };

    try {
      const response = await fetch(url, requestOptions);
      
      if (!response.ok) {
        console.error('🔐 API call failed:', {
          status: response.status,
          statusText: response.statusText,
          url: url
        });
        
        // 获取响应体以了解更多错误信息
        try {
          const errorText = await response.text();
          console.error('🔐 Error response body:', errorText);
        } catch (e) {
          console.error('🔐 Could not read error response');
        }
        
        if (response.status === 401) {
          console.log('🔐 401 error - attempting token refresh...');
          
          // 清除当前API token
          this.apiAccessToken = null;
          
          // 尝试强制获取新token
          const newToken = await this.forceApiTokenRefresh();
          if (newToken) {
            console.log('🔐 API Token refreshed, retrying API call...');
            const retryHeaders = {
              ...headers,
              'Authorization': `Bearer ${newToken}`
            };
            return fetch(url, { ...requestOptions, headers: retryHeaders });
          } else {
            console.error('🔐 API Token refresh failed');
            throw new Error('API authentication failed - please login again');
          }
        }
        
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      console.log('🔐 API call successful');
      return response;
    } catch (error) {
      console.error('🔐 API call error:', error);
      throw error;
    }
  }

  // 新增：强制刷新API token的方法
  async forceApiTokenRefresh() {
    if (!this.currentUser) {
      return null;
    }

    try {
      // 使用popup强制获取新的API token
      const response = await this.msalInstance.acquireTokenPopup({
        ...this.apiRequest,
        account: this.currentUser,
        forceRefresh: true
      });
      
      this.apiAccessToken = response.accessToken;
      console.log('🔐 API Token force refreshed successfully');
      return this.apiAccessToken;
    } catch (error) {
      console.error('🔐 Force API token refresh failed:', error);
      return null;
    }
  }

  showLoading(message) {
    const loadingDiv = document.getElementById('sso-loading');
    if (loadingDiv) {
      loadingDiv.innerHTML = `
        <div style="text-align: center; padding: 20px;">
          <div style="margin-bottom: 10px;">🔄</div>
          <div>${message}</div>
        </div>
      `;
      loadingDiv.style.display = 'block';
    }
  }

  showError(message) {
    const errorDiv = document.getElementById('sso-error');
    if (errorDiv) {
      errorDiv.innerHTML = `
        <div style="background: #fee; border: 1px solid #fcc; color: #c00; padding: 15px; border-radius: 5px; margin: 10px 0;">
          <strong>错误:</strong> ${message}
        </div>
      `;
      errorDiv.style.display = 'block';
    }
    console.error('SSO Error:', message);
  }

  hideLoading() {
    const loadingDiv = document.getElementById('sso-loading');
    if (loadingDiv) {
      loadingDiv.style.display = 'none';
    }
  }

  hideError() {
    const errorDiv = document.getElementById('sso-error');
    if (errorDiv) {
      errorDiv.style.display = 'none';
    }
  }

  // 新增：加载 Microsoft Graph 用户 profile（含 displayName），并派发事件
  async loadUserProfile(force = false) {
    try {
      if (!this.currentUser) return null;
      if (this.userProfile && !force) return this.userProfile;
      const token = await this.getAccessToken();
      if (!token) { console.log('👤 No Graph token, skip loadUserProfile'); return null; }
      const resp = await fetch('https://graph.microsoft.com/v1.0/me', { headers: { Authorization: 'Bearer ' + token }});
      if (!resp.ok) { console.warn('👤 /me failed', resp.status); return null; }
      const data = await resp.json();
      const displayName = data.displayName || [data.givenName, data.surname].filter(Boolean).join(' ') || data.mail || data.userPrincipalName || this.getUserDisplayName();
      this.userProfile = { displayName, mail: data.mail || '', userPrincipalName: data.userPrincipalName || '' };
      if (displayName) {
        this.lastDisplayName = displayName;
        try { localStorage.setItem('sso_last_display_name', displayName); } catch(_){}
      }
      try { window.dispatchEvent(new CustomEvent('user-profile-updated', { detail: { displayName } })); } catch(_){}
      return this.userProfile;
    } catch (e) {
      console.warn('👤 loadUserProfile error', e);
      return null;
    }
  }
}

// 全局 SSO 实例 - 临时禁用强制清除缓存以调试登录后退出问题
window.ssoAuth = new SSOAuthManager({ clearCache: false });

// 页面保护函数 - 在需要认证的页面调用
async function requireAuthentication(redirectToPageAfterLogin) {
  // 如果当前就在登录页面，不要重复检查
  if (window.location.pathname.includes('sso-login.html')) {
    return true;
  }

  console.log('🔐 Checking authentication status...');
  
  const initialized = await window.ssoAuth.initialize();
  if (!initialized) {
    console.log('🔐 MSAL initialization failed');
    return false;
  }

  // 处理可能的Azure AD重定向回调（如果当前页面是redirectUri）
  try {
    const response = await window.ssoAuth.msalInstance.handleRedirectPromise();
    if (response) {
      console.log('🔐 Login redirect handled in requireAuthentication:', response.account);
    }
  } catch (error) {
    console.error('🔐 Error handling redirect promise:', error);
  }

  const isAuthenticated = await window.ssoAuth.checkAuthStatus();
  console.log('🔐 Authentication status:', isAuthenticated);
  
  if (!isAuthenticated) {
    console.log('🔐 User not authenticated, redirecting to login...');
    // 保存当前页面用于登录后重定向
    if (redirectToPageAfterLogin) {
      localStorage.setItem('sso_redirect_after_login', redirectToPageAfterLogin);
    } else {
      // 保存当前完整URL
      localStorage.setItem('sso_redirect_after_login', window.location.href);
    }
    
    // 重定向到登录页面（使用环境配置的URL）
    window.location.href = window.ENV_CONFIG.getRedirectUri('login');
    return false;
  }

  console.log('🔐 User authenticated successfully');
  
  // 确保用户有API权限（用于需要调用后端API的页面）
  if (window.location.pathname.includes('proofread.html') || 
      window.location.pathname.includes('upload.html') ||
      window.location.pathname.includes('check.voucher.html') ||
      window.location.pathname.includes('home.html')) {
    console.log('🔐 Ensuring API permissions for page requiring backend calls...');
    const hasApiPermissions = await window.ssoAuth.ensureApiPermissions();
    if (!hasApiPermissions) {
      console.warn('🔐 API permissions not available, but continuing...');
    }
  }
  
  return true;
}

// 页面初始化完成后的回调
function onAuthenticationReady(callback) {
  if (typeof callback === 'function') {
    callback(window.ssoAuth.getCurrentUser());
  }
}
