/**
 * 凭证页面筛选栏组件 - 包含状态筛选
 */

const { h, ref, computed } = Vue;

export default {
  name: 'VoucherFiltersBar',
  props: {
    invoices: {
      type: Array,
      required: true
    },
    selectedStatus: {
      type: String,
      default: 'all'
    }
  },
  emits: ['statusChange'],

  setup(props, { emit }) {
    // 状态分类函数
    const classifyInvoice = (inv) => {
      const hasItemlist = !!inv.llm_itemlist_accounting_mapping_response_by_user;
      const hasStore = !!inv.llm_storecode_response_by_user;
      const hasCustomText = !!inv.llm_customtext_by_user;
      const deleted = (inv.status === 'Deleted' || inv.status === 'deleted');
      const purged = (inv.status === 'Purged' || inv.status === 'purged');
      const duplicated = !!inv.duplicated_file;
      const duplicatedStatus = (inv.status === 'duplicated_file');
      
      if (deleted || purged || duplicated || duplicatedStatus) return 'delete';
      if ((hasItemlist && hasStore) || hasCustomText) return 'confirm';
      if (!hasItemlist && !hasStore) return 'wait-confirm';
      return 'wait-confirm';
    };

    // 状态标签
    const statusLabels = {
      all: 'ALL',
      confirm: 'Done Confirm',
      delete: 'Duplicated Or Deleted',
      'wait-confirm': 'To be Confirmed'
    };

    // 统计各状态数量
    const statusCounts = computed(() => {
      const counts = { 
        all: props.invoices.length, 
        confirm: 0, 
        delete: 0, 
        'wait-confirm': 0 
      };
      
      for (const inv of props.invoices) {
        const status = classifyInvoice(inv);
        if (counts[status] != null) {
          counts[status]++;
        }
      }
      
      return counts;
    });

    // 生成筛选按钮
    const createStatusButton = (status, idSuffix) => {
      const isActive = props.selectedStatus === status;
      
      return h('button', {
        class: `status-filter-btn${isActive ? ' active' : ''}`,
        'data-status': status,
        id: `statusBtn${idSuffix}`,
        onClick: () => emit('statusChange', status)
      }, [
        h('span', { class: 'status-text' }, statusLabels[status]),
        h('span', { 
          class: 'status-count', 
          id: `count${idSuffix}` 
        }, `(${statusCounts.value[status] || 0})`)
      ]);
    };

    return () => h('div', { 
      class: 'voucher-filters-container',
      style: `
        margin-bottom: 20px; 
        padding: 15px; 
        background: #f8f9fa; 
        border-radius: 8px; 
        border: 1px solid #e9ecef;
      `
    }, [
      // 添加样式标签
      h('style', {}, `
        .status-filter-btn {
          display: flex !important;
          align-items: center !important;
          gap: 6px !important;
          padding: 6px 16px !important;
          background: #e9ecef !important;
          color: #495057 !important;
          border: 1px solid #ced4da !important;
          border-radius: 6px !important;
          font-size: 14px !important;
          transition: all 0.2s ease !important;
          cursor: pointer !important;
          outline: none !important;
          white-space: nowrap !important;
        }
        
        .status-filter-btn:hover:not(.active) {
          background: #cbe6f5 !important;
          color: #217093 !important;
        }
        
        .status-filter-btn.active {
          background: #217093 !important;
          color: #fff !important;
          font-weight: 600 !important;
          box-shadow: 0 2px 8px rgba(33,112,147,0.15) !important;
        }
        
        .status-text {
          font-weight: inherit !important;
        }
        
        .status-count {
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          min-width: 20px !important;
          height: 20px !important;
          padding: 0 4px !important;
          border-radius: 10px !important;
          background: rgba(255,255,255,0.2) !important;
          color: inherit !important;
          font-size: 12px !important;
          font-weight: 600 !important;
        }
        
        .status-filter-btn.active .status-count {
          background: rgba(255,255,255,0.25) !important;
        }
      `),
      
      h('div', {
        style: 'display: flex; align-items: center; gap: 10px; flex-wrap: wrap;'
      }, [
        h('span', {
          style: 'font-weight: 500; color: #495057; margin-right: 10px;'
        }, '筛选状态:'),
        h('div', {
          class: 'status-filter-group',
          style: 'display: flex; gap: 8px; flex-wrap: wrap;'
        }, [
          createStatusButton('all', 'All'),
          createStatusButton('confirm', 'Confirm'),
          createStatusButton('delete', 'Delete'),
          createStatusButton('wait-confirm', 'WaitConfirm')
        ])
      ])
    ]);
  }
};