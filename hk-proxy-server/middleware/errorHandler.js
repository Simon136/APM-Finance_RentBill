import { logger } from '../utils/logger.js';

export function errorHandler(err, req, res, next) {
    // 记录错误
    logger.error(`❌ Error in ${req.method} ${req.path}:`, {
        error: err.message,
        stack: err.stack,
        user: req.user?.email || 'anonymous',
        ip: req.ip,
        userAgent: req.get('User-Agent')
    });
    
    // 默认错误响应
    let status = 500;
    let message = 'Internal Server Error';
    let details = null;
    
    // 处理不同类型的错误
    if (err.status) {
        status = err.status;
        message = err.message;
        details = err.data;
    } else if (err.name === 'ValidationError') {
        status = 400;
        message = 'Validation Error';
        details = err.details;
    } else if (err.name === 'UnauthorizedError') {
        status = 401;
        message = 'Unauthorized';
    } else if (err.code === 'ECONNREFUSED') {
        status = 503;
        message = 'Service Unavailable - AWS API Gateway connection failed';
    } else if (err.code === 'ETIMEDOUT' || err.code === 'ENOTFOUND') {
        status = 504;
        message = 'Gateway Timeout - AWS API Gateway timeout';
    }
    
    // 构建错误响应
    const errorResponse = {
        error: getErrorName(status),
        message: message,
        timestamp: new Date().toISOString(),
        path: req.path,
        method: req.method
    };
    
    // 在开发环境中添加更多调试信息
    if (process.env.NODE_ENV === 'development') {
        errorResponse.details = details || err.message;
        errorResponse.stack = err.stack;
    } else if (details) {
        errorResponse.details = details;
    }
    
    // 发送错误响应
    res.status(status).json(errorResponse);
}

function getErrorName(status) {
    const statusNames = {
        400: 'Bad Request',
        401: 'Unauthorized',
        403: 'Forbidden',
        404: 'Not Found',
        405: 'Method Not Allowed',
        409: 'Conflict',
        422: 'Unprocessable Entity',
        429: 'Too Many Requests',
        500: 'Internal Server Error',
        502: 'Bad Gateway',
        503: 'Service Unavailable',
        504: 'Gateway Timeout'
    };
    
    return statusNames[status] || 'Unknown Error';
}