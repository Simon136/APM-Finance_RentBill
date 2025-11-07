import jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';
import { logger } from '../utils/logger.js';

export class AuthMiddleware {
    constructor() {
        this.jwksClient = jwksClient({
            jwksUri: process.env.AZURE_JWKS_URI,
            cache: true,
            cacheMaxAge: 86400000, // 24小时缓存
            rateLimit: true,
            jwksRequestsPerMinute: 10
        });
        
        this.verifyJWT = this.verifyJWT.bind(this);
    }
    
    /**
     * 获取JWT签名密钥
     */
    async getSigningKey(kid) {
        return new Promise((resolve, reject) => {
            this.jwksClient.getSigningKey(kid, (err, key) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(key.getPublicKey());
                }
            });
        });
    }
    
    /**
     * 验证Azure AD JWT Token
     */
    async verifyJWT(req, res, next) {
        try {
            // 从Authorization头获取token
            const authHeader = req.headers.authorization;
            if (!authHeader || !authHeader.startsWith('Bearer ')) {
                logger.warn('🔐 Missing or invalid Authorization header');
                return res.status(401).json({
                    error: 'Unauthorized',
                    message: 'Missing or invalid Authorization header'
                });
            }
            
            const token = authHeader.substring(7); // 移除 "Bearer " 前缀
            
            // 解码JWT头部以获取kid
            const decoded = jwt.decode(token, { complete: true });
            if (!decoded || !decoded.header || !decoded.header.kid) {
                logger.warn('🔐 Invalid JWT token format');
                return res.status(401).json({
                    error: 'Unauthorized',
                    message: 'Invalid JWT token format'
                });
            }
            
            // 获取公钥并验证token
            const signingKey = await this.getSigningKey(decoded.header.kid);
            
            const verifiedToken = jwt.verify(token, signingKey, {
                audience: process.env.AZURE_CLIENT_ID,
                issuer: `https://login.microsoftonline.com/${process.env.AZURE_TENANT_ID}/v2.0`,
                algorithms: ['RS256']
            });
            
            // 提取用户信息
            req.user = {
                id: verifiedToken.sub || verifiedToken.oid,
                email: verifiedToken.email || verifiedToken.upn || verifiedToken.preferred_username,
                name: verifiedToken.name,
                token: token,
                tokenPayload: verifiedToken
            };
            
            logger.debug(`🔐 JWT verified for user: ${req.user.email}`);
            next();
            
        } catch (error) {
            logger.error('🔐 JWT verification failed:', error.message);
            
            let errorMessage = 'Invalid or expired token';
            let statusCode = 401;
            
            if (error.name === 'TokenExpiredError') {
                errorMessage = 'Token has expired';
            } else if (error.name === 'JsonWebTokenError') {
                errorMessage = 'Invalid token';
            } else if (error.name === 'NotBeforeError') {
                errorMessage = 'Token not active yet';
            }
            
            return res.status(statusCode).json({
                error: 'Unauthorized',
                message: errorMessage,
                details: process.env.NODE_ENV === 'development' ? error.message : undefined
            });
        }
    }
    
    /**
     * 可选的JWT验证中间件（用于不强制要求认证的端点）
     */
    async optionalJWT(req, res, next) {
        try {
            const authHeader = req.headers.authorization;
            if (authHeader && authHeader.startsWith('Bearer ')) {
                // 如果提供了token，尝试验证
                await this.verifyJWT(req, res, next);
            } else {
                // 没有token时继续执行，但不设置user
                req.user = null;
                next();
            }
        } catch (error) {
            // JWT验证失败时继续执行，但不设置user
            req.user = null;
            next();
        }
    }
    
    /**
     * 检查用户权限（示例实现，可根据需要扩展）
     */
    requirePermission(permission) {
        return (req, res, next) => {
            if (!req.user) {
                return res.status(401).json({
                    error: 'Unauthorized',
                    message: 'Authentication required'
                });
            }
            
            // 这里可以添加具体的权限检查逻辑
            // 例如：检查用户角色、权限等
            const userPermissions = req.user.tokenPayload?.roles || [];
            
            if (permission && !userPermissions.includes(permission)) {
                logger.warn(`🔐 Permission denied: ${req.user.email} lacks ${permission}`);
                return res.status(403).json({
                    error: 'Forbidden',
                    message: `Insufficient permissions: ${permission} required`
                });
            }
            
            next();
        };
    }
}