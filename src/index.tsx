import { createRoot } from 'react-dom/client';
import { loadViewerConfig } from './config/viewerConfig';
import './styles/globals.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element not found');
}

const root = createRoot(container);

/**
 * Config must resolve before the app module is even evaluated.
 *
 * AppContext reads the tenant list and map theme at module scope, so a static
 * `import App from './App'` would run getViewerConfig() at import time —
 * before this file's body executes — and throw before anything rendered. The
 * dynamic import defers that evaluation until the config is in place.
 */
loadViewerConfig()
  .then(async () => {
    // A saved session is signed for its own publisher: select it before
    // AppContext reads the tenant and AuthProvider checks the session.
    const { authService } = await import('./services/authService');
    authService.restoreSessionTenant();

    // Back from Google or the SMT login: finish signing in before the app
    // (and AuthProvider's session check) renders.
    const { finishRedirectSignIn } = await import('./services/authService/redirectSignIn');
    const session = await finishRedirectSignIn();
    if (session) {
      authService.storeSession(session);
      window.history.replaceState(null, '', window.location.pathname + '#/');
    }

    // Deep-link parameters (offer, lat, lon, zoom) in the page's own query
    // move into the hash route's, where the pages look for them.
    const { moveDeepLinkParamsToRoute } = await import('./deepLink/deepLink');
    moveDeepLinkParamsToRoute();

    const { default: App } = await import('./App');
    root.render(<App />);
  })
  .catch((error: unknown) => {
    console.error('[viewer] failed to load configuration', error);
    root.render(
      <div style={{ padding: '2rem', fontFamily: 'sans-serif' }}>
        <h1>Configuration error</h1>
        <p>
          Could not load <code>config.json</code> (or <code>config.example.json</code>).
          Copy <code>public/config.example.json</code> to <code>public/config.json</code>
          and adjust it for your environment.
        </p>
      </div>,
    );
  });
