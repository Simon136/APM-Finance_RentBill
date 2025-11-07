import fs from 'fs';
import path from 'path';

class Logger {
    constructor() {
        this.logLevel = process.env.LOG_LEVEL || 'info';
        this.logDir = process.env.LOG_DIR || './logs';
        
        // 确保日志目录存在
        this.ensureLogDirectory();
        
        // 日志级别优先级
        this.levels = {
            error: 0,
            warn: 1,
            info: 2,
            debug: 3
        };
        
        this.currentLevel = this.levels[this.logLevel] || 2;
    }
    
    ensureLogDirectory() {
        if (!fs.existsSync(this.logDir)) {
            fs.mkdirSync(this.logDir, { recursive: true });
        }
    }
    
    formatMessage(level, message, meta = {}) {
        const timestamp = new Date().toISOString();
        const levelUpper = level.toUpperCase();
        
        let logEntry = {
            timestamp,
            level: levelUpper,
            message: typeof message === 'string' ? message : JSON.stringify(message)
        };
        
        // 添加元数据
        if (Object.keys(meta).length > 0) {
            logEntry.meta = meta;
        }
        
        return logEntry;
    }
    
    writeToFile(level, logEntry) {
        if (process.env.NODE_ENV === 'production') {
            const filename = `${level}-${new Date().toISOString().split('T')[0]}.log`;
            const filepath = path.join(this.logDir, filename);
            
            const logLine = JSON.stringify(logEntry) + '\n';
            fs.appendFileSync(filepath, logLine);
        }
    }
    
    writeToConsole(level, message, meta = {}) {
        const timestamp = new Date().toISOString().substring(11, 23); // HH:mm:ss.SSS
        const levelColors = {
            error: '\x1b[31m',   // Red
            warn: '\x1b[33m',    // Yellow
            info: '\x1b[36m',    // Cyan
            debug: '\x1b[35m'    // Magenta
        };
        
        const resetColor = '\x1b[0m';
        const color = levelColors[level] || '';
        
        let consoleMessage = `\x1b[90m[${timestamp}]\x1b[0m ${color}[${level.toUpperCase()}]${resetColor} ${message}`;
        
        // 如果有元数据，格式化输出
        if (Object.keys(meta).length > 0) {
            consoleMessage += `\n${JSON.stringify(meta, null, 2)}`;
        }
        
        console.log(consoleMessage);
    }
    
    log(level, message, meta = {}) {
        if (this.levels[level] > this.currentLevel) {
            return; // 跳过低优先级日志
        }
        
        const logEntry = this.formatMessage(level, message, meta);
        
        // 输出到控制台
        this.writeToConsole(level, message, meta);
        
        // 写入文件（仅生产环境）
        this.writeToFile(level, logEntry);
    }
    
    error(message, meta = {}) {
        this.log('error', message, meta);
    }
    
    warn(message, meta = {}) {
        this.log('warn', message, meta);
    }
    
    info(message, meta = {}) {
        this.log('info', message, meta);
    }
    
    debug(message, meta = {}) {
        this.log('debug', message, meta);
    }
    
    // Express.js 中间件兼容格式
    stream = {
        write: (message) => {
            this.info(message.trim());
        }
    };
}

export const logger = new Logger();