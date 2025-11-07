import redis from 'redis';
import NodeCache from 'node-cache';
import { logger } from '../utils/logger.js';

export class CacheManager {
    constructor() {
        this.memoryCache = null;
        this.redisClient = null;
        this.isRedisReady = false;
        this.isMemoryCacheReady = false;
    }
    
    async initialize() {
        try {
            // 初始化内存缓存
            this.memoryCache = new NodeCache({
                stdTTL: 600,        // 默认10分钟
                checkperiod: 120,   // 每2分钟检查过期
                useClones: false,   // 性能优化
                maxKeys: 1000       // 最大缓存数量
            });
            
            this.isMemoryCacheReady = true;
            logger.info('💾 Memory cache initialized');
            
            // 初始化Redis缓存
            await this.initializeRedis();
            
        } catch (error) {
            logger.error('💾 Cache initialization failed:', error.message);
            // 即使Redis失败，内存缓存仍可用
        }
    }
    
    async initializeRedis() {
        try {
            const redisConfig = {
                host: process.env.REDIS_HOST || 'localhost',
                port: parseInt(process.env.REDIS_PORT) || 6379,
                db: parseInt(process.env.REDIS_DB) || 0
            };
            
            if (process.env.REDIS_PASSWORD) {
                redisConfig.password = process.env.REDIS_PASSWORD;
            }
            
            this.redisClient = redis.createClient(redisConfig);
            
            this.redisClient.on('connect', () => {
                logger.info('💾 Redis connecting...');
            });
            
            this.redisClient.on('ready', () => {
                this.isRedisReady = true;
                logger.info('💾 Redis cache ready');
            });
            
            this.redisClient.on('error', (error) => {
                this.isRedisReady = false;
                logger.error('💾 Redis error:', error.message);
            });
            
            this.redisClient.on('end', () => {
                this.isRedisReady = false;
                logger.warn('💾 Redis connection ended');
            });
            
            await this.redisClient.connect();
            
        } catch (error) {
            logger.error('💾 Redis initialization failed:', error.message);
            this.isRedisReady = false;
        }
    }
    
    /**
     * 检查缓存是否就绪
     */
    isReady() {
        return this.isMemoryCacheReady;
    }
    
    /**
     * 获取缓存数据
     * 优先级: Memory Cache -> Redis -> null
     */
    async get(key) {
        try {
            // 先尝试内存缓存
            if (this.isMemoryCacheReady) {
                const memoryResult = this.memoryCache.get(key);
                if (memoryResult !== undefined) {
                    logger.debug(`💾 Memory cache hit: ${key}`);
                    return memoryResult;
                }
            }
            
            // 再尝试Redis缓存
            if (this.isRedisReady && this.redisClient) {
                const redisResult = await this.redisClient.get(key);
                if (redisResult) {
                    const parsed = JSON.parse(redisResult);
                    
                    // 将Redis结果同步到内存缓存
                    if (this.isMemoryCacheReady) {
                        this.memoryCache.set(key, parsed, 300); // 5分钟内存缓存
                    }
                    
                    logger.debug(`💾 Redis cache hit: ${key}`);
                    return parsed;
                }
            }
            
            return null;
        } catch (error) {
            logger.error(`💾 Cache get error for key ${key}:`, error.message);
            return null;
        }
    }
    
    /**
     * 设置缓存数据
     * 同时写入Memory Cache和Redis
     */
    async set(key, value, ttl = null) {
        try {
            const defaultTTL = ttl || parseInt(process.env.CACHE_TTL_API_RESPONSE) || 300;
            
            // 写入内存缓存
            if (this.isMemoryCacheReady) {
                this.memoryCache.set(key, value, Math.min(defaultTTL, 600)); // 内存缓存最长10分钟
            }
            
            // 写入Redis缓存
            if (this.isRedisReady && this.redisClient) {
                await this.redisClient.setEx(key, defaultTTL, JSON.stringify(value));
            }
            
            logger.debug(`💾 Cache set: ${key} (TTL: ${defaultTTL}s)`);
            return true;
        } catch (error) {
            logger.error(`💾 Cache set error for key ${key}:`, error.message);
            return false;
        }
    }
    
    /**
     * 删除缓存数据
     */
    async delete(key) {
        try {
            // 从内存缓存删除
            if (this.isMemoryCacheReady) {
                this.memoryCache.del(key);
            }
            
            // 从Redis缓存删除
            if (this.isRedisReady && this.redisClient) {
                await this.redisClient.del(key);
            }
            
            logger.debug(`💾 Cache deleted: ${key}`);
            return true;
        } catch (error) {
            logger.error(`💾 Cache delete error for key ${key}:`, error.message);
            return false;
        }
    }
    
    /**
     * 根据模式删除缓存（支持通配符）
     */
    async invalidatePattern(pattern) {
        try {
            let deletedCount = 0;
            
            // 清除内存缓存中匹配的键
            if (this.isMemoryCacheReady) {
                const keys = this.memoryCache.keys();
                const regex = new RegExp(pattern.replace(/\*/g, '.*'));
                
                for (const key of keys) {
                    if (regex.test(key)) {
                        this.memoryCache.del(key);
                        deletedCount++;
                    }
                }
            }
            
            // 清除Redis缓存中匹配的键
            if (this.isRedisReady && this.redisClient) {
                const keys = await this.redisClient.keys(pattern);
                if (keys.length > 0) {
                    await this.redisClient.del(keys);
                    deletedCount += keys.length;
                }
            }
            
            logger.debug(`💾 Cache pattern invalidated: ${pattern} (${deletedCount} keys deleted)`);
            return deletedCount;
        } catch (error) {
            logger.error(`💾 Cache invalidate pattern error for ${pattern}:`, error.message);
            return 0;
        }
    }
    
    /**
     * 清除所有缓存
     */
    async flush() {
        try {
            // 清除内存缓存
            if (this.isMemoryCacheReady) {
                this.memoryCache.flushAll();
            }
            
            // 清除Redis缓存
            if (this.isRedisReady && this.redisClient) {
                await this.redisClient.flushDb();
            }
            
            logger.info('💾 All cache flushed');
            return true;
        } catch (error) {
            logger.error('💾 Cache flush error:', error.message);
            return false;
        }
    }
    
    /**
     * 获取缓存统计信息
     */
    getStats() {
        const stats = {
            memory: {},
            redis: { connected: this.isRedisReady }
        };
        
        if (this.isMemoryCacheReady) {
            stats.memory = this.memoryCache.getStats();
        }
        
        return stats;
    }
    
    /**
     * 关闭缓存连接
     */
    async close() {
        try {
            if (this.redisClient) {
                await this.redisClient.quit();
                logger.info('💾 Redis connection closed');
            }
            
            if (this.memoryCache) {
                this.memoryCache.flushAll();
                this.memoryCache = null;
                logger.info('💾 Memory cache cleared');
            }
        } catch (error) {
            logger.error('💾 Cache close error:', error.message);
        }
    }
}