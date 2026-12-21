import { createRoot } from 'react-dom/client';
import { LiquiThemeProvider, defaultGlassTheme } from '@liqui-design/glass';
import App from './App.tsx';
import { NotchApp } from './windows/NotchApp.tsx';
import './index.css';

const params = new URLSearchParams(window.location.search);
const isNotchWindow = params.get('window') === 'notch';

createRoot(document.getElementById('root')!).render(
  <LiquiThemeProvider
    theme={{
      glass: {
        ...defaultGlassTheme,
        frost: 0.08,
        refractionScale: 1.35,
        dispersion: 0.05,
      },
    }}
  >
    {isNotchWindow ? <NotchApp /> : <App />}
  </LiquiThemeProvider>
);
