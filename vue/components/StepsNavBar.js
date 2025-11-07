// Vue component: StepsNavBar
// Replaces legacy static topbar navigation with reactive hash-based navigation
// Integrates region / year selectors and user display / logout.

export const StepsNavBar = {
  name: 'StepsNavBar',
  setup() {
    const { ref, reactive, watch, onMounted, h } = Vue;
    const currentHash = ref(window.location.hash || '#/upload');
    function parsePath(hh) {
      const raw = (hh || '').replace(/^#/, '');
      const path = raw.split('?')[0] || '/upload';
      return path.startsWith('/') ? path : '/' + path;
    }
    const routePath = ref(parsePath(currentHash.value));
    function handleHashChange() {
      currentHash.value = window.location.hash || '#/upload';
      routePath.value = parsePath(currentHash.value);
    }
    window.addEventListener('hashchange', handleHashChange);

    // Options (could later be fetched dynamically)
    const regionOptions = ['HK','MO','AU','FR','CN','UK','BE','IT','AE','CH','ES','DE','LU','SG','CA','US','MY','MC','X.v1'];
    const yearOptions = ['202506','202507','202508','202509','202510','202511','202512'];

    // Link mapping
    const steps = [
      { id: 'nav-upload', path: '/upload', label: 'Upload Invoice', number: 1 },
      { id: 'nav-proof', path: '/proof', label: 'Proof Read', number: 2 },
      { id: 'nav-voucher', path: '/voucher', label: 'Download Voucher', number: 3 }
    ];

    // Access global store if present
    let store;
    try {
      // Dynamically import only if module loaded already (store script included earlier in page)
      store = window.__appStateProxy || null;
    } catch(_) {}

    // Mirror filters from URL / store fallback
    const params = new URLSearchParams(window.location.search);
    const region = ref(params.get('region_country') || (store?.filters.region) || 'HK');
    const yearMonth = ref(params.get('year_month') || (store?.filters.yearMonth) || yearOptions[0]);

    function updateUrlQuery() {
      const p = new URLSearchParams(window.location.search);
      p.set('region_country', region.value);
      p.set('year_month', yearMonth.value);
      const newQs = '?' + p.toString();
      if (window.location.search !== newQs) {
        history.replaceState({}, '', newQs + window.location.hash);
      }
    }

    function syncStore(forceReload = true) {
      if (window.setRegionYear) {
        window.setRegionYear(region.value, yearMonth.value);
        if (forceReload && window.loadInvoices) {
          window.loadInvoices(true);
        }
      }
    }

    watch(region, () => { updateUrlQuery(); syncStore(true); });
    watch(yearMonth, () => { updateUrlQuery(); syncStore(true); });

    // Also emit a global event when region/year changes so legacy code can react without direct DOM coupling
    watch(region, () => {
      try { window.dispatchEvent(new CustomEvent('region-year-changed', { detail: { region: region.value, yearMonth: yearMonth.value } })); } catch(_) {}
    });
    watch(yearMonth, () => {
      try { window.dispatchEvent(new CustomEvent('region-year-changed', { detail: { region: region.value, yearMonth: yearMonth.value } })); } catch(_) {}
    });

    function navigate(step) {
      // Cross-page mapping: each step corresponds to a physical HTML shell (current architecture not single-SPA yet)
      const pageFiles = { '/upload':'upload.html', '/proof':'proofread.html', '/voucher':'check.voucher.html' };
      const targetPath = step.path || '/upload';
      const targetFile = pageFiles[targetPath] || 'upload.html';
      const currentFile = (window.location.pathname.split('/').pop() || '').toLowerCase();
      const targetFileLower = targetFile.toLowerCase();
      // Preserve existing query parameters (region_country, year_month, others) when jumping pages
      const params = new URLSearchParams(window.location.search);
      const qs = params.toString();
      const targetHash = '#' + targetPath; // e.g. #/upload
      if (currentFile !== targetFileLower) {
        // Perform full page navigation to the other HTML shell
        const queryPart = qs ? ('?' + qs) : '';
        window.location.href = targetFile + queryPart + targetHash;
        return;
      }
      // Same page: just update hash for in-page routing
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }

    function isActive(step) { return routePath.value === step.path; }

    const userName = ref('加载中...');
    function refreshUser() {
      try {
        if (window.ssoAuth) {
          const display = window.ssoAuth.getUserDisplayName();
            if (display && display !== userName.value) {
              userName.value = display;
              try { window.dispatchEvent(new CustomEvent('user-profile-updated', { detail: { displayName: display } })); } catch(_){}
            }
          // 主动触发异步 profile 加载（如果还没加载）
          if (!window.ssoAuth.userProfile) {
            window.ssoAuth.loadUserProfile && window.ssoAuth.loadUserProfile().catch(()=>{});
          }
        }
      } catch(_){ }
    }

    function logout() {
      if (confirm('确定要注销登录吗？')) {
        try { window.ssoAuth && window.ssoAuth.logout(); } catch(e){ console.error(e); }
      }
    }

    onMounted(() => {
      refreshUser();
      window.addEventListener('auth-ready', refreshUser);
      window.addEventListener('user-profile-updated', (e) => {
        const d = e && e.detail && e.detail.displayName;
        if (d && d !== userName.value) userName.value = d;
      });
    });

    // Expose some of the state globally for debugging (optional)
    window.__stepsNavState = { region, yearMonth, routePath };

    return () => {
      return h('nav', { class: 'topbar' }, [
        h('div', { class: 'steps-flow' },
          steps.map((s, idx) => [
            h('div', { class: 'step-item', key: s.id }, [
              h('a', {
                id: s.id,
                class: ['step-link', isActive(s) ? 'active' : ''].join(' '),
                href: 'javascript:void(0)',
                onClick: () => navigate(s)
              }, [
                h('span', { class: 'step-number' }, String(s.number)),
                s.label
              ])
            ]),
            idx < steps.length -1 ? h('div', { class: 'step-arrow' }) : null
          ]).flat()
        ),
        h('div', { class: 'topbar-filters-center' }, [
          h('div', { class: 'topbar-filter-group' }, [
            h('select', {
              id: 'region_country',
              value: region.value,
              onChange: e => { region.value = e.target.value; }
            }, regionOptions.map(r => h('option', { value: r }, r)))
          ]),
          h('div', { class: 'topbar-filter-group' }, [
            h('select', {
              id: 'year_month',
              value: yearMonth.value,
              onChange: e => { yearMonth.value = e.target.value; }
            }, yearOptions.map(y => h('option', { value: y }, y)))
          ])
        ]),
        h('div', { class: 'topbar-filters-right' }, [
          h('div', { class: 'topbar-filter-group' }, [
            // Placeholder for keyword selector mount (existing ID retained)
            h('div', { id: 'keywordSelector', class: 'keyword-selector-container' })
          ]),
          h('div', { class: 'topbar-filter-group' }, [
            h('button', {
              id: 'user-btn',
              style: 'padding:8px 16px;background:#3498db;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:14px;min-width:80px;',
              onClick: logout
            }, userName.value)
          ])
        ])
      ]);
    };
  }
};

// Provide a convenience mount helper
export function mountStepsNavBar(selector = '#steps-nav-mount') {
  const app = Vue.createApp(StepsNavBar);
  app.mount(selector);
  // Notify legacy scripts that the nav (and its selects) are mounted
  try { window.dispatchEvent(new Event('steps-nav-mounted')); } catch(_) {}
  return app;
}
