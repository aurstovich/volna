import '@fontsource-variable/inter/index.css';
import '@renderer/styles/index.css';
import './mobile.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const container = document.getElementById('root');
if (!container) throw new Error('Root element not found');

createRoot(container).render(<App />);
