import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { createProxyRouter } from './routes/proxy.js';
import { errorHandler } from './middleware/errorHandler.js';
import { rateLimiter } from './middleware/rateLimiter.js';
import { logger } from './utils/logger.js';
import { CacheManager } from './services/cacheManager.js';

// 加载环境变量
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// 初始化缓存管理器
const cacheManager = new CacheManager();
await cacheManager.initialize();

// 基础中间件
app.use(helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "https:"],
            connectSrc: ["'self'", "https://login.microsoftonline.com", "https://graph.microsoft.com"]
        }
    }
}));

app.use(compression());

app.use(cors({
    origin: process.env.CORS_ORIGIN || 'https://ai-fin-rental.apmgroup.net',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Proxy-Token']
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 请求日志
app.use(morgan('combined', {
    stream: { write: (message) => logger.info(message.trim()) }
}));

// 速率限制
app.use(rateLimiter);

// 健康检查端点
app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: process.env.NODE_ENV,
        cache_status: cacheManager.isReady() ? 'ready' : 'initializing'
    });
});

// API代理路由
app.use('/api', createProxyRouter(cacheManager));

// 根路径重定向
app.get('/', (req, res) => {
    res.json({
        message: 'AI Finance HK Proxy Server',
        version: '1.0.0',
        endpoints: {
            health: '/health',
            api_proxy: '/api/*'
        }
    });
});

// 错误处理中间件
app.use(errorHandler);

// 404处理
app.use('*', (req, res) => {
    res.status(404).json({
        error: 'Not Found',
        message: `Route ${req.originalUrl} not found`,
        timestamp: new Date().toISOString()
    });
});

// 启动服务器
const server = app.listen(PORT, () => {
    logger.info(`🚀 AI Finance HK Proxy Server started on port ${PORT}`);
    logger.info(`📍 Environment: ${process.env.NODE_ENV}`);
    logger.info(`🔗 AWS API Base: ${process.env.AWS_API_BASE_URL}`);
    logger.info(`💾 Cache: ${cacheManager.isReady() ? 'Ready' : 'Initializing'}`);
});

// 优雅关闭
process.on('SIGTERM', () => {
    logger.info('🛑 Received SIGTERM, shutting down gracefully...');
    server.close(() => {
        logger.info('✅ Server closed');
        cacheManager.close();
        process.exit(0);
    });
});

process.on('SIGINT', () => {
    logger.info('🛑 Received SIGINT, shutting down gracefully...');
    server.close(() => {
        logger.info('✅ Server closed');
        cacheManager.close();
        process.exit(0);
    });
});

export default app;