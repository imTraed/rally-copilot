/* Modo claro u oscuro. Se carga antes que los estilos para que la app no parpadee al abrir. */
(() => {
  const KEY = 'rally-mode', MODES = ['auto', 'light', 'dark'];
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  let mode = 'auto', dark = null;
  try { mode = localStorage.getItem(KEY) || 'auto'; } catch (_) {}
  if (!MODES.includes(mode)) mode = 'auto';

  // En el APK manda el sistema Android: no todos los WebView informan bien de su modo.
  const systemDark = () => window.AndroidRally?.systemDark ? AndroidRally.systemDark() : Boolean(media?.matches);

  const theme = window.rallyMode = {
    get mode() { return mode; },
    get dark() { return dark; },
    set(next) {
      if (!MODES.includes(next)) return;
      mode = next;
      try { localStorage.setItem(KEY, mode); } catch (_) {}
      window.AndroidRally?.saveMode?.(mode);
      theme.refresh();
    },
    refresh() {
      const next = mode === 'auto' ? systemDark() : mode === 'dark';
      if (next === dark) return;
      dark = next;
      document.documentElement.dataset.mode = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#17191e' : '#f7f8f3');
      window.dispatchEvent(new Event('rallymode'));
    }
  };
  media?.addEventListener?.('change', theme.refresh);
  theme.refresh();
})();
