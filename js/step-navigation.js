// Transitional step navigation restoration + future SPA redirection helper
(function(){
  function restoreLinks(){
    if(!window.ENV_CONFIG){ return console.warn('[step-navigation] ENV_CONFIG missing'); }
    const keep = ['region_country','year_month','debug'];
    const src = new URLSearchParams(window.location.search);
    const filtered = new URLSearchParams();
    keep.forEach(k=>{ if(src.has(k)) filtered.set(k, src.get(k)); });
    const q = filtered.toString();
    const qs = q ? ('?'+q) : '';
    function set(id, key){
      const el = document.getElementById(id);
      if(!el) return;
      const target = window.ENV_CONFIG.getRedirectUri(key) + qs;
      el.setAttribute('href', target);
    }
    set('nav-upload','upload');
    set('nav-proof','proofread');
    set('nav-voucher','voucher');
    const active = document.querySelector('.step-link.active');
    if(active){ active.addEventListener('click', e=>{ e.preventDefault(); }); }
  }
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded', restoreLinks);
  } else { restoreLinks(); }
})();
