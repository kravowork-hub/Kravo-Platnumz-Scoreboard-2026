import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { AuthProvider } from './AuthContext';
import { ErrorBoundary } from './ErrorBoundary';

const isEmbeddedIframe = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

if (isEmbeddedIframe) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
} else {
  // Register PWA service worker with auto-update on top-level windows
  registerSW({
    immediate: true,
    onNeedRefresh() {
      console.log('[PWA] New content available, updating...');
    },
    onOfflineReady() {
      console.log('[PWA] Kravo Platnumz Scoreboard is offline ready.');
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AuthProvider>
      <App />
    </AuthProvider>
  </ErrorBoundary>
);
