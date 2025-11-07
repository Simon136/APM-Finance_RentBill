#!/bin/bash

# AI Finance HK Proxy Server 部署脚本
# 用于在 HK Linux 服务器上部署代理服务

set -e

echo "🚀 开始部署 AI Finance HK Proxy Server..."

# 配置变量
PROJECT_DIR="/home/project/ai-finance-proxy"
SERVICE_USER="nodejs"
NGINX_SITES_DIR="/etc/nginx/sites-available"
NGINX_ENABLED_DIR="/etc/nginx/sites-enabled"
LOG_DIR="/var/log/ai-finance-proxy"

# 颜色输出函数
print_status() {
    echo -e "\033[32m[INFO]\033[0m $1"
}

print_error() {
    echo -e "\033[31m[ERROR]\033[0m $1"
}

print_warning() {
    echo -e "\033[33m[WARNING]\033[0m $1"
}

# 检查是否以root权限运行
check_root() {
    if [[ $EUID -ne 0 ]]; then
        print_error "此脚本需要root权限运行"
        print_status "请使用: sudo $0"
        exit 1
    fi
}

# 安装必要的系统依赖
install_dependencies() {
    print_status "安装系统依赖..."
    
    # 更新包管理器
    apt update
    
    # 安装Node.js 18.x
    if ! command -v node &> /dev/null; then
        print_status "安装 Node.js..."
        curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
        apt-get install -y nodejs
    else
        print_status "Node.js 已安装: $(node --version)"
    fi
    
    # 安装Redis
    if ! command -v redis-server &> /dev/null; then
        print_status "安装 Redis..."
        apt-get install -y redis-server
        systemctl enable redis-server
        systemctl start redis-server
    else
        print_status "Redis 已安装"
    fi
    
    # 安装PM2
    if ! command -v pm2 &> /dev/null; then
        print_status "安装 PM2..."
        npm install -g pm2
    else
        print_status "PM2 已安装: $(pm2 --version)"
    fi
    
    # 安装其他必要工具
    apt-get install -y curl wget unzip git
}

# 创建服务用户
create_service_user() {
    if ! id "$SERVICE_USER" &>/dev/null; then
        print_status "创建服务用户: $SERVICE_USER"
        useradd -r -s /bin/false -d /home/$SERVICE_USER $SERVICE_USER
        mkdir -p /home/$SERVICE_USER
        chown $SERVICE_USER:$SERVICE_USER /home/$SERVICE_USER
    else
        print_status "服务用户已存在: $SERVICE_USER"
    fi
}

# 创建项目目录和日志目录
setup_directories() {
    print_status "设置项目目录..."
    
    # 创建项目目录
    mkdir -p $PROJECT_DIR
    chown $SERVICE_USER:$SERVICE_USER $PROJECT_DIR
    
    # 创建日志目录
    mkdir -p $LOG_DIR
    chown $SERVICE_USER:$SERVICE_USER $LOG_DIR
    
    # 创建配置目录
    mkdir -p $PROJECT_DIR/logs
    chown $SERVICE_USER:$SERVICE_USER $PROJECT_DIR/logs
}

# 复制项目文件
deploy_application() {
    print_status "部署应用文件..."
    
    # 假设当前目录包含所有项目文件
    cp -r ./* $PROJECT_DIR/
    
    # 设置文件权限
    chown -R $SERVICE_USER:$SERVICE_USER $PROJECT_DIR
    chmod +x $PROJECT_DIR/*.sh
    
    # 安装Node.js依赖
    print_status "安装Node.js依赖..."
    cd $PROJECT_DIR
    sudo -u $SERVICE_USER npm install --production
}

# 配置环境变量
setup_environment() {
    print_status "配置环境变量..."
    
    # 创建生产环境配置
    cat > $PROJECT_DIR/.env.production << EOF
# 生产环境配置
PORT=3000
NODE_ENV=production

# AWS API Gateway 配置
AWS_API_BASE_URL=https://mbglzwfkw5.execute-api.ap-southeast-1.amazonaws.com/dev
AWS_API_TIMEOUT=60000

# Azure AD JWT 验证配置
AZURE_TENANT_ID=003eb209-7464-4ea7-a971-ae1d22b94ab4
AZURE_CLIENT_ID=8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff
AZURE_JWKS_URI=https://login.microsoftonline.com/003eb209-7464-4ea7-a971-ae1d22b94ab4/discovery/v2.0/keys

# Redis 缓存配置
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_DB=0
REDIS_PASSWORD=

# 缓存TTL配置（秒）
CACHE_TTL_INVOICE_LIST=300
CACHE_TTL_INVOICE_DETAIL=600
CACHE_TTL_USER_PROFILE=3600
CACHE_TTL_API_RESPONSE=300

# 日志配置
LOG_LEVEL=info
LOG_DIR=$LOG_DIR

# 安全配置
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=100
CORS_ORIGIN=https://ai-fin-rental.apmgroup.net

# 性能配置
REQUEST_BATCH_TIMEOUT=50
CONNECTION_POOL_SIZE=50
CONNECTION_TIMEOUT=60000
EOF
    
    chown $SERVICE_USER:$SERVICE_USER $PROJECT_DIR/.env.production
    chmod 600 $PROJECT_DIR/.env.production
}

# 配置Nginx
setup_nginx() {
    print_status "配置Nginx..."
    
    # 备份现有配置
    if [ -f "$NGINX_SITES_DIR/ai-fin-rental.apmgroup.net" ]; then
        cp "$NGINX_SITES_DIR/ai-fin-rental.apmgroup.net" "$NGINX_SITES_DIR/ai-fin-rental.apmgroup.net.backup.$(date +%Y%m%d_%H%M%S)"
    fi
    
    # 复制新配置
    cp $PROJECT_DIR/nginx.conf $NGINX_SITES_DIR/ai-fin-rental.apmgroup.net
    
    # 启用站点
    if [ ! -L "$NGINX_ENABLED_DIR/ai-fin-rental.apmgroup.net" ]; then
        ln -s $NGINX_SITES_DIR/ai-fin-rental.apmgroup.net $NGINX_ENABLED_DIR/ai-fin-rental.apmgroup.net
    fi
    
    # 测试Nginx配置
    if nginx -t; then
        print_status "Nginx配置测试通过"
        systemctl reload nginx
    else
        print_error "Nginx配置测试失败"
        exit 1
    fi
}

# 启动服务
start_services() {
    print_status "启动服务..."
    
    cd $PROJECT_DIR
    
    # 停止现有服务（如果存在）
    sudo -u $SERVICE_USER pm2 delete ai-finance-proxy 2>/dev/null || true
    
    # 使用生产环境配置启动服务
    sudo -u $SERVICE_USER cp .env.production .env
    sudo -u $SERVICE_USER pm2 start ecosystem.config.js --env production
    
    # 保存PM2配置
    sudo -u $SERVICE_USER pm2 save
    
    # 设置PM2开机启动
    pm2 startup systemd -u $SERVICE_USER --hp /home/$SERVICE_USER
}

# 验证部署
verify_deployment() {
    print_status "验证部署..."
    
    sleep 5
    
    # 检查PM2状态
    if sudo -u $SERVICE_USER pm2 list | grep -q "ai-finance-proxy"; then
        print_status "✅ PM2服务运行正常"
    else
        print_error "❌ PM2服务启动失败"
        exit 1
    fi
    
    # 检查健康端点
    if curl -s http://localhost:3000/health | grep -q "ok"; then
        print_status "✅ 健康检查通过"
    else
        print_warning "⚠️  健康检查失败，请检查服务状态"
    fi
    
    # 检查Redis连接
    if redis-cli ping | grep -q "PONG"; then
        print_status "✅ Redis连接正常"
    else
        print_warning "⚠️  Redis连接失败"
    fi
}

# 显示部署信息
show_deployment_info() {
    print_status "🎉 部署完成！"
    echo ""
    echo "📋 部署信息:"
    echo "  - 项目目录: $PROJECT_DIR"
    echo "  - 日志目录: $LOG_DIR"
    echo "  - 服务用户: $SERVICE_USER"
    echo "  - 运行端口: 3000"
    echo ""
    echo "🔧 常用命令:"
    echo "  - 查看服务状态: sudo -u $SERVICE_USER pm2 status"
    echo "  - 查看日志: sudo -u $SERVICE_USER pm2 logs ai-finance-proxy"
    echo "  - 重启服务: sudo -u $SERVICE_USER pm2 restart ai-finance-proxy"
    echo "  - 停止服务: sudo -u $SERVICE_USER pm2 stop ai-finance-proxy"
    echo ""
    echo "🌐 访问地址:"
    echo "  - 健康检查: https://ai-fin-rental.apmgroup.net/health"
    echo "  - API代理: https://ai-fin-rental.apmgroup.net/api/"
    echo ""
}

# 主函数
main() {
    check_root
    install_dependencies
    create_service_user
    setup_directories
    deploy_application
    setup_environment
    setup_nginx
    start_services
    verify_deployment
    show_deployment_info
}

# 执行部署
main "$@"