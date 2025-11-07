// Simple hash-based router (enhanced v2 - 20250929)
// Supports:
// 1) Vue component object (has setup/data/template) -> createApp & mount
// 2) Legacy factory function returning string / HTMLElement
// Defensive against previously cached old code paths that called comp() blindly.

const routeDefs = {
  '/upload': () => import('../components/steps/UploadStep.js'),
  '/proof': () => import('../components/steps/ProofStep.js'),
  '/voucher': () => import('../components/steps/VoucherStep.js')
};

let currentComponent = null; // reference to last loaded module export
let currentVueApp = null;    // active Vue application instance (if any)
let mountEl = null;
let cache = new Map();

function parseHash() {
  const h = window.location.hash || '';
  const parts = h.replace(/^#/, '').split('?');
  const path = parts[0] || '/upload';
  return path.startsWith('/') ? path : '/' + path;
}

async function render() {
  if (!mountEl) return;
  const path = parseHash();
  const loader = routeDefs[path] || routeDefs['/upload'];
  try {
    mountEl.innerHTML = '<div style="padding:20px;font-family:Arial;color:#666;">Loading ' + path + '...</div>';
    let mod = cache.get(path);
    if (!mod) {
      mod = await loader();
      cache.set(path, mod);
    }
  const exported = mod && (mod.default || mod); // tolerate modules exporting directly
    // If it's a Vue component options object (heuristic)
    const isVueComponent = !!(exported && typeof exported === 'object' && (
      typeof exported.setup === 'function' || exported.data || exported.template
    ));
    // Clean previous Vue app if any
    if (currentVueApp) {
      try { currentVueApp.unmount(); } catch(_) {}
      currentVueApp = null;
    }
    if (isVueComponent && window.Vue) {
      mountEl.innerHTML = '';
      currentVueApp = window.Vue.createApp(exported);
      currentVueApp.mount(mountEl);
      currentComponent = exported;
    } else if (typeof exported === 'function') {
      // Legacy factory
      let out = null;
      try { out = exported(); } catch (factoryErr) {
        console.error('[Router] factory function threw error', factoryErr);
        mountEl.innerHTML = '<pre style="color:#c00;">Route factory error: '+ (factoryErr.message||factoryErr) +'</pre>';
        return;
      }
      if (typeof out === 'string') {
        mountEl.innerHTML = out;
      } else if (out instanceof HTMLElement) {
        mountEl.innerHTML = '';
        mountEl.appendChild(out);
      } else {
        mountEl.innerHTML = '<pre style="color:#c00;">Invalid component output for ' + path + '</pre>';
      }
      currentComponent = exported;
    } else {
      mountEl.innerHTML = '<div style="color:#c00;padding:12px;">Route component for '+path+' not recognized.</div>';
    }
  } catch (e) {
    console.error('[Router] failed to load route', path, e);
    mountEl.innerHTML = '<div style="padding:20px;color:#c00;">Route load error: ' + (e && e.message ? e.message : e) + '</div>';
  }
}

export function initSimpleRouter(el) {
  mountEl = el;
  window.addEventListener('hashchange', render);
  render();
}

export function navigate(path) {
  if (!path.startsWith('#')) path = '#' + path;
  if (window.location.hash === path) return; // already there
  window.location.hash = path;
}
