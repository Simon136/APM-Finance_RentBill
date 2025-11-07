import { ref, onMounted, onBeforeUnmount } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';

// Extended: autoStart flag controls whether timer auto starts on mount.
// If existingSeconds > 0 treat as confirmed from start and never tick further.
export function useConfirmTimer(existingSeconds = 0, autoStart = true) {
  const seconds = ref(existingSeconds || 0);
  const confirmed = ref(existingSeconds > 0);
  let handle = null;

  function start() {
    if (confirmed.value || handle) return;
    handle = setInterval(() => { seconds.value += 1; }, 1000);
  }
  function pause() {
    if (handle) { 
      clearInterval(handle); 
      handle = null; 
    }
  }
  function resume() {
    if (confirmed.value || handle) return;
    handle = setInterval(() => { seconds.value += 1; }, 1000);
  }
  function stopAndConfirm() {
    if (confirmed.value) return seconds.value;
    confirmed.value = true;
    if (handle) { clearInterval(handle); handle = null; }
    return seconds.value;
  }
  function cancel() {
    if (handle) { clearInterval(handle); handle = null; }
  }

  onMounted(() => { if (autoStart && !confirmed.value) start(); });
  onBeforeUnmount(cancel);

  return { seconds, confirmed, start, pause, resume, stopAndConfirm };
}
