import express from 'express';
import { AwsApiProxy } from '../services/awsApiProxy.js';
import { AuthMiddleware } from '../middleware/authMiddleware.js';
import { RequestBatcher } from '../utils/requestBatcher.js';
import { logger } from '../utils/logger.js';

export function createProxyRouter(cacheManager) {
    const router = express.Router();
    const awsProxy = new AwsApiProxy(cacheManager);
    const authMiddleware = new AuthMiddleware();
    const requestBatcher = new RequestBatcher();

    // JWT认证中间件（验证Azure AD Token）
    router.use(authMiddleware.verifyJWT);

    // 发票相关API代理
    
    // GET /api/invoices - 获取发票列表（支持分页和缓存）
    router.get('/invoices', async (req, res, next) => {
        try {
            const { region_country, year_month, pageSize, lastKey } = req.query;
            
            // 构建缓存键
            const cacheKey = `invoices:${region_country || 'all'}:${year_month || 'all'}:${pageSize || 5}:${lastKey || 'first'}`;
            
            // 请求合并处理
            const result = await requestBatcher.batchRequest(cacheKey, async () => {
                return await awsProxy.getInvoices({
                    region_country,
                    year_month,
                    pageSize: parseInt(pageSize) || 5,
                    lastKey
                }, req.user);
            });
            
            res.json(result);
            logger.info(`📋 Invoices fetched: ${result.items?.length || 0} items`);
        } catch (error) {
            next(error);
        }
    });

    // GET /api/invoices/:id - 获取单个发票详情
    router.get('/invoices/:id', async (req, res, next) => {
        try {
            const invoiceId = req.params.id;
            const cacheKey = `invoice:${invoiceId}`;
            
            const result = await requestBatcher.batchRequest(cacheKey, async () => {
                return await awsProxy.getInvoiceById(invoiceId, req.user);
            });
            
            res.json(result);
            logger.info(`📄 Invoice detail fetched: ${invoiceId}`);
        } catch (error) {
            next(error);
        }
    });

    // PATCH /api/invoices/:id - 更新发票信息
    router.patch('/invoices/:id', async (req, res, next) => {
        try {
            const invoiceId = req.params.id;
            const payload = req.body;
            
            const result = await awsProxy.updateInvoice(invoiceId, payload, req.user);
            
            // 更新后清除相关缓存
            await cacheManager.invalidatePattern(`invoice:${invoiceId}*`);
            await cacheManager.invalidatePattern('invoices:*');
            
            res.json(result);
            logger.info(`✏️ Invoice updated: ${invoiceId}`);
        } catch (error) {
            next(error);
        }
    });

    // S3相关API代理
    
    // GET /api/s3/upload-url - 获取S3上传URL
    router.get('/s3/upload-url', async (req, res, next) => {
        try {
            const { fileName, fileType } = req.query;
            const result = await awsProxy.getS3UploadUrl({ fileName, fileType }, req.user);
            
            res.json(result);
            logger.info(`📤 S3 upload URL generated for: ${fileName}`);
        } catch (error) {
            next(error);
        }
    });

    // GET /api/s3/download-url - 获取S3下载URL
    router.get('/s3/download-url', async (req, res, next) => {
        try {
            const { key } = req.query;
            const result = await awsProxy.getS3DownloadUrl({ key }, req.user);
            
            res.json(result);
            logger.info(`📥 S3 download URL generated for: ${key}`);
        } catch (error) {
            next(error);
        }
    });

    // PDF相关API代理
    
    // GET /api/pdf-url/* - PDF URL代理
    router.get('/pdf-url/*', async (req, res, next) => {
        try {
            const proxyPath = req.params[0];
            const result = await awsProxy.getPdfUrl(proxyPath, req.user);
            
            res.json(result);
            logger.info(`📋 PDF URL generated for: ${proxyPath}`);
        } catch (error) {
            next(error);
        }
    });

    // 模板相关API代理
    
    // GET /api/invoice-templates/:region/:template-type - 获取发票模板
    router.get('/invoice-templates/:region/:templateType', async (req, res, next) => {
        try {
            const { region, templateType } = req.params;
            const cacheKey = `template:${region}:${templateType}`;
            
            // 模板数据缓存时间更长
            let result = await cacheManager.get(cacheKey);
            if (!result) {
                result = await awsProxy.getInvoiceTemplate(region, templateType, req.user);
                await cacheManager.set(cacheKey, result, 86400); // 24小时缓存
            }
            
            res.json(result);
            logger.info(`📝 Template fetched: ${region}/${templateType}`);
        } catch (error) {
            next(error);
        }
    });

    // 通用代理端点（用于处理其他未明确定义的API路径）
    router.all('*', async (req, res, next) => {
        try {
            // 构建目标URL
            const targetPath = req.originalUrl.replace('/api', '');
            const result = await awsProxy.proxyRequest({
                method: req.method,
                path: targetPath,
                query: req.query,
                body: req.body,
                headers: req.headers
            }, req.user);
            
            res.status(result.status || 200).json(result.data);
            logger.info(`🔄 Generic proxy request: ${req.method} ${targetPath}`);
        } catch (error) {
            next(error);
        }
    });

    return router;
}