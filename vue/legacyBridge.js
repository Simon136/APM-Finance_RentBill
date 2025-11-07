// Legacy bridge: keep old globals in sync while Vue takes over rendering area
// Phase 1 keeps minimal no-op functions to avoid breaking existing scripts referencing them.

window.legacyBridge = {
  syncInvoices(list) {
    window.allInvoices = list;
  },
  // Placeholders for old code calls
  addActionButtonListeners: () => {},
  renderInvoiceBlock: () => '',
};
