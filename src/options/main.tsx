import { createRoot } from 'react-dom/client';
import { AppProvider } from '@shared/app-context';
import '@shared/theme/theme.css';
import './options.css';
import { OptionsApp } from './OptionsApp';

createRoot(document.getElementById('root')!).render(
  <AppProvider>
    <OptionsApp />
  </AppProvider>,
);
