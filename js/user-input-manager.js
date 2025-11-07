// 用户输入管理器 - 处理发票的用户输入表格功能
class UserInputManager {
  constructor() {
    this.userInputTables = new Map();
    this.itemCounter = new Map();
    this.isDebug = true;
    console.log('🔧 UserInputManager 初始化完成');
  }

  log(...args) {
    if (this.isDebug) {
      console.log('👤 [UserInputManager]', ...args);
    }
  }

  init() {
    this.attachEventListeners();
    this.addSwitchStyles();
    this.checkForSwitches();
    this.log('UserInputManager 初始化完成');
  }

  checkForSwitches() {
    setTimeout(() => {
      const switches = document.querySelectorAll('.user-input-toggle');
      this.log('检查到的滑动开关数量:', switches.length);
      if (switches.length === 0) {
        this.log('❌ 未找到滑动开关！可能的原因:');
        this.log('1. render-engine.js 未正确加载滑动开关代码');
        this.log('2. 页面渲染时未调用 renderInvoiceBlock');
        this.log('3. 浏览器缓存了旧版本');
        
        // 检查是否存在发票块
        const invoiceBlocks = document.querySelectorAll('.invoice-block');
        this.log('检查到的发票块数量:', invoiceBlocks.length);
        
        // 检查第一个发票块的内容
        if (invoiceBlocks.length > 0) {
          const firstBlock = invoiceBlocks[0];
          const hasVoucherFilename = firstBlock.textContent.includes('voucher_filename');
          this.log('第一个发票块包含 voucher_filename:', hasVoucherFilename);
          this.log('第一个发票块HTML片段:', firstBlock.innerHTML.substring(0, 500));
        }
      } else {
        this.log('✅ 找到', switches.length, '个滑动开关');
        switches.forEach((switchElement, index) => {
          this.log(`开关 ${index + 1}:`, switchElement);
        });
      }
    }, 2000); // 等待2秒确保页面完全加载
  }

  attachEventListeners() {
    // 监听滑动开关的点击 - 使用原生机制，避免对抗浏览器行为
    document.addEventListener('click', (event) => {
      const target = event.target;
      
      // 处理滑动开关点击 - 让原生checkbox机制工作，立即处理
      if (target.classList.contains('user-input-toggle') || 
          target.classList.contains('user-input-slider') || 
          target.classList.contains('user-input-slider-dot')) {
        
        const toggle = target.classList.contains('user-input-toggle') ? 
                      target : 
                      target.closest('.user-input-switch').querySelector('.user-input-toggle');
        
        // 立即处理，不延迟
        this.handleUserInputToggle(event, toggle);
        return;
      }
      
      // 处理其他按钮点击
      if (target.classList.contains('add-new-item-btn')) {
        this.handleAddNewItem(event);
      }
      if (target.classList.contains('save-user-item-btn')) {
        this.handleSaveUserItem(event);
      }
      if (target.classList.contains('cancel-user-item-btn')) {
        this.handleCancelUserItem(event);
      }
      if (target.classList.contains('delete-user-item-btn')) {
        this.handleDeleteUserItem(event);
      }
      if (target.classList.contains('edit-user-item-btn')) {
        this.handleEditUserItem(event);
      }
      if (target.classList.contains('cancel-edit-btn')) {
        this.handleCancelEdit(event);
      }
    });
    this.log('事件监听器添加完成');
  }

  addSwitchStyles() {
    // 添加滑动开关的CSS样式
    const styleId = 'user-input-switch-styles';
    if (document.getElementById(styleId)) {
      return; // 样式已存在
    }
    
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      /* 基础滑动开关样式 - 使用足够高的优先级覆盖内联样式 */
      .user-input-switch .user-input-slider {
        background-color: #ccc !important;
        transition: all 0.3s ease !important;
      }
      
      .user-input-switch .user-input-slider-dot {
        transform: translateX(0px) !important;
        transition: all 0.3s ease !important;
      }
      
      /* 激活状态 - 使用更高优先级确保覆盖内联样式 */
      .user-input-switch .user-input-toggle:checked + .user-input-slider {
        background-color: #2196F3 !important;
      }
      
      .user-input-switch .user-input-toggle:checked + .user-input-slider .user-input-slider-dot {
        transform: translateX(26px) !important;
      }
      
      /* 悬停效果 */
      .user-input-switch .user-input-slider:hover {
        opacity: 0.8;
      }
      
      /* 用户输入表格专用样式 - 覆盖全局CSS */
      .user-input-table td {
        padding: 12px 15px !important;
        text-align: left !important;
        font-size: 15px !important;
        border: 1px solid #bdc3c7 !important;
      }
      
      /* 用户输入表格表头保持原有样式 */
      .user-input-table th {
        padding: 12px 15px !important;
        text-align: left !important;
        font-size: 15px !important;
        background: #34495e !important;
        color: white !important;
        font-weight: 600 !important;
        border: 1px solid #bdc3c7 !important;
      }
    `;
    document.head.appendChild(style);
    this.log('滑动开关样式和用户输入表格样式已添加');
  }

  forceSwitchVisualUpdate(toggle) {
    // 纯粹负责视觉同步：强制重绘，确保CSS效果立即生效
    const switchContainer = toggle.closest('.user-input-switch');
    if (switchContainer) {
      switchContainer.offsetHeight; // 触发重绘
      
      // 强制CSS重新计算
      const slider = switchContainer.querySelector('.user-input-slider');
      if (slider) {
        slider.offsetHeight; // 触发slider重绘
      }
    }
    
    this.log('滑动开关视觉效果已强制更新, checkbox.checked:', toggle.checked);
  }

  handleUserInputToggle(event, toggleElement) {
    const toggle = toggleElement || event.target;
    const invoiceBlock = toggle.closest('.invoice-block');
    
    if (!invoiceBlock) {
      console.error('找不到发票块元素');
      return;
    }

    // 使用 proofread 的匹配逻辑：从滑动开关获取 invoice_id
    const invoiceId = toggle.dataset.invoiceId;
    if (!invoiceId) {
      console.error('无法获取invoice_id');
      this.log('❌ [handleUserInputToggle] 滑动开关缺少 data-invoice-id 属性');
      return;
    }

    // 手动切换状态（因为可能点击的是slider而非checkbox）
    const beforeState = toggle.checked;
    const newState = !beforeState;
    toggle.checked = newState;
    
    this.log('🔍 User-input切换处理:', {
      'beforeState': beforeState,
      'newState': newState,
      'toggle.checked': toggle.checked,
      'invoiceId': invoiceId
    });
    
    // 强制视觉更新，确保CSS效果立即同步
    this.forceSwitchVisualUpdate(toggle);
    
    // 切换表格显示 - 使用 invoice_id 作为唯一标识
    this.toggleUserInputTable(invoiceBlock, invoiceId, newState);
  }

  getVoucherFilename(invoiceBlock) {
    this.log('🔍 [getVoucherFilename] 开始获取发票文件名...');
    
    // 方法1: 从文件输入控件获取
    const fileInput = invoiceBlock.querySelector('input[type="file"]');
    if (fileInput && fileInput.files && fileInput.files[0]) {
      this.log('📄 [getVoucherFilename] 从文件输入获取:', fileInput.files[0].name);
      return fileInput.files[0].name;
    }

    // 方法2: 从PDF显示元素获取
    const pdfDisplay = invoiceBlock.querySelector('.pdf-display');
    if (pdfDisplay && pdfDisplay.dataset.filename) {
      this.log('📄 [getVoucherFilename] 从PDF显示元素获取:', pdfDisplay.dataset.filename);
      return pdfDisplay.dataset.filename;
    }

    // 方法3: 从data-filename属性获取
    const filenameElement = invoiceBlock.querySelector('[data-filename]');
    if (filenameElement) {
      this.log('📄 [getVoucherFilename] 从data-filename获取:', filenameElement.dataset.filename);
      return filenameElement.dataset.filename;
    }

    // 方法4: 从发票块的data属性获取invoice_id，然后查找对应的voucher_filename
    const invoiceId = invoiceBlock.dataset.invoiceId || invoiceBlock.querySelector('[data-invoice-id]')?.dataset.invoiceId;
    if (invoiceId && window.allInvoices) {
      const matchedInvoice = window.allInvoices.find(inv => inv.invoice_id === invoiceId);
      if (matchedInvoice && matchedInvoice.voucher_filename) {
        this.log('📄 [getVoucherFilename] 通过invoice_id匹配获取:', matchedInvoice.voucher_filename);
        return matchedInvoice.voucher_filename;
      }
    }

    // 方法5: 尝试从任何包含voucher_filename的元素获取
    const voucherElements = invoiceBlock.querySelectorAll('[data-voucher-filename], .voucher-filename');
    for (const element of voucherElements) {
      const voucher = element.dataset.voucherFilename || element.textContent.trim();
      if (voucher && voucher !== '') {
        this.log('📄 [getVoucherFilename] 从voucher元素获取:', voucher);
        return voucher;
      }
    }

    // 方法6: 如果只有一条数据，直接返回该数据的voucher_filename
    if (window.allInvoices && window.allInvoices.length === 1) {
      const singleInvoice = window.allInvoices[0];
      if (singleInvoice.voucher_filename) {
        this.log('📄 [getVoucherFilename] 单条数据直接匹配:', singleInvoice.voucher_filename);
        return singleInvoice.voucher_filename;
      }
    }

    // 兜底方案：生成临时文件名
    const timestamp = Date.now();
    const tempFilename = 'invoice_' + timestamp + '.pdf';
    this.log('⚠️ [getVoucherFilename] 无法获取真实文件名，生成临时文件名:', tempFilename);
    return tempFilename;
  }

  getInvoiceDataById(invoiceId) {
    this.log('🔍 [getInvoiceDataById] 开始通过invoice_id获取发票数据:', invoiceId);
    
    if (!invoiceId) {
      this.log('❌ [getInvoiceDataById] invoice_id为空，返回null');
      return null;
    }
    
    // 方法1: 从分页系统的window.allInvoices获取数据（主要数据源）
    if (window.allInvoices && Array.isArray(window.allInvoices)) {
      this.log('📊 [getInvoiceDataById] 从window.allInvoices搜索（分页系统）');
      const currentData = window.allInvoices;
      this.log('📊 [getInvoiceDataById] 总数据量:', currentData.length);
      
      const matchedInvoice = currentData.find(inv => inv.invoice_id === invoiceId);
      if (matchedInvoice) {
        this.log('✅ [getInvoiceDataById] 成功匹配到发票数据:', {
          invoice_id: matchedInvoice.invoice_id,
          voucher_filename: matchedInvoice.voucher_filename,
          hasLlmStorecodeV2: !!matchedInvoice.llm_storecode_response_v2,
          llmStorecodeV2Type: typeof matchedInvoice.llm_storecode_response_v2
        });
        return matchedInvoice;
      } else {
        this.log('❌ [getInvoiceDataById] 在window.allInvoices中未找到匹配数据');
        this.log('📊 [getInvoiceDataById] 可用的invoice_id列表:', 
          currentData.map(inv => inv.invoice_id));
      }
    } else {
      this.log('❌ [getInvoiceDataById] window.allInvoices不存在或为空');
    }

    // 方法2: 从window.dataHandler获取数据（备用方法）
    if (window.dataHandler && window.dataHandler.allInvoices) {
      this.log('📊 [getInvoiceDataById] 尝试从window.dataHandler.allInvoices获取数据');
      const currentData = window.dataHandler.allInvoices;
      this.log('📊 [getInvoiceDataById] dataHandler数据量:', currentData ? currentData.length : 0);
      
      if (currentData && currentData.length > 0) {
        const matchedInvoice = currentData.find(inv => inv.invoice_id === invoiceId);
        if (matchedInvoice) {
          this.log('✅ [getInvoiceDataById] 从dataHandler成功匹配到发票数据');
          return matchedInvoice;
        }
      }
    } else {
      this.log('❌ [getInvoiceDataById] window.dataHandler或allInvoices不存在');
    }

    // 方法3: 从旧系统的window.allInvoicesData获取数据（兼容性方法）
    if (window.allInvoicesData && Array.isArray(window.allInvoicesData)) {
      this.log('📊 [getInvoiceDataById] 从window.allInvoicesData获取数据（旧系统兼容）');
      const currentData = window.allInvoicesData;
      this.log('📊 [getInvoiceDataById] allInvoicesData数据量:', currentData.length);
      
      const matchedInvoice = currentData.find(inv => inv.invoice_id === invoiceId);
      if (matchedInvoice) {
        this.log('✅ [getInvoiceDataById] 从allInvoicesData成功匹配到发票数据');
        return matchedInvoice;
      }
    } else {
      this.log('📊 [getInvoiceDataById] window.allInvoicesData不存在或为空（正常，使用分页系统）');
    }

    this.log('❌ [getInvoiceDataById] 所有获取数据的方法都失败，返回null');
    return null;
  }

  getInvoiceData(invoiceBlock) {
    this.log('🔍 [getInvoiceData] 开始获取发票数据...');
    
    // 方法1: 尝试从分页系统的window.allInvoices获取数据（主要数据源）
    if (window.allInvoices && Array.isArray(window.allInvoices)) {
      this.log('📊 [getInvoiceData] 从window.allInvoices获取数据（分页系统）');
      const currentData = window.allInvoices;
      this.log('📊 [getInvoiceData] currentData:', currentData ? `找到${currentData.length}条数据` : '无数据');
      
      if (currentData && currentData.length > 0) {
        // 通过voucher_filename匹配找到对应的invoice数据
        const voucherFilename = this.getVoucherFilename(invoiceBlock);
        this.log('📊 [getInvoiceData] 要匹配的voucherFilename:', voucherFilename);
        
        let matchedInvoice = currentData.find(inv => inv.voucher_filename === voucherFilename);
        
        // 如果通过voucher_filename没找到，尝试其他匹配方式
        if (!matchedInvoice) {
          this.log('⚠️ [getInvoiceData] voucher_filename直接匹配失败，尝试其他匹配方式...');
          
          // 尝试通过invoice_id匹配
          const invoiceId = invoiceBlock.dataset.invoiceId || invoiceBlock.querySelector('[data-invoice-id]')?.dataset.invoiceId;
          if (invoiceId) {
            matchedInvoice = currentData.find(inv => inv.invoice_id === invoiceId);
            if (matchedInvoice) {
              this.log('✅ [getInvoiceData] 通过invoice_id匹配成功:', invoiceId);
            }
          }
          
          // 如果只有一条数据，直接使用
          if (!matchedInvoice && currentData.length === 1) {
            matchedInvoice = currentData[0];
            this.log('✅ [getInvoiceData] 只有一条数据，直接使用:', matchedInvoice.voucher_filename);
          }
          
          // 尝试模糊匹配文件名（去除扩展名等）
          if (!matchedInvoice) {
            const baseFilename = voucherFilename.replace(/\.(pdf|jpg|jpeg|png)$/i, '');
            matchedInvoice = currentData.find(inv => {
              const baseVoucher = (inv.voucher_filename || '').replace(/\.(pdf|jpg|jpeg|png)$/i, '');
              return baseVoucher === baseFilename || 
                     baseVoucher.includes(baseFilename) || 
                     baseFilename.includes(baseVoucher);
            });
            if (matchedInvoice) {
              this.log('✅ [getInvoiceData] 通过模糊匹配成功:', matchedInvoice.voucher_filename);
            }
          }
        }
        
        if (matchedInvoice) {
          this.log('✅ [getInvoiceData] 成功匹配到发票数据:', {
            voucher_filename: matchedInvoice.voucher_filename,
            invoice_id: matchedInvoice.invoice_id,
            hasLlmStorecodeV2: !!matchedInvoice.llm_storecode_response_v2,
            llmStorecodeV2Type: typeof matchedInvoice.llm_storecode_response_v2
          });
          return matchedInvoice;
        } else {
          this.log('❌ [getInvoiceData] 未找到匹配的发票数据');
          this.log('📊 [getInvoiceData] 可用的voucher_filename列表:', 
            currentData.map(inv => inv.voucher_filename));
          this.log('📊 [getInvoiceData] 可用的invoice_id列表:', 
            currentData.map(inv => inv.invoice_id));
        }
      }
    } else {
      this.log('❌ [getInvoiceData] window.allInvoices不存在或为空');
    }

    // 方法2: 尝试从window.dataHandler获取数据（备用方法）
    if (window.dataHandler && window.dataHandler.allInvoices) {
      this.log('📊 [getInvoiceData] 尝试从window.dataHandler.allInvoices获取数据');
      const currentData = window.dataHandler.allInvoices;
      this.log('📊 [getInvoiceData] dataHandler数据:', currentData ? `找到${currentData.length}条数据` : '无数据');
      
      if (currentData && currentData.length > 0) {
        const voucherFilename = this.getVoucherFilename(invoiceBlock);
        const matchedInvoice = currentData.find(inv => inv.voucher_filename === voucherFilename);
        if (matchedInvoice) {
          this.log('✅ [getInvoiceData] 从dataHandler成功匹配到发票数据');
          return matchedInvoice;
        }
      }
    } else {
      this.log('❌ [getInvoiceData] window.dataHandler或allInvoices不存在');
    }

    // 方法3: 尝试从旧系统的window.allInvoicesData获取数据（兼容性方法）
    if (window.allInvoicesData && Array.isArray(window.allInvoicesData)) {
      this.log('📊 [getInvoiceData] 从window.allInvoicesData获取数据（旧系统兼容）');
      const currentData = window.allInvoicesData;
      this.log('📊 [getInvoiceData] allInvoicesData数据:', currentData ? `找到${currentData.length}条数据` : '无数据');
      
      if (currentData && currentData.length > 0) {
        const voucherFilename = this.getVoucherFilename(invoiceBlock);
        const matchedInvoice = currentData.find(inv => inv.voucher_filename === voucherFilename);
        if (matchedInvoice) {
          this.log('✅ [getInvoiceData] 从allInvoicesData成功匹配到发票数据');
          return matchedInvoice;
        }
      }
    } else {
      this.log('📊 [getInvoiceData] window.allInvoicesData不存在或为空（正常，使用分页系统）');
    }

    this.log('❌ [getInvoiceData] 所有获取数据的方法都失败，返回null');
    return null;
  }

  getStoreCodes(invoiceData) {
    this.log('🔍 [getStoreCodes] 开始解析store codes数据...');
    
    if (!invoiceData) {
      this.log('❌ [getStoreCodes] invoiceData为空，返回null');
      return null;
    }
    
    if (!invoiceData.llm_storecode_response_v2) {
      this.log('❌ [getStoreCodes] llm_storecode_response_v2字段不存在，返回null');
      this.log('📊 [getStoreCodes] invoiceData可用字段:', Object.keys(invoiceData));
      return null;
    }

    let storeCodes = invoiceData.llm_storecode_response_v2;
    this.log('📊 [getStoreCodes] 原始storeCodes类型:', typeof storeCodes);
    this.log('📊 [getStoreCodes] 原始storeCodes内容:', storeCodes);
    
    // 如果是字符串，尝试解析
    if (typeof storeCodes === 'string') {
      try {
        this.log('🔄 [getStoreCodes] 尝试解析JSON字符串...');
        storeCodes = JSON.parse(storeCodes);
        this.log('✅ [getStoreCodes] JSON解析成功');
        this.log('📊 [getStoreCodes] 解析后的storeCodes:', storeCodes);
      } catch (e) {
        this.log('❌ [getStoreCodes] JSON解析失败:', e.message);
        this.log('📊 [getStoreCodes] 失败的字符串内容:', storeCodes.substring(0, 200) + '...');
        return null;
      }
    }

    this.logKeyFields(storeCodes, 'llm_storecode_response_v2');
    this.log('✅ [getStoreCodes] storeCodes解析完成，返回数据');
    return storeCodes;
  }

  // 辅助方法：记录关键字段
  logKeyFields(storeCodes, dataSource) {
    // 检查关键字段是否存在
    const keyFields = ['InvoiceTotalTaxAmount', 'InvoiceTotalAmount', 'InvoiceTotalAmount(Post-tax)', 'Store Code', 'External Document No.'];
    this.log(`🔍 [getStoreCodes] 检查关键字段存在性 (${dataSource}):`);
    keyFields.forEach(field => {
      const exists = storeCodes.hasOwnProperty(field);
      const value = exists ? storeCodes[field] : null;
      this.log(`  - ${field}: ${exists ? '✅' : '❌'} ${exists ? JSON.stringify(value) : ''}`);
    });
  }

  toggleUserInputTable(invoiceBlock, invoiceId, isChecked) {
    this.log('🔄 [toggleUserInputTable] 切换用户输入表格状态:', {
      invoiceId,
      isChecked,
      action: isChecked ? '显示' : '隐藏'
    });
    
    const existingUserContainer = invoiceBlock.querySelector('.user-input-container');
    const accountingTable = invoiceBlock.querySelector('.accounting-table');
    
    this.log('📊 [toggleUserInputTable] DOM元素状态:', {
      hasExistingUserContainer: !!existingUserContainer,
      hasAccountingTable: !!accountingTable
    });
    
    if (isChecked) {
      // 开关打开 - 显示用户输入表格
      if (existingUserContainer) {
        existingUserContainer.style.display = 'block';
        if (accountingTable) {
          accountingTable.style.display = 'none';
        }
        this.log('✅ [toggleUserInputTable] 显示现有用户输入表格，隐藏会计表格');
      } else {
        this.log('🏗️ [toggleUserInputTable] 用户输入表格不存在，开始创建...');
        this.createUserInputTable(invoiceBlock, invoiceId);
        if (accountingTable) {
          accountingTable.style.display = 'none';
        }
        this.log('✅ [toggleUserInputTable] 创建用户输入表格完成，隐藏会计表格');
      }
    } else {
      // 开关关闭 - 隐藏用户输入表格
      if (existingUserContainer) {
        existingUserContainer.style.display = 'none';
        this.log('✅ [toggleUserInputTable] 隐藏用户输入表格');
      }
      if (accountingTable) {
        accountingTable.style.display = 'table';
        this.log('✅ [toggleUserInputTable] 显示会计表格');
      }
    }
    
    this.log('✅ [toggleUserInputTable] 表格切换完成');
  }

  createUserInputTable(invoiceBlock, invoiceId) {
    this.log('🏗️ [createUserInputTable] 开始创建用户输入表格:', invoiceId);
    
    if (!this.userInputTables.has(invoiceId)) {
      this.log('📊 [createUserInputTable] 表格不存在，开始生成默认数据...');
      
      // 基于 invoice_id 获取发票数据
      const invoiceData = this.getInvoiceDataById(invoiceId);
      const storeCodes = this.getStoreCodes(invoiceData);
      
      this.log('📊 [createUserInputTable] 数据获取结果:', {
        invoiceId,
        hasInvoiceData: !!invoiceData,
        hasStoreCodes: !!storeCodes,
        voucherFilename: invoiceData ? invoiceData.voucher_filename : null,
        invoiceDataKeys: invoiceData ? Object.keys(invoiceData) : [],
        storeCodesKeys: storeCodes ? Object.keys(storeCodes) : []
      });
      
      // 生成默认的5行数据 - 使用 invoice_id 作为唯一标识
      const defaultRows = this.generateDefaultRows(invoiceId, invoiceData, storeCodes);
      
      this.userInputTables.set(invoiceId, defaultRows);
      this.itemCounter.set(invoiceId, defaultRows.length + 1);
      
      this.log('✅ [createUserInputTable] 默认数据生成完成:', {
        invoiceId,
        rowsGenerated: defaultRows.length,
        nextItemId: defaultRows.length + 1
      });
    } else {
      this.log('📊 [createUserInputTable] 表格已存在，使用现有数据');
    }

    const accountingTable = invoiceBlock.querySelector('.accounting-table');
    if (!accountingTable) {
      this.log('❌ [createUserInputTable] 找不到会计表格');
      console.error('找不到会计表格');
      return;
    }

    const summaryRow = accountingTable.querySelector('tr:first-child');
    const summaryRowHtml = summaryRow ? summaryRow.outerHTML : '';

    const container = document.createElement('div');
    container.className = 'user-input-container';

    const table = this.createUserInputTableElement(invoiceId, summaryRowHtml);
    
    const addButton = document.createElement('button');
    addButton.className = 'add-new-item-btn';
    addButton.textContent = 'Add New Item';
    addButton.dataset.invoiceId = invoiceId; // 使用 invoice_id 而不是 voucherFilename
    addButton.style.cssText = 'background: #4CAF50; color: white; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer; margin-top: 10px; font-size: 14px;';
    
    addButton.addEventListener('mouseenter', () => {
      addButton.style.background = '#45a049';
    });
    addButton.addEventListener('mouseleave', () => {
      addButton.style.background = '#4CAF50';
    });

    container.appendChild(table);
    container.appendChild(addButton);

    accountingTable.parentNode.insertBefore(container, accountingTable);
    
    this.log('✅ [createUserInputTable] 用户输入表格创建完成');
  }

  generateDefaultRows(invoiceId, invoiceData, storeCodes) {
    this.log('🔨 [generateDefaultRows] 开始生成默认行数据...');
    this.log('📊 [generateDefaultRows] 输入参数:', {
      invoiceId,
      hasInvoiceData: !!invoiceData,
      hasStoreCodes: !!storeCodes,
      voucherFilename: invoiceData ? invoiceData.voucher_filename : null
    });

    const rows = [];
    let rowId = 1;

    // 获取基础数据 - 优先使用实际的voucher_filename，如果没有则使用invoice_id
    const documentNo = (invoiceData && invoiceData.voucher_filename) || invoiceId || '';
    const storeCode = this.getFieldValue(storeCodes, 'Store Code') || '';
    const externalDocumentNo = this.getFieldValue(storeCodes, 'External Document No.') || '';

    this.log('📊 [generateDefaultRows] 基础数据:', {
      invoiceId,
      documentNo,
      storeCode,
      externalDocumentNo
    });

    // 检查是否有税务金额，决定是否需要税务行
    const taxAmount = this.getFieldValue(storeCodes, 'InvoiceTotalTaxAmount');
    const hasTaxAmount = taxAmount && taxAmount !== '' && parseFloat(taxAmount) !== 0;

    this.log('🔍 [generateDefaultRows] 税务金额检查:', {
      rawTaxAmount: taxAmount,
      hasTaxAmount,
      parsedTaxAmount: taxAmount ? parseFloat(taxAmount) : 'N/A'
    });

    // 供应商总金额
    const totalAmountPost = this.getFieldValue(storeCodes, 'InvoiceTotalAmount(Post-tax)');
    const totalAmountNormal = this.getFieldValue(storeCodes, 'InvoiceTotalAmount');
    const totalAmount = totalAmountPost || totalAmountNormal || '';

    this.log('🔍 [generateDefaultRows] 供应商金额检查:', {
      totalAmountPost,
      totalAmountNormal,
      finalTotalAmount: totalAmount
    });

    if (hasTaxAmount) {
      this.log('✅ [generateDefaultRows] 有税务金额，生成税务行+供应商行+3个普通行');
      
      // 第一行：税务行
      const taxRow = {
        id: rowId++,
        documentNo: documentNo,
        accountType: 'G/L Account',
        accountNo: '', // User input
        description: 'Tax', // Default description
        description2: '', // User input
        amount: taxAmount,
        storeCode: storeCode,
        externalDocumentNo: externalDocumentNo,
        isSystemGenerated: true, // 标记为系统生成，用于UI显示
        rowType: 'tax' // 行类型标记
      };
      rows.push(taxRow);
      this.log('🏷️ [generateDefaultRows] 税务行生成:', taxRow);

      // 第二行：供应商行
      const vendorRow = {
        id: rowId++,
        documentNo: documentNo,
        accountType: 'Vendor',
        accountNo: '', // User input
        description: 'Vendor', // Default description
        description2: '', // User input
        amount: totalAmount,
        storeCode: storeCode,
        externalDocumentNo: externalDocumentNo,
        isSystemGenerated: true,
        rowType: 'vendor'
      };
      rows.push(vendorRow);
      this.log('🏪 [generateDefaultRows] 供应商行生成:', vendorRow);

      // 剩余3行：普通数据行
      for (let i = 3; i <= 5; i++) {
        const normalRow = {
          id: rowId++,
          documentNo: documentNo,
          accountType: 'G/L Account',
          accountNo: '',
          description: '',
          description2: '',
          amount: '',
          storeCode: storeCode,
          externalDocumentNo: externalDocumentNo,
          isSystemGenerated: false,
          rowType: 'normal'
        };
        rows.push(normalRow);
        this.log(`📝 [generateDefaultRows] 普通行${i}生成:`, normalRow);
      }
    } else {
      this.log('⚠️ [generateDefaultRows] 无税务金额，生成供应商行+4个普通行');
      
      // 没有税务金额，第一行直接是供应商行
      const vendorRow = {
        id: rowId++,
        documentNo: documentNo,
        accountType: 'Vendor',
        accountNo: '',
        description: 'Vendor',
        description2: '',
        amount: totalAmount,
        storeCode: storeCode,
        externalDocumentNo: externalDocumentNo,
        isSystemGenerated: true,
        rowType: 'vendor'
      };
      rows.push(vendorRow);
      this.log('🏪 [generateDefaultRows] 供应商行生成（无税务）:', vendorRow);

      // 剩余4行：普通数据行
      for (let i = 2; i <= 5; i++) {
        const normalRow = {
          id: rowId++,
          documentNo: documentNo,
          accountType: 'G/L Account',
          accountNo: '',
          description: '',
          description2: '',
          amount: '',
          storeCode: storeCode,
          externalDocumentNo: externalDocumentNo,
          isSystemGenerated: false,
          rowType: 'normal'
        };
        rows.push(normalRow);
        this.log(`📝 [generateDefaultRows] 普通行${i}生成:`, normalRow);
      }
    }

    this.log('✅ [generateDefaultRows] 默认行生成完成:', {
      invoiceId,
      totalRows: rows.length,
      hasTaxAmount,
      taxAmount,
      totalAmount,
      systemGeneratedRows: rows.filter(r => r.isSystemGenerated).length,
      normalRows: rows.filter(r => !r.isSystemGenerated).length
    });

    return rows;
  }

  getFieldValue(storeCodes, fieldName) {
    this.log(`🔍 [getFieldValue] 获取字段值: ${fieldName}`);
    
    if (!storeCodes || !fieldName) {
      this.log(`❌ [getFieldValue] 参数无效:`, {
        hasStoreCodes: !!storeCodes,
        fieldName
      });
      return '';
    }
    
    const field = storeCodes[fieldName];
    if (!field) {
      this.log(`❌ [getFieldValue] 字段${fieldName}不存在`);
      this.log(`📊 [getFieldValue] 可用字段列表:`, Object.keys(storeCodes));
      return '';
    }
    
    this.log(`📊 [getFieldValue] 字段${fieldName}原始数据:`, field);
    
    // 优先使用用户修改的值，然后是AI识别的值
    const userValue = field.value_by_user;
    const aiValue = field.value;
    const finalValue = userValue || aiValue || '';
    
    this.log(`✅ [getFieldValue] 字段${fieldName}值获取结果:`, {
      userValue,
      aiValue,
      finalValue,
      valueSource: userValue ? 'user_modified' : (aiValue ? 'ai_recognized' : 'empty')
    });
    
    return finalValue;
  }

  createUserInputTableElement(invoiceId, summaryRowHtml) {
    const table = document.createElement('table');
    table.className = 'user-input-table';
    table.style.cssText = 'border-collapse: collapse; width: 100%; margin-top: 1em; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(44,62,80,0.07);';

    const thead = document.createElement('thead');
    
    let headerHtml = '';
    if (summaryRowHtml) {
      headerHtml += summaryRowHtml;
    }
    
    headerHtml += '<tr>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Document No.</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Account Type</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Account No.</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Description</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Description2</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Amount</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Store Code</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">External Document No.</th>';
    headerHtml += '<th style="background:#34495e; color:white; padding: 12px 15px; text-align: left; font-size: 15px;">Operations</th>';
    headerHtml += '</tr>';
    
    thead.innerHTML = headerHtml;
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    
    const existingData = this.userInputTables.get(invoiceId) || [];
    if (existingData.length > 0) {
      existingData.forEach((rowData, index) => {
        const row = this.createUserDataRow(rowData, index, invoiceId);
        tbody.appendChild(row);
      });
    } else {
      // 这种情况现在应该不会发生，因为我们总是生成默认行
      const emptyRow = document.createElement('tr');
      emptyRow.innerHTML = '<td colspan="9" style="padding: 20px; text-align: center; color: #666; font-style: italic;">Click "Add New Item" to add new voucher items</td>';
      tbody.appendChild(emptyRow);
    }
    
    table.appendChild(tbody);
    return table;
  }

  handleAddNewItem(event) {
    const button = event.target;
    const invoiceId = button.dataset.invoiceId; // 改为使用 invoice_id
    const table = button.previousElementSibling;
    const tbody = table.querySelector('tbody');
    
    this.log('添加新用户项目:', invoiceId);

    // 移除空行提示（如果存在）
    const emptyRow = tbody.querySelector('td[colspan="9"]');
    if (emptyRow) {
      emptyRow.parentElement.remove();
    }

    const newId = this.itemCounter.get(invoiceId) || 1;
    
    // 获取基础数据用于预填充新行
    const existingData = this.userInputTables.get(invoiceId) || [];
    const baseData = existingData.length > 0 ? existingData[0] : {};
    
    const newRowData = {
      id: newId,
      documentNo: baseData.documentNo || '',
      accountType: 'G/L Account', // 新增行默认为G/L Account
      accountNo: '',
      description: '',
      description2: '',
      amount: '',
      storeCode: baseData.storeCode || '',
      externalDocumentNo: baseData.externalDocumentNo || '',
      isSystemGenerated: false, // 用户添加的行
      rowType: 'normal'
    };

    const editRow = this.createEditRow(newRowData, invoiceId, true);
    tbody.appendChild(editRow);

    this.itemCounter.set(invoiceId, newId + 1);
    
    this.log('新用户项目行创建完成');
  }

  createEditRow(rowData, invoiceId, isNew) {
    const row = document.createElement('tr');
    row.style.background = '#f0f8ff';
    
    const fields = ['documentNo', 'accountType', 'accountNo', 'description', 'description2', 'amount', 'storeCode', 'externalDocumentNo'];
    
    fields.forEach(field => {
      const cell = document.createElement('td');
      cell.style.cssText = 'border: 1px solid #bdc3c7; padding: 8px;';
      
      const input = document.createElement('input');
      input.type = 'text';
      input.value = rowData[field] || '';
      input.style.cssText = 'width: 100%; border: 1px solid #ccc; padding: 4px; font-size: 15px;';
      
      cell.appendChild(input);
      row.appendChild(cell);
    });
    
    const actionCell = document.createElement('td');
    actionCell.style.cssText = 'border: 1px solid #bdc3c7; padding: 8px;';
    
    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-user-item-btn';
    saveBtn.textContent = 'Save';
    saveBtn.dataset.invoiceId = invoiceId; // 使用 invoice_id
    saveBtn.dataset.itemId = rowData.id;
    saveBtn.dataset.isNew = isNew;
    saveBtn.style.cssText = 'background: #4caf50; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px; margin-right: 5px;';
    
    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'cancel-user-item-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.dataset.invoiceId = invoiceId; // 使用 invoice_id
    cancelBtn.dataset.itemId = rowData.id;
    cancelBtn.style.cssText = 'background: #f44336; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px;';
    
    actionCell.appendChild(saveBtn);
    actionCell.appendChild(cancelBtn);
    row.appendChild(actionCell);
    
    return row;
  }

  handleSaveUserItem(event) {
    const button = event.target;
    const invoiceId = button.dataset.invoiceId; // 改为使用 invoice_id
    const itemId = parseInt(button.dataset.itemId);
    const isNew = button.dataset.isNew === 'true';
    const row = button.closest('tr');
    
    const cells = row.querySelectorAll('td:not(:last-child)');
    const fieldNames = ['documentNo', 'accountType', 'accountNo', 'description', 'description2', 'amount', 'storeCode', 'externalDocumentNo'];
    const rowData = { id: itemId };
    
    // 获取原始数据以保留只读字段的值
    const existingData = this.userInputTables.get(invoiceId) || [];
    const originalRowData = existingData.find(item => item.id === itemId);
    
    cells.forEach((cell, index) => {
      const fieldName = fieldNames[index];
      
      // 检查是否为只读字段
      const isReadOnlyField = originalRowData && originalRowData.isSystemGenerated && 
        (fieldName === 'documentNo' || fieldName === 'accountType' || 
         fieldName === 'amount' || fieldName === 'storeCode' || 
         fieldName === 'externalDocumentNo');
      
      if (isReadOnlyField) {
        // 只读字段保持原值
        rowData[fieldName] = originalRowData[fieldName];
      } else {
        // 可编辑字段从输入控件获取值
        const input = cell.querySelector('input');
        const select = cell.querySelector('select');
        if (select) {
          rowData[fieldName] = select.value;
        } else if (input) {
          rowData[fieldName] = input.value;
        } else {
          // 如果没有输入控件，说明是只读字段，直接取文本内容
          rowData[fieldName] = cell.textContent;
        }
      }
    });
    
    // 保留系统生成标记
    if (originalRowData) {
      rowData.isSystemGenerated = originalRowData.isSystemGenerated;
      rowData.rowType = originalRowData.rowType;
    } else {
      rowData.isSystemGenerated = false;
      rowData.rowType = 'normal';
    }
    
    if (isNew) {
      existingData.push(rowData);
    } else {
      const index = existingData.findIndex(item => item.id === itemId);
      if (index !== -1) {
        existingData[index] = rowData;
      }
    }
    
    this.userInputTables.set(invoiceId, existingData);
    
    const newRow = this.createUserDataRow(rowData, existingData.length - 1, invoiceId);
    row.parentNode.replaceChild(newRow, row);
    
    this.log('用户项目保存成功');
  }

  handleCancelUserItem(event) {
    const button = event.target;
    const isNew = button.dataset.isNew === 'true';
    const row = button.closest('tr');
    const tbody = row.parentNode;
    
    row.remove();
    
    if (isNew && tbody.children.length === 0) {
      const emptyRow = document.createElement('tr');
      emptyRow.innerHTML = '<td colspan="9" style="padding: 20px; text-align: center; color: #666; font-style: italic;">Click "Add New Item" to add new voucher items</td>';
      tbody.appendChild(emptyRow);
    }
    
    this.log('取消用户项目编辑');
  }

  createUserDataRow(rowData, index, invoiceId) {
    const row = document.createElement('tr');
    
    // 为系统生成的行设置特殊样式
    let backgroundColor = index % 2 === 0 ? '#f9f9f9' : 'white';
    if (rowData.isSystemGenerated) {
      // 税务行使用淡蓝色背景
      if (rowData.rowType === 'tax') {
        backgroundColor = '#e3f2fd';
      }
      // 供应商行使用淡绿色背景
      else if (rowData.rowType === 'vendor') {
        backgroundColor = '#e8f5e8';
      }
    }
    
    row.style.background = backgroundColor;
    
    const fields = ['documentNo', 'accountType', 'accountNo', 'description', 'description2', 'amount', 'storeCode', 'externalDocumentNo'];
    
    fields.forEach((field, fieldIndex) => {
      const cell = document.createElement('td');
      cell.style.cssText = 'border: 1px solid #bdc3c7; padding: 12px 15px; text-align: left; font-size: 15px;';
      
      let cellContent = rowData[field] || '';
      
      // 对于系统生成的行，某些字段显示特殊标记
      if (rowData.isSystemGenerated) {
        // Account Type 字段对系统生成的行显示为只读样式
        if (field === 'accountType') {
          cell.style.fontWeight = 'bold';
          cell.style.color = '#2c3e50';
        }
        // Amount 字段对系统生成的行显示为只读样式
        if (field === 'amount' && cellContent) {
          cell.style.fontWeight = 'bold';
          cell.style.color = '#27ae60';
        }
        // Store Code 和 External Document No. 对系统生成的行显示为只读样式
        if ((field === 'storeCode' || field === 'externalDocumentNo') && cellContent) {
          cell.style.color = '#7f8c8d';
        }
      }
      
      cell.textContent = cellContent;
      row.appendChild(cell);
    });
    
    const actionCell = document.createElement('td');
    actionCell.style.cssText = 'border: 1px solid #bdc3c7; padding: 12px 15px; text-align: left; font-size: 15px;';
    
    const editBtn = document.createElement('button');
    editBtn.className = 'edit-user-item-btn';
    editBtn.textContent = 'Edit';
    editBtn.dataset.invoiceId = invoiceId; // 使用 invoice_id
    editBtn.dataset.itemId = rowData.id;
    editBtn.style.cssText = 'background: #2196f3; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px; margin-right: 5px;';
    
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-user-item-btn';
    deleteBtn.textContent = 'Delete';
    deleteBtn.dataset.invoiceId = invoiceId; // 使用 invoice_id
    deleteBtn.dataset.itemId = rowData.id;
    
    // 系统生成的行限制删除功能
    if (rowData.isSystemGenerated) {
      deleteBtn.style.cssText = 'background: #bdc3c7; color: #7f8c8d; border: none; border-radius: 3px; padding: 4px 8px; cursor: not-allowed; font-size: 12px;';
      deleteBtn.disabled = true;
      deleteBtn.title = 'System generated rows cannot be deleted';
    } else {
      deleteBtn.style.cssText = 'background: #f44336; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px;';
    }
    
    actionCell.appendChild(editBtn);
    actionCell.appendChild(deleteBtn);
    row.appendChild(actionCell);
    
    return row;
  }

  handleDeleteUserItem(event) {
    const button = event.target;
    const voucherFilename = button.dataset.voucherFilename;
    const itemId = parseInt(button.dataset.itemId);
    const row = button.closest('tr');
    
    // 检查是否为系统生成的行
    const existingData = this.userInputTables.get(voucherFilename) || [];
    const itemToDelete = existingData.find(item => item.id === itemId);
    
    if (itemToDelete && itemToDelete.isSystemGenerated) {
      alert('System generated rows (tax/vendor rows) cannot be deleted, only edited.');
      return;
    }
    
    if (confirm('Are you sure you want to delete this item?')) {
      const updatedData = existingData.filter(item => item.id !== itemId);
      this.userInputTables.set(voucherFilename, updatedData);
      
      const tbody = row.parentNode;
      row.remove();
      
      // 重新计算行的背景色
      this.updateRowStyles(tbody, voucherFilename);
      
      this.log('用户项目删除成功');
    }
  }

  updateRowStyles(tbody, voucherFilename) {
    const rows = tbody.querySelectorAll('tr');
    const existingData = this.userInputTables.get(voucherFilename) || [];
    
    rows.forEach((row, index) => {
      const cells = row.querySelectorAll('td');
      if (cells.length === 0) return; // 跳过空行
      
      const rowData = existingData[index];
      if (!rowData) return;
      
      // 重新设置背景色
      let backgroundColor = index % 2 === 0 ? '#f9f9f9' : 'white';
      if (rowData.isSystemGenerated) {
        if (rowData.rowType === 'tax') {
          backgroundColor = '#e3f2fd';
        } else if (rowData.rowType === 'vendor') {
          backgroundColor = '#e8f5e8';
        }
      }
      row.style.background = backgroundColor;
    });
  }

  handleEditUserItem(event) {
    const button = event.target;
    const voucherFilename = button.dataset.voucherFilename;
    const itemId = parseInt(button.dataset.itemId);
    const row = button.closest('tr');
    
    this.makeRowEditable(row, voucherFilename, itemId);
  }

  makeRowEditable(row, voucherFilename, itemId) {
    const cells = row.querySelectorAll('td:not(:last-child)');
    const originalData = {};
    
    // 获取行数据以判断是否为系统生成的行
    const existingData = this.userInputTables.get(voucherFilename) || [];
    const rowData = existingData.find(item => item.id === itemId);
    const isSystemGenerated = rowData && rowData.isSystemGenerated;
    
    cells.forEach((cell, index) => {
      const fieldNames = ['documentNo', 'accountType', 'accountNo', 'description', 'description2', 'amount', 'storeCode', 'externalDocumentNo'];
      const fieldName = fieldNames[index];
      originalData[fieldName] = cell.textContent;
      
      // 对于系统生成的行，某些字段不允许编辑
      const isReadOnlyField = isSystemGenerated && 
        (fieldName === 'documentNo' || fieldName === 'accountType' || 
         fieldName === 'amount' || fieldName === 'storeCode' || 
         fieldName === 'externalDocumentNo');
      
      if (isReadOnlyField) {
        // 只读字段保持原样，但添加视觉提示
        cell.style.backgroundColor = '#f8f9fa';
        cell.style.color = '#6c757d';
        cell.style.fontStyle = 'italic';
        cell.title = 'This field is system generated and cannot be edited';
      } else {
        const input = document.createElement('input');
        input.type = 'text';
        input.value = cell.textContent;
        input.style.cssText = 'width: 100%; border: 1px solid #ccc; padding: 4px; font-size: 15px; box-sizing: border-box;';
        
        // 对于Account Type字段，如果是用户添加的行，提供下拉选择
        if (fieldName === 'accountType' && !isSystemGenerated) {
          const select = document.createElement('select');
          select.style.cssText = 'width: 100%; border: 1px solid #ccc; padding: 4px; font-size: 15px; box-sizing: border-box;';
          
          const options = [
            { value: 'G/L Account', text: 'G/L Account' },
            { value: 'Vendor', text: 'Vendor' }
          ];
          
          options.forEach(option => {
            const optionElement = document.createElement('option');
            optionElement.value = option.value;
            optionElement.textContent = option.text;
            if (option.value === cell.textContent) {
              optionElement.selected = true;
            }
            select.appendChild(optionElement);
          });
          
          cell.innerHTML = '';
          cell.appendChild(select);
        } else {
          cell.innerHTML = '';
          cell.appendChild(input);
        }
      }
    });
    
    const actionCell = row.querySelector('td:last-child');
    
    const saveBtn = document.createElement('button');
    saveBtn.className = 'save-user-item-btn';
    saveBtn.textContent = 'Save';
    saveBtn.dataset.voucherFilename = voucherFilename;
    saveBtn.dataset.itemId = itemId;
    saveBtn.style.cssText = 'background: #4caf50; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px; margin-right: 5px;';
    
    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'cancel-edit-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.dataset.voucherFilename = voucherFilename;
    cancelBtn.dataset.itemId = itemId;
    cancelBtn.style.cssText = 'background: #9e9e9e; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px;';
    
    actionCell.innerHTML = '';
    actionCell.appendChild(saveBtn);
    actionCell.appendChild(cancelBtn);
    
    row.dataset.originalData = JSON.stringify(originalData);
    row.dataset.isSystemGenerated = isSystemGenerated;
  }

  handleCancelEdit(event) {
    const button = event.target;
    const voucherFilename = button.dataset.voucherFilename;
    const itemId = parseInt(button.dataset.itemId);
    const row = button.closest('tr');
    
    const originalData = JSON.parse(row.dataset.originalData);
    this.restoreRowDisplay(row, originalData, voucherFilename, itemId);
    
    this.log('取消编辑用户项目');
  }

  restoreRowDisplay(row, data, voucherFilename, itemId) {
    const cells = row.querySelectorAll('td:not(:last-child)');
    const fieldNames = ['documentNo', 'accountType', 'accountNo', 'description', 'description2', 'amount', 'storeCode', 'externalDocumentNo'];
    
    // 获取行数据以判断是否为系统生成的行
    const existingData = this.userInputTables.get(voucherFilename) || [];
    const rowData = existingData.find(item => item.id === itemId);
    const isSystemGenerated = rowData && rowData.isSystemGenerated;
    
    cells.forEach((cell, index) => {
      const fieldName = fieldNames[index];
      cell.innerHTML = data[fieldName] || '';
      cell.style.cssText = 'border: 1px solid #bdc3c7; padding: 12px 15px; text-align: left; font-size: 15px;';
      
      // 重新应用系统生成行的特殊样式
      if (isSystemGenerated) {
        if (fieldName === 'accountType') {
          cell.style.fontWeight = 'bold';
          cell.style.color = '#2c3e50';
        }
        if (fieldName === 'amount' && cell.textContent) {
          cell.style.fontWeight = 'bold';
          cell.style.color = '#27ae60';
        }
        if ((fieldName === 'storeCode' || fieldName === 'externalDocumentNo') && cell.textContent) {
          cell.style.color = '#7f8c8d';
        }
      }
    });
    
    const actionCell = row.querySelector('td:last-child');
    
    const editBtn = document.createElement('button');
    editBtn.className = 'edit-user-item-btn';
    editBtn.textContent = 'Edit';
    editBtn.dataset.voucherFilename = voucherFilename;
    editBtn.dataset.itemId = itemId;
    editBtn.style.cssText = 'background: #2196f3; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px; margin-right: 5px;';
    
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'delete-user-item-btn';
    deleteBtn.textContent = 'Delete';
    deleteBtn.dataset.voucherFilename = voucherFilename;
    deleteBtn.dataset.itemId = itemId;
    
    // 恢复删除按钮的状态
    if (isSystemGenerated) {
      deleteBtn.style.cssText = 'background: #bdc3c7; color: #7f8c8d; border: none; border-radius: 3px; padding: 4px 8px; cursor: not-allowed; font-size: 12px;';
      deleteBtn.disabled = true;
      deleteBtn.title = 'System generated rows cannot be deleted';
    } else {
      deleteBtn.style.cssText = 'background: #f44336; color: white; border: none; border-radius: 3px; padding: 4px 8px; cursor: pointer; font-size: 12px;';
    }
    
    actionCell.innerHTML = '';
    actionCell.appendChild(editBtn);
    actionCell.appendChild(deleteBtn);
  }

  getUserInputData(voucherFilename) {
    return this.userInputTables.get(voucherFilename) || [];
  }

  exportAllUserInputData() {
    const allData = {};
    this.userInputTables.forEach((data, filename) => {
      allData[filename] = data;
    });
    return allData;
  }

  // 调试方法：显示当前所有表格的详细信息
  debugShowAllTablesData() {
    this.log('🔍 [DEBUG] ===== 显示所有用户输入表格数据 =====');
    
    if (this.userInputTables.size === 0) {
      this.log('📊 [DEBUG] 当前没有任何用户输入表格数据');
      return;
    }

    this.userInputTables.forEach((data, filename) => {
      this.log(`📊 [DEBUG] 表格: ${filename}`);
      this.log(`📊 [DEBUG] 总行数: ${data.length}`);
      
      data.forEach((row, index) => {
        this.log(`📊 [DEBUG] 第${index + 1}行:`, {
          id: row.id,
          rowType: row.rowType,
          isSystemGenerated: row.isSystemGenerated,
          accountType: row.accountType,
          description: row.description,
          amount: row.amount,
          documentNo: row.documentNo,
          storeCode: row.storeCode,
          externalDocumentNo: row.externalDocumentNo
        });
      });
      
      const systemRows = data.filter(r => r.isSystemGenerated);
      const userRows = data.filter(r => !r.isSystemGenerated);
      const taxRows = data.filter(r => r.rowType === 'tax');
      const vendorRows = data.filter(r => r.rowType === 'vendor');
      const normalRows = data.filter(r => r.rowType === 'normal');
      
      this.log(`📊 [DEBUG] 统计信息:`, {
        systemGenerated: systemRows.length,
        userAdded: userRows.length,
        taxRows: taxRows.length,
        vendorRows: vendorRows.length,
        normalRows: normalRows.length
      });
    });
    
    this.log('🔍 [DEBUG] ===== 数据显示完毕 =====');
  }

  // 调试方法：分析特定表格的供应商行和税务行
  debugAnalyzeRowTypes(voucherFilename) {
    this.log(`🔍 [DEBUG] ===== 分析表格行类型: ${voucherFilename} =====`);
    
    const data = this.userInputTables.get(voucherFilename);
    if (!data) {
      this.log('❌ [DEBUG] 表格不存在');
      return;
    }

    const taxRows = data.filter(r => r.rowType === 'tax');
    const vendorRows = data.filter(r => r.rowType === 'vendor');
    const normalRows = data.filter(r => r.rowType === 'normal');

    this.log('🏷️ [DEBUG] 税务行分析:', {
      count: taxRows.length,
      rows: taxRows.map(r => ({
        id: r.id,
        amount: r.amount,
        description: r.description,
        accountType: r.accountType
      }))
    });

    this.log('🏪 [DEBUG] 供应商行分析:', {
      count: vendorRows.length,
      rows: vendorRows.map(r => ({
        id: r.id,
        amount: r.amount,
        description: r.description,
        accountType: r.accountType
      }))
    });

    this.log('📝 [DEBUG] 普通行分析:', {
      count: normalRows.length,
      emptyRows: normalRows.filter(r => !r.amount).length,
      filledRows: normalRows.filter(r => r.amount).length
    });

    this.log('🔍 [DEBUG] ===== 分析完毕 =====');
  }

  // 调试方法：检查当前页面的所有数据源
  debugCheckDataSources() {
    this.log('🔍 [DEBUG] ===== 检查页面数据源 =====');
    
    // 检查分页系统的全局数据（主要数据源）
    this.log('📊 [DEBUG] window.allInvoices (分页系统):', {
      exists: !!window.allInvoices,
      isArray: Array.isArray(window.allInvoices),
      length: window.allInvoices ? window.allInvoices.length : 0,
      firstItemKeys: window.allInvoices && window.allInvoices[0] ? Object.keys(window.allInvoices[0]) : []
    });

    // 检查dataHandler数据
    this.log('📊 [DEBUG] window.dataHandler:', {
      exists: !!window.dataHandler,
      hasAllInvoices: !!(window.dataHandler && window.dataHandler.allInvoices),
      allInvoicesLength: window.dataHandler && window.dataHandler.allInvoices ? window.dataHandler.allInvoices.length : 0
    });

    // 检查旧系统数据（兼容性）
    this.log('📊 [DEBUG] window.allInvoicesData (旧系统):', {
      exists: !!window.allInvoicesData,
      isArray: Array.isArray(window.allInvoicesData),
      length: window.allInvoicesData ? window.allInvoicesData.length : 0,
      firstItemKeys: window.allInvoicesData && window.allInvoicesData[0] ? Object.keys(window.allInvoicesData[0]) : []
    });

    // 检查所有发票块
    const invoiceBlocks = document.querySelectorAll('.invoice-block');
    this.log('📊 [DEBUG] 发票块:', {
      count: invoiceBlocks.length
    });

    invoiceBlocks.forEach((block, index) => {
      const voucherFilename = this.getVoucherFilename(block);
      const dataElement = block.querySelector('[data-invoice-data]');
      
      this.log(`📊 [DEBUG] 发票块 ${index + 1}:`, {
        voucherFilename,
        hasDataElement: !!dataElement,
        hasUserInputContainer: !!block.querySelector('.user-input-container'),
        hasAccountingTable: !!block.querySelector('.accounting-table')
      });

      // 尝试获取这个块的数据
      const invoiceData = this.getInvoiceData(block);
      if (invoiceData) {
        this.log(`📊 [DEBUG] 发票块 ${index + 1} 数据:`, {
          hasLlmStorecodeV2: !!invoiceData.llm_storecode_response_v2,
          hasLlmStorecodeByUser: !!invoiceData.llm_storecode_response_by_user,
          llmV2Type: typeof invoiceData.llm_storecode_response_v2,
          llmByUserType: typeof invoiceData.llm_storecode_response_by_user
        });
      }
    });

    this.log('🔍 [DEBUG] ===== 数据源检查完毕 =====');
  }
}

window.userInputManager = new UserInputManager();

document.addEventListener('DOMContentLoaded', function() {
  window.userInputManager.init();
});

const observer = new MutationObserver(function(mutations) {
  mutations.forEach(function(mutation) {
    if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
      // 滑动开关现在是在渲染时直接生成的，无需额外添加
      console.log('🔧 检测到DOM变化，滑动开关已随内容渲染');
    }
  });
});

observer.observe(document.body, {
  childList: true,
  subtree: true
});

console.log('🔧 用户输入管理器加载完成');
