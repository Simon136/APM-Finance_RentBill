import axios from 'axios';
import https from 'https';
import { logger } from '../utils/logger.js';

export class AwsApiProxy {
    constructor(cacheManager) {
        this.cacheManager = cacheManager;
        this.baseURL = process.env.AWS_API_BASE_URL;
        this.timeout = parseInt(process.env.AWS_API_TIMEOUT) || 60000;
        
        // 配置HTTP Agent用于连接池优化
        this.httpsAgent = new https.Agent({
            keepAlive: true,
            keepAliveMsecs: 30000,
            maxSockets: parseInt(process.env.CONNECTION_POOL_SIZE) || 50,
            maxFreeSockets: 10,
            timeout: this.timeout,
            freeSocketTimeout: 15000
        });
        
        // 创建axios实例
        this.axiosInstance = axios.create({
            baseURL: this.baseURL,
            timeout: this.timeout,
            httpsAgent: this.httpsAgent,
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': 'AI-Finance-HK-Proxy/1.0'
            }
        });
        
        // 请求拦截器
        this.axiosInstance.interceptors.request.use(
            (config) => {
                logger.debug(`📡 AWS API Request: ${config.method?.toUpperCase()} ${config.url}`);
                return config;
            },
            (error) => {
                logger.error('📡 AWS API Request Error:', error.message);
                return Promise.reject(error);
            }
        );
        
        // 响应拦截器
        this.axiosInstance.interceptors.response.use(
            (response) => {
                logger.debug(`📡 AWS API Response: ${response.status} ${response.config.url}`);
                return response;
            },
            (error) => {
                logger.error(`📡 AWS API Response Error: ${error.response?.status} ${error.config?.url}`, error.message);
                return Promise.reject(this.handleApiError(error));
            }
        );
    }
    
    /**
     * 处理API错误
     */
    handleApiError(error) {
        if (error.response) {
            // HTTP响应错误
            return {
                status: error.response.status,
                message: error.response.data?.message || error.message,
                data: error.response.data
            };
        } else if (error.request) {
            // 网络错误
            return {
                status: 503,
                message: 'AWS API Gateway connection failed',
                data: null
            };
        } else {
            // 其他错误
            return {
                status: 500,
                message: error.message,
                data: null
            };
        }
    }
    
    /**
     * 构建认证头
     */
    buildAuthHeaders(user) {
        return {
            'Authorization': `Bearer ${user.token}`,
            'X-User-ID': user.id || '',
            'X-User-Email': user.email || ''
        };
    }
    
    /**
     * 获取发票列表
     */
    async getInvoices(params, user) {
        const cacheKey = `invoices:${JSON.stringify(params)}`;
        
        // 尝试从缓存获取
        let result = await this.cacheManager.get(cacheKey);
        if (result) {
            logger.debug(`💾 Cache hit: ${cacheKey}`);
            return result;
        }
        
        try {
            const response = await this.axiosInstance.get('/invoices', {
                params,
                headers: this.buildAuthHeaders(user)
            });
            
            result = response.data;
            
            // 缓存结果
            await this.cacheManager.set(
                cacheKey, 
                result, 
                parseInt(process.env.CACHE_TTL_INVOICE_LIST) || 300
            );
            
            return result;
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
    
    /**
     * 获取单个发票详情
     */
    async getInvoiceById(invoiceId, user) {
        const cacheKey = `invoice:${invoiceId}`;
        
        // 尝试从缓存获取
        let result = await this.cacheManager.get(cacheKey);
        if (result) {
            logger.debug(`💾 Cache hit: ${cacheKey}`);
            return result;
        }
        
        try {
            const response = await this.axiosInstance.get(`/invoices/${encodeURIComponent(invoiceId)}`, {
                headers: this.buildAuthHeaders(user)
            });
            
            result = response.data;
            
            // 缓存结果
            await this.cacheManager.set(
                cacheKey, 
                result, 
                parseInt(process.env.CACHE_TTL_INVOICE_DETAIL) || 600
            );
            
            return result;
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
    
    /**
     * 更新发票信息
     */
    async updateInvoice(invoiceId, payload, user) {
        try {
            const response = await this.axiosInstance.patch(
                `/invoices/${encodeURIComponent(invoiceId)}`, 
                payload,
                {
                    headers: this.buildAuthHeaders(user)
                }
            );
            
            return response.data;
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
    
    /**
     * 获取S3上传URL
     */
    async getS3UploadUrl(params, user) {
        try {
            const response = await this.axiosInstance.get('/s3/upload-url', {
                params,
                headers: this.buildAuthHeaders(user)
            });
            
            return response.data;
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
    
    /**
     * 获取S3下载URL
     */
    async getS3DownloadUrl(params, user) {
        const cacheKey = `s3-download:${params.key}`;
        
        // S3 URL可以短时间缓存
        let result = await this.cacheManager.get(cacheKey);
        if (result) {
            return result;
        }
        
        try {
            const response = await this.axiosInstance.get('/s3/download-url', {
                params,
                headers: this.buildAuthHeaders(user)
            });
            
            result = response.data;
            
            // 缓存5分钟
            await this.cacheManager.set(cacheKey, result, 300);
            
            return result;
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
    
    /**
     * 获取PDF URL
     */
    async getPdfUrl(proxyPath, user) {
        try {
            const response = await this.axiosInstance.get(`/pdf-url/${proxyPath}`, {
                headers: this.buildAuthHeaders(user)
            });
            
            return response.data;
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
    
    /**
     * 获取发票模板
     */
    async getInvoiceTemplate(region, templateType, user) {
        try {
            const response = await this.axiosInstance.get(
                `/invoice-templates/${region}/${templateType}`,
                {
                    headers: this.buildAuthHeaders(user)
                }
            );
            
            return response.data;
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
    
    /**
     * 通用代理请求
     */
    async proxyRequest(requestConfig, user) {
        try {
            const { method, path, query, body, headers } = requestConfig;
            
            const response = await this.axiosInstance.request({
                method: method.toLowerCase(),
                url: path,
                params: query,
                data: body,
                headers: {
                    ...this.buildAuthHeaders(user),
                    // 过滤掉一些不需要的头部
                    ...Object.fromEntries(
                        Object.entries(headers || {}).filter(([key]) => 
                            !['host', 'connection', 'content-length'].includes(key.toLowerCase())
                        )
                    )
                }
            });
            
            return {
                status: response.status,
                data: response.data,
                headers: response.headers
            };
        } catch (error) {
            throw this.handleApiError(error);
        }
    }
}