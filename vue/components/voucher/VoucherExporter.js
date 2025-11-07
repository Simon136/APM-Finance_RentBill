/**
 * CSV导出组件
 */
import { escapeHtml } from '../../utils/voucher-utils.js';

// Vue不需要导入，因为它是全局可用的

export default {
  name: 'VoucherExporter',
  
  setup() {
    const exportToCSV = (includeAllColumns = false) => {
      const mainDiv = document.getElementById('main');
      const tables = mainDiv.querySelectorAll('table');
      
      if (!tables.length) {
        alert('No tables to export.');
        return;
      }

      // Always start with headers before all data rows to avoid missing headers in large exports
      const csvRows = [];
      let headerCellsLocal = null;
      let headersLocal = null;

      // Force re-capture headers from first valid table
      let headersCaptured = false;
      
      tables.forEach((table, tableIndex) => {
        // 隐藏列列表
        const hiddenColumns = includeAllColumns ? [] : [
          'Item Index',
          'Source File Name',
          'Item Name',
          'Accounting Item Name',
          'Keyword Match Analysis',
          'Semantic Definition',
          'Semantic Match Analysis',
          'Original OCR text line',
          'InvoiceItemName',
          'InvoiceItemDescription',
          // CN地区新增列默认在标准导出中隐藏，在Export ALL中显示
          'Description_CN',
          'Description_EN'
        ];

        // Try to capture headers from first valid table with header row
        if (!headersCaptured) {
          const headerRows = table.querySelectorAll('thead tr');
          for (let i = 0; i < headerRows.length; i++) {
            const thCells = headerRows[i].querySelectorAll('th');
            if (thCells.length > 5) { // Reasonable header row length
              headerCellsLocal = Array.from(thCells);
              headersLocal = headerCellsLocal
                .map(th => {
                  // 克隆元素以避免修改原始DOM
                  const clone = th.cloneNode(true);
                  // 移除所有按钮元素
                  const buttons = clone.querySelectorAll('button');
                  buttons.forEach(btn => btn.remove());
                  return clone.textContent.trim();
                })
                .filter(header => !hiddenColumns.includes(header));
              if (headersLocal.length > 5 || includeAllColumns) { // Valid header count
                csvRows.push(headersLocal);
                headersCaptured = true;
                break;
              }
            }
          }
        }
        
        if (tableIndex === 0) {
          headerCellsLocal = Array.from(table.querySelectorAll('thead tr:last-child th'));
          headersLocal = headerCellsLocal
            .map(th => {
              // 克隆元素以避免修改原始DOM
              const clone = th.cloneNode(true);
              // 移除所有按钮元素
              const buttons = clone.querySelectorAll('button');
              buttons.forEach(btn => btn.remove());
              return clone.textContent.trim();
            })
            .filter(header => !hiddenColumns.includes(header));
          csvRows.push(headersLocal);
        }

        const rows = table.querySelectorAll('tbody tr');
        rows.forEach(tr => {
          // Skip summary row (first row in tbody with colspan or grey background)
          // Skip zero tax lines (red crossed out rows)
          if (tr.querySelector('td[colspan]') || 
              tr.style.background.includes('#f0f0f0') ||
              tr.classList.contains('zero-tax-line')) {
            return;
          }
          
          const cells = Array.from(tr.querySelectorAll('td'));
          // Always process the row, filter by header name
          const filteredCells = cells.filter((_, index) => {
            if (headerCellsLocal[index]) {
              // 克隆元素以避免修改原始DOM
              const clone = headerCellsLocal[index].cloneNode(true);
              // 移除所有按钮元素
              const buttons = clone.querySelectorAll('button');
              buttons.forEach(btn => btn.remove());
              const header = clone.textContent.trim();
              return !hiddenColumns.includes(header);
            }
            return false;
          });
          
          csvRows.push(filteredCells.map(td => {
            let text = td.textContent.replace(/"/g, '""').trim();
            if (/[",\n]/.test(text)) text = `"${text}"`;
            return text;
          }));
        });
      });
      
      // Final check for duplicate headers
      if (csvRows.length > 1 && csvRows[0].join(',') === csvRows[1].join(',')) {
        csvRows.shift();
      }
      
      // 使用 UTF-16LE 编码来确保 Excel 正确显示法语等特殊字符
      const csvContent = csvRows.map(row => row.join(',')).join('\r\n');
      const blob = new Blob(['\uFEFF' + csvContent], { 
        type: 'text/csv;charset=utf-16le' 
      });
      
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      
      // Get region_country and year_month from URL
      const urlParams = new URLSearchParams(window.location.search);
      const region = urlParams.get('region_country') || 'region';
      const year = urlParams.get('year_month') || 'year';
      const suffix = includeAllColumns ? '_ALL' : '';
      a.download = `voucher_${region}_${year}${suffix}.csv`;
      
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    };

    // 标准导出（过滤隐藏列）
    const exportStandardCSV = () => exportToCSV(false);
    
    // 导出所有列
    const exportAllCSV = () => exportToCSV(true);

    return {
      exportToCSV,
      exportStandardCSV,
      exportAllCSV
    };
  },

  template: `
    <div>
      <button 
        @click="exportStandardCSV"
        class="csv-btn"
        id="export-csv-btn"
      >
        Export CSV
      </button>
      <button 
        @click="exportAllCSV"
        class="csv-btn"
        id="export-all-btn"
        style="margin-left: 10px;"
      >
        Export CSV with all columns
      </button>
    </div>
  `
};