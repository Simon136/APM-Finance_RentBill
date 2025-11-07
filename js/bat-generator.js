// Restored minimal BatGenerator (legacy feature) after cleanup.
// Provides validation, script generation, and download support.
class BatGenerator {
  validateInvoiceData(data) {
    if (!Array.isArray(data)) return { valid: false, error: 'Data is not an array', invalidEntries: [], validEntries: 0, totalEntries: 0 };
    const invalid = [];
    const validRows = [];
    for (const row of data) {
      // Expect fields: original_filename / voucher_filename (adjust if schema differs)
      const original = row.original_filename || row.source_filename || row.voucher_filename;
      const target = row.voucher_filename || row.rename_to;
      if (!original || !target) {
        invalid.push(row);
      } else {
        validRows.push({ original, target });
      }
    }
    return {
      valid: true,
      error: null,
      invalidEntries: invalid,
      validEntries: validRows.length,
      totalEntries: data.length,
      rows: validRows
    };
  }

  generateBatScript(data, options = {}) {
    const { valid, error, rows } = this.validateInvoiceData(data);
    if (!valid) throw new Error(error || 'Validation failed');
    if (!rows.length) return '';
    const lines = [];
    lines.push('@echo off');
    lines.push('setlocal enabledelayedexpansion');
    if (options.addTimestamp) {
      lines.push('echo Script start: %date% %time%');
    }
    if (options.includeBackup) {
      lines.push('if not exist backup mkdir backup');
    }
    lines.push('echo Renaming files...');
    rows.forEach(r => {
      const safeOrig = r.original.replace(/"/g, '');
      const safeTarget = r.target.replace(/"/g, '');
      const backupCmd = options.includeBackup ? `copy "${safeOrig}" "backup\\${safeOrig}" >nul 2>&1` : 'rem no-backup';
      lines.push(backupCmd);
      lines.push(`ren "${safeOrig}" "${safeTarget}"`);
    });
    if (options.logFile) {
      lines.push('echo Completed at %date% %time%');
    }
    lines.push('echo Done.');
    lines.push('endlocal');
    return lines.join('\r\n');
  }

  downloadBatFile(content, filename = 'rename_invoices.bat') {
    const blob = new Blob([content], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 0);
  }
}

// Expose globally for existing code path
window.BatGenerator = BatGenerator;

// Generic error helper restored
window.showError = function(msg){
  console.error('[UploadError]', msg);
  try {
    const status = document.getElementById('status');
    if (status) { status.textContent = msg; status.style.color = '#c0392b'; }
  } catch(_){}
  if (window.ElementPlus && window.ElementPlus.ElMessage) {
    try { window.ElementPlus.ElMessage.error(msg); } catch(_){}
  }
};
