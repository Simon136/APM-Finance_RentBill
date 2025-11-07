// InvoiceList component - minimal Phase 1 rendering
import { h } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import PdfViewer from './PdfViewer.js';
import StoreCodePanel from './StoreCodePanel.js';
import AccountingMappingTable from './AccountingMappingTable.js';
import UserInputPanel from './UserInputPanel.js';
import InvoiceMetaBar from './InvoiceMetaBar.js';

export default {
  name: 'InvoiceList',
  props: { invoices: { type: Array, required: true } },
  setup(props) {
    
    // 格式化时间戳
    function formatTimestamp(timestamp) {
      if (!timestamp) return 'N/A';
      try {
        const date = new Date(timestamp);
        return date.toISOString().slice(0, 19).replace('T', ' ');
      } catch {
        return timestamp;
      }
    }
    
    // 生成Deleted状态的摘要信息
    function generateDeletedSummary(inv) {
  const filename = inv.voucher_filename || inv.original_filename || inv.invoice_id;
  const uploaded = formatTimestamp(inv.uploaded_at || inv.created_at);
  const processed = formatTimestamp(inv.processed_at || inv.updated_at);
  const status = (inv.status === 'Purged' || inv.status === 'purged') ? 'Purged' : 'Deleted';
  const fullPath = inv.original_filename || `[${filename}]`;

  return `${filename}, uploaded(${uploaded}), processed(${processed}), ${status}, [${fullPath}]`;
    }
    
    return () => h('div', { class: 'vue-proofread-wrapper' },
      props.invoices.map(inv => {
        // 检查是否为Deleted或Purged状态
        const isDeletedOrPurged = (inv.status === 'Deleted' || inv.status === 'deleted' || inv.status === 'Purged' || inv.status === 'purged');

        if (isDeletedOrPurged) {
          // Deleted或Purged状态：只显示一行摘要信息
          return h('div', { key: inv.invoice_id, class: 'vue-invoice-card deleted-invoice' }, [
            h('div', { class: 'deleted-summary-line' }, generateDeletedSummary(inv))
          ]);
        } else {
          // 正常状态：显示完整的PDF + 数据表
          return h('div', { key: inv.invoice_id, class: 'vue-invoice-card' }, [
            h('div', { class: 'pdf-pane' }, [
              h('div', { class: 'pdf-header', style: 'margin-bottom:6px;' }, [
                h('div', { class: 'pdf-title', style: 'font-weight:600;font-size:13px;word-break:break-all;' }, inv.original_filename || inv.invoice_id)
              ]),
              h('div', { class: 'pdf-frame' }, [
                // 默认显示大小 110%
                h(PdfViewer, { invoice: inv, scale: 1.1, fitSinglePageHeight: true })
              ])
            ]),
            h('div', { class: 'tables-pane' }, [
              h(InvoiceMetaBar, { invoice: inv, onUpdated: updated => Object.assign(inv, updated), onUserInputModeChanged: (active)=> { /* react if needed */ }, onEditModeChanged: (val)=> { /* legacy bridging */ } }),
              inv.__userInputPageActive
                ? h(UserInputPanel, { invoice: inv })
                : [
                    h(StoreCodePanel, { invoice: inv, onUpdated: updated => Object.assign(inv, updated) }),
                    h(AccountingMappingTable, { invoice: inv, onUpdated: updated => Object.assign(inv, updated), onRowsUpdated: rows => { /* hook */ } })
                  ]
            ])
          ]);
        }
      })
    );
  }
};
