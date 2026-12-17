function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'));
}

const BLOCKED_CTRL_KEYS = new Set(['r', 'p', 's', 'u', 'j', 'h', 'g', '+', '=', '-', '_', '0']);
const BLOCKED_FN_KEYS = new Set(['F3', 'F5', 'F7']);

/**
 * Locks down browser-only behaviors (reload, zoom, view-source, context menu,
 * accidental text highlight, and ghost-dragging) so Tauri WebView2 behaves like
 * a native Windows desktop application.
 */
export function installNativeDesktopGuards(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  document.addEventListener('contextmenu', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  document.addEventListener('dragstart', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
      }
    },
    { passive: false }
  );

  window.addEventListener(
    'keydown',
    (e) => {
      const key = e.key;
      const lower = key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      if (BLOCKED_FN_KEYS.has(key)) {
        e.preventDefault();
        return;
      }

      if (e.altKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        e.preventDefault();
        return;
      }

      if (ctrlOrMeta && BLOCKED_CTRL_KEYS.has(lower)) {
        e.preventDefault();
        return;
      }

      if (ctrlOrMeta && lower === 'a' && !isEditableTarget(e.target)) {
        e.preventDefault();
        return;
      }

      const isProd = Boolean((import.meta as { env?: { PROD?: boolean } }).env?.PROD);
      if (isProd) {
        if (key === 'F12' || (ctrlOrMeta && e.shiftKey && (lower === 'i' || lower === 'j' || lower === 'c'))) {
          e.preventDefault();
        }
      }
    },
    { capture: true }
  );
}
