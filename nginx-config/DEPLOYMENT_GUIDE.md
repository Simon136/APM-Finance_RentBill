# HK Nginx 代理部署说明

## 📋 修改总览

### 1. Nginx配置更新
- **文件**: `nginx-config/ai-finance-updated.conf`
- **新增**: `/aws-api/` 路径代理到AWS API Gateway
- **功能**: CORS处理、JWT透传、基础缓存

### 2. 前端配置更新
- **文件**: `js/env-config.js`
- **新增**: `USE_HK_NGINX_PROXY` 开关和 `HK_NGINX_PROXY` 配置
- **功能**: 一键切换代理模式

## 🚀 部署步骤

### Step 1: 备份现有Nginx配置
```bash
# 备份现有配置
sudo cp /etc/nginx/sites-available/ai-finance.conf /etc/nginx/sites-available/ai-finance.conf.bak

# 添加日志格式配置
sudo cp nginx-config/log-formats.conf /etc/nginx/conf.d/log-formats.conf

# 复制新配置
sudo cp nginx-config/ai-finance-updated.conf /etc/nginx/sites-available/ai-finance.conf
```

### Step 2: 测试Nginx配置
```bash
# 测试配置文件语法
sudo nginx -t

# 如果测试通过，重载配置
sudo systemctl reload nginx
```

### Step 3: 创建日志目录（如果不存在）
```bash
# 确保日志目录存在
sudo mkdir -p /var/log/nginx
sudo touch /var/log/nginx/aws_proxy.log
sudo chown www-data:www-data /var/log/nginx/aws_proxy.log
```

### Step 4: 部署前端代码
```bash
# 复制更新后的前端代码到服务器
sudo cp js/env-config.js /home/project/new_ai_finance/js/env-config.js

# 确保文件权限正确
sudo chown -R www-data:www-data /home/project/new_ai_finance
```

## 🔧 配置说明

### Nginx代理路径映射
```
前端请求: https://ai-fin-rental.apmgroup.net/aws-api/invoices
实际转发: https://mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com/dev/invoices
```

### 环境开关控制
```javascript
// 启用HK代理模式
USE_HK_NGINX_PROXY: true

// 禁用HK代理模式（回退到直连AWS）
USE_HK_NGINX_PROXY: false
```

## 📊 监控和日志

### 查看AWS代理日志
```bash
# 实时查看代理日志
sudo tail -f /var/log/nginx/aws_proxy.log

# 查看错误日志
sudo tail -f /var/log/nginx/new_ai_finance_error.log
```

### 监控关键指标
```bash
# 查看响应时间统计
sudo awk '{print $NF}' /var/log/nginx/aws_proxy.log | grep 'rt=' | sort -n

# 查看状态码分布
sudo awk '{print $9}' /var/log/nginx/aws_proxy.log | sort | uniq -c
```

## 🛡️ 安全注意事项

### 1. JWT Token保护
- Authorization头完整透传给AWS
- 不在日志中记录完整token（已脱敏）

### 2. CORS配置
- 允许来源域名限制在必要范围
- 认证相关头信息正确传递

### 3. 缓存策略
- 只缓存GET请求
- 认证请求不缓存
- 合理的TTL设置

## 🔄 测试验证

### 1. 基础功能测试
```bash
# 测试健康检查
curl https://ai-fin-rental.apmgroup.net/health

# 测试AWS代理（需要有效token）
curl -H "Authorization: Bearer YOUR_TOKEN" \
     https://ai-fin-rental.apmgroup.net/aws-api/invoices
```

### 2. 前端测试步骤
1. 打开浏览器开发者工具
2. 访问 https://ai-fin-rental.apmgroup.net/upload.html
3. 查看控制台输出，确认 "HK Proxy Mode: ON"
4. 测试API调用，查看Network面板确认请求路径

### 3. 性能对比测试
- 记录切换前后的API响应时间
- 对比错误率变化
- 监控服务器资源使用

## ⚠️ 回退方案

如果出现问题，快速回退：

### 方法1: 前端开关回退
```javascript
// 在 js/env-config.js 中修改
USE_HK_NGINX_PROXY: false
```

### 方法2: Nginx配置回退
```bash
# 恢复原配置
sudo cp /etc/nginx/sites-available/ai-finance.conf.bak /etc/nginx/sites-available/ai-finance.conf
sudo systemctl reload nginx
```

## 📈 预期改进效果

| 指标 | 改进前 | 改进后 | 提升幅度 |
|------|-------|--------|----------|
| API响应时间 | 800-1200ms | 300-500ms | 40-60% |
| 首页加载 | 2-3秒 | 1-1.5秒 | 50% |
| 错误率 | 偶发超时 | 显著降低 | - |
| 用户体验 | 一般 | 明显改善 | - |

## 📞 问题排查

### 常见问题
1. **502 Bad Gateway**: 检查AWS API Gateway连通性
2. **CORS错误**: 检查CORS头配置
3. **认证失败**: 检查JWT token传递
4. **响应超时**: 调整proxy_read_timeout

### 排查命令
```bash
# 检查Nginx进程
sudo systemctl status nginx

# 检查端口监听
sudo netstat -tlnp | grep :443

# 检查DNS解析
nslookup mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com
```

---
**部署完成后，请及时反馈测试结果！** 🎉