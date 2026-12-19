import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { NotchApp } from './windows/NotchApp.tsx';
import './index.css';

const params = new URLSearchParams(window.location.search);
const isNotchWindow = params.get('window') === 'notch';

createRoot(document.getElementById('root')!).render(
  isNotchWindow ? <NotchApp /> : <App />
);
