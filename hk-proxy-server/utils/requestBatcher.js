export class RequestBatcher {
    constructor() {
        this.pending = new Map();
        this.batchTimeout = parseInt(process.env.REQUEST_BATCH_TIMEOUT) || 50; // 50ms默认批处理超时
    }
    
    /**
     * 批处理相同的请求
     * 在指定时间窗口内的相同请求会被合并，只执行一次
     */
    async batchRequest(key, requestFunction) {
        // 检查是否已有相同的请求在处理中
        if (this.pending.has(key)) {
            // 返回已存在的Promise
            return this.pending.get(key);
        }
        
        // 创建新的请求Promise
        const requestPromise = this.executeWithBatch(key, requestFunction);
        
        // 存储到待处理映射
        this.pending.set(key, requestPromise);
        
        // 设置清理定时器
        setTimeout(() => {
            this.pending.delete(key);
        }, this.batchTimeout);
        
        return requestPromise;
    }
    
    async executeWithBatch(key, requestFunction) {
        try {
            const result = await requestFunction();
            return result;
        } catch (error) {
            // 确保在出错时也清理pending状态
            this.pending.delete(key);
            throw error;
        }
    }
    
    /**
     * 获取当前待处理的请求数量
     */
    getPendingCount() {
        return this.pending.size;
    }
    
    /**
     * 清除所有待处理的请求
     */
    clear() {
        this.pending.clear();
    }
    
    /**
     * 获取待处理请求的键列表
     */
    getPendingKeys() {
        return Array.from(this.pending.keys());
    }
}