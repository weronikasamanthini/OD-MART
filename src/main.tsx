import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { LanguageProvider } from './context/LanguageContext.tsx';
import { initUpdateService } from './services/updateService';
import { isOfflineStandaloneMode } from './utils/offlineMode';

// Initialize Service Worker & PWA Update Orchestrator only in online web/PWA builds
if (!isOfflineStandaloneMode()) {
  initUpdateService();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </StrictMode>,
);

