import rateLimit from 'express-rate-limit';
import { logger } from '../utils/logger.js';

// 基础速率限制配置
export const rateLimiter = rateLimit({
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000, // 1分钟窗口
    max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,     // 每个IP每分钟最多100个请求
    message: {
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please try again later.',
        retryAfter: '60 seconds'
    },
    standardHeaders: true, // 返回rate limit信息在 `RateLimit-*` 头部
    legacyHeaders: false,  // 禁用 `X-RateLimit-*` 头部
    handler: (req, res) => {
        logger.warn(`🚦 Rate limit exceeded for IP: ${req.ip}`);
        res.status(429).json({
            error: 'Too Many Requests',
            message: 'Rate limit exceeded. Please try again later.',
            retryAfter: Math.round(req.rateLimit.resetTime / 1000)
        });
    },
    // 根据用户身份区分限制
    keyGenerator: (req) => {
        // 如果用户已认证，使用用户ID；否则使用IP
        return req.user?.id || req.ip;
    },
    // 跳过某些请求
    skip: (req) => {
        // 跳过健康检查端点
        return req.path === '/health';
    }
});

// API专用的更严格限制
export const apiRateLimiter = rateLimit({
    windowMs: 60000, // 1分钟窗口
    max: 60,         // 每分钟最多60个API请求
    message: {
        error: 'API Rate Limit Exceeded',
        message: 'Too many API requests. Please slow down.',
        retryAfter: '60 seconds'
    },
    keyGenerator: (req) => {
        return req.user?.id || req.ip;
    },
    handler: (req, res) => {
        logger.warn(`🚦 API rate limit exceeded for user: ${req.user?.email || req.ip}`);
        res.status(429).json({
            error: 'API Rate Limit Exceeded',
            message: 'Too many API requests. Please slow down.',
            retryAfter: Math.round(req.rateLimit.resetTime / 1000)
        });
    }
});

// 上传专用限制（更严格）
export const uploadRateLimiter = rateLimit({
    windowMs: 300000, // 5分钟窗口
    max: 10,          // 每5分钟最多10个上传请求
    message: {
        error: 'Upload Rate Limit Exceeded',
        message: 'Too many upload requests. Please wait before uploading again.',
        retryAfter: '300 seconds'
    },
    keyGenerator: (req) => {
        return req.user?.id || req.ip;
    },
    handler: (req, res) => {
        logger.warn(`🚦 Upload rate limit exceeded for user: ${req.user?.email || req.ip}`);
        res.status(429).json({
            error: 'Upload Rate Limit Exceeded',
            message: 'Too many upload requests. Please wait before uploading again.',
            retryAfter: Math.round(req.rateLimit.resetTime / 1000)
        });
    }
});