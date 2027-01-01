// Must stay first: runtime APIs for SketchUp 2022's Chromium 88 (see polyfills.ts).
import './polyfills';
// 0.8.45: tokens first, components last (see components.css).
import './tokens.css';
import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';
import './components.css';
import {startTextZoom} from './textZoom';
startTextZoom();
createRoot(document.getElementById('root')!).render(<App/>);
