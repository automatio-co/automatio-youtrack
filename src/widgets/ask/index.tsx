import {ControlsHeight, ControlsHeightContext} from '@jetbrains/ring-ui-built/components/global/controls-height';
import '@jetbrains/ring-ui-built/components/style.css';
import {createRoot} from 'react-dom/client';
import {Ask} from './ask';
import './ask.css';

const host = await YTApp.register();

createRoot(document.getElementById('root')!).render(
  <ControlsHeightContext.Provider value={ControlsHeight.S}>
    <Ask host={host}/>
  </ControlsHeightContext.Provider>
);
