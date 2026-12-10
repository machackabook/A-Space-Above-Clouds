import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { TetheredAdbProvider } from './utils/tetheredAdbContext';

createRoot(document.getElementById('root')!).render(
  <TetheredAdbProvider>
    <App />
  </TetheredAdbProvider>
);
