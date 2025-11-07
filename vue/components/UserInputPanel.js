import { h, ref, computed, onMounted, onBeforeUnmount } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { useUserInputTables } from '../composables/useUserInputTables.js';

// Mirror ACCOUNTING_DROPDOWN_OPTIONS from mapping (keep minimal duplication to avoid extra import coupling)
const ACCOUNTING_DROPDOWN_OPTIONS = [
  '',
  '[419100]-[Deposit]',
  '[445660]-[VAT deductible on purchase]',
  '[445664]-[VAT deductible]',
  '[468700]-[TRADE RECEIVABLES]',
  '[480000]-[Prepayment]',
  '[481000]-[Amortize expense]',
  '[485000]-[Accrued rent]',
  '[600000]-[Exclude]',
  '[606110]-[Electricity]',
  '[606111]-[Water]',
  '[613200]-[Local rent]',
  '[614000]-[Service fee (rental expenses)]',
  '[615200]-[property maintenance]',
  '[615500]-[Repair and other maintenance expenses]',
  '[621100]-[Cleaning]',
  '[623000]-[publicity and marketing expenses]',
  '[626100]-[Telephone expenses]',
  '[627500]-[Bank charge]',
  '[635800]-[other taxes]',
  '[707100]-[Sales Discount]'
];

export default {
  name: 'UserInputPanel',
  props: { invoice: { type: Object, required: true } },
  setup(props) {
    const { getRows, initFromInvoice, addRow, editRow, saveRow, deleteRow, cancelEdit, saveCustomText } = useUserInputTables();
    const invoiceId = computed(()=> props.invoice.invoice_id);

    initFromInvoice(props.invoice); // lazy + idempotent

    function forceRebuildIfMatch(e) {
      try {
        const id = props.invoice.invoice_id;
        if (!id) return;
        const detail = e && e.detail;
        if (detail && detail.invoice_id && detail.invoice_id !== id) return;
        // 强制重建（保留 custom 行）
        initFromInvoice(props.invoice, { force: true });
        console.log('[USER_INPUT_ACCOUNT][force-rebuild]', e.type, detail);
      } catch(err) { console.warn('[USER_INPUT_ACCOUNT][force-rebuild-error]', err); }
    }

    onMounted(()=> {
      try { window.addEventListener('accounting-rows-updated', forceRebuildIfMatch); } catch {}
      try { window.addEventListener('invoice-refresh-done', forceRebuildIfMatch); } catch {}
    });
    onBeforeUnmount(()=>{
      try { window.removeEventListener('accounting-rows-updated', forceRebuildIfMatch); } catch {}
      try { window.removeEventListener('invoice-refresh-done', forceRebuildIfMatch); } catch {}
    });

    function onAdd() { addRow(invoiceId.value); }
  function startEdit(row) { editRow(invoiceId.value, row.id); }
  function onDelete(row) { deleteRow(invoiceId.value, row.id); }
    function onSave(row) {
      saveRow(invoiceId.value, row.id, {
        documentNo: row.documentNo,
        accountType: row.accountType,
        accountNo: row.accountNo,
        description: row.description,
        description2: row.description2,
        amount: row.amount,
        storeCode: row.storeCode,
        externalDocumentNo: row.externalDocumentNo
      });
    }
    function onCancel(row) { cancelEdit(invoiceId.value, row.id, { isNew: row.isSystemGenerated === false && row.amount === '' }); }
    const saving = ref(false); const toast = ref(false);
    async function onSaveCustom() {
      if (saving.value) return;
      saving.value = true;
      try {
        await saveCustomText(props.invoice);
        toast.value = true;
        setTimeout(()=> toast.value=false, 1500);
      } catch(e) { console.warn('[CUSTOMTEXT_SAVE] failed', e); }
      finally { saving.value = false; }
    }

    return () => {
      const rows = getRows(invoiceId.value);
      return h('div', { class:'user-input-panel', style:'margin-top:10px;background:#FAFAFA;border:1px solid #FAFAFA;border-radius:6px;padding:12px;' }, [
        h('div', { style:'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;' }, [
          h('span', { style:'font-size:13px;font-weight:600;color:#333;' }, 'User Input Table'),
          h('div', { style:'display:flex;gap:8px;align-items:center;' }, [
            h('button', { onClick:onAdd, style:'background:#4CAF50;color:#fff;border:none;padding:6px 12px;border-radius:4px;font-size:12px;cursor:pointer;' }, 'Add New Item'),
            h('button', { disabled:saving.value, onClick:onSaveCustom, style:`background:#B2F2BB;color:#065f2b;border:none;padding:6px 12px;border-radius:4px;font-size:12px;${saving.value?'opacity:.6;cursor:not-allowed;':'cursor:pointer;'}` }, saving.value? 'Saving...' : 'Save Custom Output'),
            toast.value && h('span', { style:'background:rgba(0,0,0,0.75);color:#fff;padding:4px 8px;border-radius:4px;font-size:11px;' }, 'Custom Text Saved')
          ])
        ]),
        h('table', { style:'border-collapse:collapse;width:100%;font-size:12px;' }, [
          h('thead', {}, [
            h('tr', {}, ['Document No.','Account Type','Account No.','Description','Description2','Amount','Store Code','External Document No.','Operations'].map(t => h('th', { style:'background:#34495e;color:#fff;padding:8px;border:1px solid #bdc3c7;text-align:left;white-space:nowrap;' }, t)))
          ]),
          h('tbody', {}, rows.map(row => {
            const editing = row.__editing === true;
            const baseStyle = 'border:1px solid #bdc3c7;padding:6px;vertical-align:top;';
            const trStyle = (
              row.rowType==='vendor' ? 'background:#e8f7ff;' : (
              row.rowType==='tax' ? 'background:#fff9e6;' : (row.rowType==='item' ? 'background:#fdfdfd;' : ''))
            );
            const lockAccountType = true; // Account Type remains locked for all rows
            // New rule: vendor row Account No. editable (text input); tax locked; item/custom use dropdown
            const lockAccountNo = row.rowType==='tax';
            return h('tr', { key:row.id, style:trStyle }, [
              // Document No.
              h('td', { style:baseStyle }, row.documentNo || ''),
              // Account Type (locked)
              h('td', { style:baseStyle }, row.accountType),
              // Account No. (vendor: free text when editing; item/custom: dropdown; tax: locked display)
              (function(){
                if (!editing) return h('td', { style:baseStyle }, row.accountNo || '');
                if (row.rowType === 'vendor') {
                  return h('td', { style:baseStyle }, [
                    h('input', {
                      value: row.accountNo || '',
                      placeholder: 'Vendor Account No.',
                      onInput: e => { row.accountNo = e.target.value.trim(); },
                      style:'width:100%;padding:4px;font-size:12px;'
                    })
                  ]);
                }
                if (row.rowType === 'item' || row.rowType === 'custom') {
                  return h('td', { style:baseStyle }, [
                    h('select', {
                      value: row.accountNo ? (ACCOUNTING_DROPDOWN_OPTIONS.find(o=>o.includes(row.accountNo)) || '') : '',
                      onChange: e => {
                        const full = e.target.value;
                        const match = full.match(/\[(\d{3,})\]/);
                        row.accountNo = match? match[1]:'';
                      },
                      style:'width:100%;padding:4px;font-size:12px;'
                    }, ACCOUNTING_DROPDOWN_OPTIONS.map(o=> h('option', { value:o }, o===''?'Select...':o)))
                  ]);
                }
                // tax row
                return h('td', { style:baseStyle }, row.accountNo || '');
              })(),
              // Description
              editing ? h('td', { style:baseStyle }, [ h('textarea', { rows:3, value:row.description || '', onInput:e=> row.description = e.target.value, style:'width:100%;font-size:12px;padding:4px;resize:vertical;' }) ]) : h('td', { style:baseStyle }, row.description || ''),
              // Description2
              editing ? h('td', { style:baseStyle }, [ h('textarea', { rows:2, value:row.description2 || '', onInput:e=> row.description2 = e.target.value, style:'width:100%;font-size:12px;padding:4px;resize:vertical;' }) ]) : h('td', { style:baseStyle }, row.description2 || ''),
              // Amount (editable for all rows per rule D)
              editing ? h('td', { style:baseStyle }, [ h('input', { value:row.amount, onInput:e=> row.amount = e.target.value, style:'width:100%;padding:4px;font-size:12px;' }) ]) : h('td', { style:baseStyle }, row.amount || ''),
              // Store Code (read-only even in edit mode for now)
              h('td', { style:baseStyle }, row.storeCode || ''),
              // External Document No.
              h('td', { style:baseStyle }, row.externalDocumentNo || ''),
              // Operations
              h('td', { style:baseStyle + 'white-space:nowrap;' }, [
                editing ? h('button', { onClick:()=>onSave(row), style:'background:#4CAF50;color:#fff;border:none;padding:4px 8px;border-radius:3px;margin-right:4px;cursor:pointer;' }, 'Save')
                        : h('button', { onClick:()=>startEdit(row), style:'background:#2196f3;color:#fff;border:none;padding:4px 8px;border-radius:3px;margin-right:4px;cursor:pointer;' }, 'Edit'),
                editing ? h('button', { onClick:()=>onCancel(row), style:'background:#9e9e9e;color:#fff;border:none;padding:4px 8px;border-radius:3px;margin-right:4px;cursor:pointer;' }, 'Cancel')
                        : ((row.rowType==='item' || row.rowType==='custom') ? h('button', { onClick:()=>onDelete(row), style:'background:#f44336;color:#fff;border:none;padding:4px 8px;border-radius:3px;cursor:pointer;' }, 'Delete') : null)
              ])
            ]);
          }))
        ])
      ]);
    };
  }
};
