import { createRoot } from 'react-dom/client';
import { AppProvider } from '@shared/app-context';
import '@shared/theme/theme.css';
import './popup.css';
import { PopupApp } from './PopupApp';

createRoot(document.getElementById('root')!).render(
  <AppProvider>
    <PopupApp />
  </AppProvider>,
);
