import { h, computed } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';

export default {
  name: 'StatusFiltersBar',
  props: { invoices: { type: Array, required: true }, selected: { type: String, required: true } },
  emits: ['change'],
  setup(props, { emit }) {
    const labels = { all:'ALL', confirm:'Done Confirm', delete:'Duplicated Or Deleted', 'wait-confirm':'To be Confirmed' };
    function classify(inv) {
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
    }
    const counts = computed(()=>{
      const c={ all: props.invoices.length, confirm:0, delete:0, 'wait-confirm':0 };
      for (const inv of props.invoices) { const s=classify(inv); if (c[s]!=null) c[s]++; }
      return c;
    });
    function btn(status, idSuffix) {
      const active = props.selected===status;
      return h('button', { class:'status-filter-btn'+(active?' active':''), 'data-status':status, id:'statusBtn'+idSuffix, onClick:()=>emit('change', status) }, [
        h('span', { class:'status-text' }, labels[status]),
        h('span', { class:'status-count', id:'count'+idSuffix }, `(${counts.value[status]||0})`)
      ]);
    }
    return () => h('div', { class:'status-filters-bar', id:'statusFiltersBar' }, [
      h('div', { class:'status-filters-container' }, [
        h('div', { class:'status-filter-group' }, [
          btn('all','All'),
          btn('confirm','Confirm'),
          btn('delete','Delete'),
          btn('wait-confirm','WaitConfirm')
        ])
      ])
    ]);
  }
};
