// Vue component definition (Options API style object for router auto-detection)
export default {
  name: 'UploadStep',
  setup() {
  const { ref, computed } = window.Vue;
    const API_URL = `${window.ENV_CONFIG.getApiBaseUrl()}/invoices`;

    function getRegionYear() {
      const nav = window.__stepsNavState;
      const params = new URLSearchParams(window.location.search);
      return {
        region: nav?.region?.value || params.get('region_country') || 'HK',
        year: nav?.yearMonth?.value || params.get('year_month') || '202507'
      };
    }

    const uploadBtnText = computed(() => {
      const { region, year } = getRegionYear();
      return `Upload Invoices into ${region}/${year}`;
    });

    // Upload state
    const files = ref([]);
    const uploading = ref(false);
    const progress = ref([]); // [{msg,color}]
  // Legacy UI used a single status line + per-file list; we keep minimal state
  const statusMessage = ref('');
  const statusColor = ref('#555');
    const successCount = ref(0);
    const errorCount = ref(0);

    function setFileStatus(idx, msg, color='#888') {
      progress.value[idx] = { msg, color };
    }
    function handleFileChange(e) {
      files.value = Array.from(e.target.files || []);
    }

    async function handleUpload(e) {
      e.preventDefault();
      if (!files.value.length) { statusMessage.value='Please select at least one PDF file.'; statusColor.value='#e74c3c'; return; }
      const bad = files.value.find(f => f.type !== 'application/pdf');
      if (bad) { statusMessage.value='Only PDF files are allowed. Invalid file: ' + bad.name; statusColor.value='#e74c3c'; return; }
      uploading.value = true;
      progress.value = [];
      successCount.value = 0;
      errorCount.value = 0;
      statusMessage.value = `Uploading ${files.value.length} file(s)...`;
      statusColor.value = '#888';
      const { region, year } = getRegionYear();
      for (let i=0;i<files.value.length;i++) {
        const file = files.value[i];
        setFileStatus(i, `[${file.name}] Requesting upload URL...`);
        try {
          const presignRes = await window.ssoAuth.apiCall(`${window.ENV_CONFIG.getApiBaseUrl()}/s3/upload-url`, {
            method: 'POST',
            headers: { 'Content-Type':'application/json' },
            body: JSON.stringify({ region_country: region, year_month: year, filename: file.name, contentType: file.type })
          });
          if (!presignRes.ok) throw new Error('Failed to get upload URL: '+presignRes.status);
          const { url } = await presignRes.json();
          setFileStatus(i, `[${file.name}] Uploading to S3...`);
          const putRes = await fetch(url, { method:'PUT', headers:{ 'Content-Type': file.type }, body: file });
            if (!putRes.ok) throw new Error('S3 upload failed: '+putRes.status);
          setFileStatus(i, `[${file.name}] Upload successful!`, '#27ae60');
          successCount.value++;
        } catch(err) {
          let msg = `[${file.name}] Error: ${err.message || err}`;
          if (err instanceof TypeError && err.message === 'Failed to fetch') msg += ' (Network/CORS?)';
          setFileStatus(i, msg, '#e74c3c');
          errorCount.value++;
        }
      }
      if (successCount.value) { statusMessage.value = `Uploaded ${successCount.value} of ${files.value.length} file(s) successfully.`; statusColor.value='#27ae60'; }
      else { statusMessage.value='No files uploaded.'; statusColor.value='#e74c3c'; }
      uploading.value = false;
      loadFirstPage();
    }

    // Pagination + table state
  const tableLoading = ref(false);
  const tableStatus = ref('');
  const batchCount = ref(0); // number of batches already loaded
    const items = ref([]);
    const lastKey = ref(null);
    const allLoaded = ref(false);
    const sortKey = ref(null);
    const sortDir = ref('asc');
    const backgroundLoading = ref(false);

    function sortedItems() {
      let list = items.value.slice();
      if (!sortKey.value) return list;
      const key = sortKey.value; const dir = sortDir.value;
      list.sort((a,b) => {
        const val = (obj,k) => {
          switch(k){
            case 'original_filename': return (obj.original_filename || obj.file_key_s3 || '').toLowerCase();
            case 'voucher_filename': return (obj.voucher_filename || '').toLowerCase();
            case 'uploaded_at': return obj.uploaded_at || '';
            case 'processed_at': return obj.processed_at || '';
            case 'status': return (obj.status || '').toLowerCase();
            default: return '';
          }
        };
        const va = val(a,key), vb = val(b,key);
        if (va<vb) return dir==='asc'? -1:1;
        if (va>vb) return dir==='asc'? 1:-1;
        return 0;
      });
      return list;
    }

    function cycleSort(k) {
      if (sortKey.value === k) {
        sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
      } else {
        sortKey.value = k; sortDir.value = 'asc';
      }
    }

    async function fetchPage(pageSize=10, useLastKey=null) {
      const { region, year } = getRegionYear();
      const params = new URLSearchParams();
      params.append('region_country', region);
      params.append('year_month', year);
      params.append('pageSize', pageSize.toString());
      if (useLastKey) params.append('lastKey', useLastKey);
      const url = `${API_URL}?${params.toString()}`;
      const res = await window.ssoAuth.apiCall(url, { method:'GET', mode:'cors' });
      if (!res.ok) throw new Error('HTTP '+res.status);
      const data = await res.json();
      return { items: data.items || [], lastKey: data.lastKey || null };
    }

    async function loadFirstPage() {
      tableLoading.value = true;
      tableStatus.value = 'Loading...';
      items.value = []; lastKey.value = null; allLoaded.value = false; batchCount.value = 0;
      try {
        const first = await fetchPage(5, null);
        items.value = first.items;
        lastKey.value = first.lastKey;
        allLoaded.value = !first.lastKey;
        batchCount.value = 1; // first batch loaded
        if (allLoaded.value) {
          tableStatus.value = `Loaded ${items.value.length} invoices (complete)`;
        } else {
          tableStatus.value = `Loaded ${items.value.length} invoices (batch ${batchCount.value + 1} loading...)`;
        }
        if (!allLoaded.value) backgroundLoad();
      } catch(e) {
        tableStatus.value = 'Error: '+ (e.message || e);
      } finally {
        tableLoading.value = false;
      }
    }

    async function backgroundLoad() {
      if (backgroundLoading.value || allLoaded.value) return;
      backgroundLoading.value = true;
      try {
        while (lastKey.value && !allLoaded.value) {
          const page = await fetchPage(20, lastKey.value);
          if (page.items.length) {
            items.value = items.value.concat(page.items);
          }
          lastKey.value = page.lastKey;
          allLoaded.value = !page.lastKey;
          batchCount.value += 1; // another batch finished loading
          if (allLoaded.value) {
            tableStatus.value = `Loaded ${items.value.length} invoices (complete)`;
          } else {
            tableStatus.value = `Loaded ${items.value.length} invoices (batch ${batchCount.value + 1} loading...)`;
          }
        }
      } catch(e) {
        // Background load error not surfaced to status line to preserve legacy wording minimalism
      } finally {
        backgroundLoading.value = false;
      }
    }

    // React to region/year change -> reload
    window.addEventListener('region-year-changed', () => { loadFirstPage(); });

    // Initial load
    setTimeout(() => loadFirstPage(), 50);

    function handleDownloadBat() {
      try {
        if (!items.value.length) { alert('No invoice data loaded. Please wait for the table to load first.'); return; }
        if (!window.BatGenerator) { alert('BatGenerator not available'); return; }
        const batGenerator = new window.BatGenerator();
        const data = items.value.slice();
        const validation = batGenerator.validateInvoiceData(data);
        if (!validation.valid) { alert(`Cannot generate rename script: ${validation.error}`); return; }
        if (validation.invalidEntries.length > 0) {
          const msg = `Warning: ${validation.invalidEntries.length} entries will be skipped due to missing data.\nValid entries: ${validation.validEntries}/${validation.totalEntries}\n\nDo you want to continue?`;
          if (!confirm(msg)) return;
        }
        const options = { includeBackup: true, addTimestamp: true, logFile: true };
        const batContent = batGenerator.generateBatScript(data, options);
        if (batContent) {
          const { region, year } = getRegionYear();
          const timestamp = new Date().toISOString().slice(0,10).replace(/-/g,'');
          const filename = `rename_invoices_${region}_${year}_${timestamp}.bat`;
          batGenerator.downloadBatFile(batContent, filename);
          const btn = document.getElementById('download-bat-btn');
          if (btn) {
            const original = btn.textContent;
            btn.textContent = `Downloaded! (${validation.validEntries} files)`;
            setTimeout(()=>{ btn.textContent = original; }, 3000);
          }
        }
      } catch(e) {
        console.error('[UploadStep] BAT generation error', e);
        alert('Error generating rename script: '+ (e.message||e));
      }
    }

    return {
      uploadBtnText, files, uploading, progress, successCount, errorCount,
      statusMessage, statusColor,
      handleFileChange, handleUpload, handleDownloadBat,
      sortedItems, sortKey, sortDir, cycleSort,
      tableLoading, tableStatus, allLoaded, batchCount
    };
  },
  template: `
  <div style="padding:20px;font-family:Arial;">
    <form id="pdf-upload-form" @submit="handleUpload" style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
      <input id="pdf-file" type="file" multiple accept="application/pdf" @change="handleFileChange" style="font-size:1em;" />
      <button id="upload-btn" type="submit" :disabled="uploading" style="padding:6px 18px;background:#217093;color:#fff;border:none;border-radius:5px;font-weight:600;cursor:pointer;">{{ uploadBtnText }}</button>
      <button id="download-bat-btn" type="button" @click="handleDownloadBat" style="padding:6px 18px;background:#27ae60;color:#fff;border:none;border-radius:5px;font-weight:600;cursor:pointer;">Download Rename Script</button>
      <span id="upload-status" :style="'margin-left:16px;font-size:0.98em;color:'+statusColor">{{ statusMessage }}</span>
      <ul id="upload-status-list" style="margin-left:16px;font-size:0.98em;list-style:disc;padding-left:20px;">
        <li v-for="(p,i) in progress" :key="i" :style="'color:'+p.color">{{ p.msg }}</li>
      </ul>
    </form>
    <div id="status" :class="tableLoading ? 'loading' : ''" style="margin-top:14px;font-size:0.95em;">{{ tableStatus }}</div>
    <div style="margin-top:12px;">
      <div v-if="tableLoading" class="loading">Loading...</div>
  <table class="invoice-table" v-if="!tableLoading && sortedItems().length">
        <thead>
          <tr>
            <th>Index</th>
            <th class="sortable" :class="sortKey==='original_filename' ? 'sorted-'+sortDir : ''" data-sort="original_filename" @click="cycleSort('original_filename')">Original File Name</th>
            <th class="sortable" :class="sortKey==='voucher_filename' ? 'sorted-'+sortDir : ''" data-sort="voucher_filename" @click="cycleSort('voucher_filename')">Voucher File Name</th>
            <th class="sortable" :class="sortKey==='uploaded_at' ? 'sorted-'+sortDir : ''" data-sort="uploaded_at" @click="cycleSort('uploaded_at')">Uploaded Time</th>
            <th class="sortable" :class="sortKey==='processed_at' ? 'sorted-'+sortDir : ''" data-sort="processed_at" @click="cycleSort('processed_at')">Processed At</th>
            <th class="sortable" :class="sortKey==='status' ? 'sorted-'+sortDir : ''" data-sort="status" @click="cycleSort('status')">Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in sortedItems()" :key="idx">
            <td>{{ idx + 1 }}</td>
            <td>{{ row.original_filename || row.file_key_s3 || '' }}</td>
            <td>{{ row.voucher_filename || '' }}</td>
            <td>{{ (row.uploaded_at || '').slice(0,16) }}</td>
            <td>{{ (row.processed_at || '').slice(0,16) }}</td>
            <td>{{ row.status || '' }}</td>
          </tr>
        </tbody>
      </table>
      <div v-if="!tableLoading && !sortedItems().length">No invoices found.</div>
    </div>
  </div>
  `
};
