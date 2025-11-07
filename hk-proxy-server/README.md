# AI Finance HK Proxy Server

这是AI Finance系统的HK代理服务器，用于将前端请求代理到AWS API Gateway，提供更快的响应速度和更好的用户体验。

## 🏗️ 架构说明

```
浏览器 (H5应用)
    ↓ HTTPS
HK Linux服务器 (Nginx + Node.js代理)
    ↓ 优化网络连接
AWS API Gateway (新加坡)
    ↓
AWS Lambda函数
```

## 📋 功能特性

- **API代理**: 将前端API请求代理到AWS API Gateway
- **Azure AD认证**: 完整的JWT Token验证
- **多级缓存**: Memory + Redis双重缓存机制
- **请求合并**: 相同请求自动合并，避免重复调用
- **速率限制**: 防止API滥用
- **错误处理**: 完善的错误处理和重试机制
- **日志记录**: 详细的请求日志和错误追踪
- **健康检查**: 服务状态监控

## 🚀 快速部署

### 1. 上传文件到服务器
```bash
# 将整个 hk-proxy-server 文件夹上传到 HK Linux 服务器
scp -r ./hk-proxy-server root@your-server:/tmp/
```

### 2. 运行部署脚本
```bash
# 登录到服务器
ssh root@your-server

# 进入项目目录
cd /tmp/hk-proxy-server

# 给脚本执行权限
chmod +x deploy.sh

# 运行部署脚本
./deploy.sh
```

### 3. 验证部署
```bash
# 检查服务状态
sudo -u nodejs pm2 status

# 查看日志
sudo -u nodejs pm2 logs ai-finance-proxy

# 健康检查
curl https://ai-fin-rental.apmgroup.net/health
```

## 📁 项目结构

```
hk-proxy-server/
├── server.js                 # 主服务文件
├── package.json              # 依赖配置
├── .env                      # 环境变量
├── ecosystem.config.js       # PM2配置
├── nginx.conf               # Nginx配置
├── deploy.sh                # 部署脚本
├── routes/
│   └── proxy.js             # API路由配置
├── services/
│   ├── awsApiProxy.js       # AWS API代理服务
│   └── cacheManager.js      # 缓存管理服务
├── middleware/
│   ├── authMiddleware.js    # JWT认证中间件
│   ├── rateLimiter.js       # 速率限制中间件
│   └── errorHandler.js      # 错误处理中间件
└── utils/
    ├── logger.js            # 日志工具
    └── requestBatcher.js    # 请求合并工具
```

## 🔧 配置说明

### 环境变量 (.env)
```bash
# 服务器配置
PORT=3000
NODE_ENV=production

# AWS配置
AWS_API_BASE_URL=https://mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com/dev

# Azure AD配置
AZURE_TENANT_ID=003eb209-7464-4ea7-a971-ae1d22b94ab4
AZURE_CLIENT_ID=8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff

# 缓存配置
REDIS_HOST=localhost
REDIS_PORT=6379

# 性能配置
RATE_LIMIT_MAX_REQUESTS=100
CONNECTION_POOL_SIZE=50
```

### Nginx配置要点
- 静态文件直接服务
- API请求代理到Node.js服务 (端口3000)
- 启用HTTP/2和Gzip压缩
- CORS头部处理
- 健康检查端点

## 🎯 API端点

### 代理端点
- `GET /api/invoices` - 发票列表
- `GET /api/invoices/:id` - 发票详情
- `PATCH /api/invoices/:id` - 更新发票
- `GET /api/s3/upload-url` - S3上传URL
- `GET /api/s3/download-url` - S3下载URL

### 系统端点
- `GET /health` - 健康检查
- `GET /` - 服务信息

## 💾 缓存策略

### 三级缓存架构
1. **Memory Cache**: 最快访问，容量小，TTL短
2. **Redis Cache**: 快速访问，容量中等，TTL中等
3. **Persistent Cache**: 静态数据，TTL长

### 缓存配置
```javascript
// 发票列表: 5分钟
// 发票详情: 10分钟
// 用户信息: 1小时
// 模板数据: 24小时
```

## 🔒 安全特性

- **JWT验证**: 完整的Azure AD Token验证
- **速率限制**: 防止API滥用
- **CORS保护**: 跨域请求控制
- **SSL终止**: HTTPS加密传输
- **请求头过滤**: 安全头部处理

## 📊 监控和日志

### PM2监控
```bash
# 查看实时监控
sudo -u nodejs pm2 monit

# 查看详细状态
sudo -u nodejs pm2 show ai-finance-proxy

# 重载服务
sudo -u nodejs pm2 reload ai-finance-proxy
```

### 日志文件
- 应用日志: `/var/log/ai-finance-proxy/`
- PM2日志: `~nodejs/logs/`
- Nginx日志: `/var/log/nginx/new_ai_finance_*.log`

## 🚨 故障排除

### 常见问题

1. **服务启动失败**
   ```bash
   sudo -u nodejs pm2 logs ai-finance-proxy
   ```

2. **Redis连接失败**
   ```bash
   redis-cli ping
   systemctl status redis-server
   ```

3. **JWT验证失败**
   - 检查Azure AD配置
   - 验证Token有效性
   - 查看认证日志

4. **AWS API连接超时**
   - 检查网络连接
   - 验证API Gateway状态
   - 调整超时配置

### 性能优化

1. **增加Redis内存**
   ```bash
   # 编辑 /etc/redis/redis.conf
   maxmemory 256mb
   maxmemory-policy allkeys-lru
   ```

2. **调整PM2实例数**
   ```bash
   # 编辑 ecosystem.config.js
   instances: 4  # 根据CPU核心数调整
   ```

3. **优化Nginx缓冲**
   ```nginx
   proxy_buffer_size 8k;
   proxy_buffers 16 8k;
   ```

## 📞 技术支持

如有问题，请查看：
1. PM2日志: `sudo -u nodejs pm2 logs`
2. 应用日志: `tail -f /var/log/ai-finance-proxy/*.log`
3. Nginx日志: `tail -f /var/log/nginx/new_ai_finance_error.log`