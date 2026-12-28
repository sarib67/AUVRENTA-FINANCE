import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerChunkRecoveryHandlers } from './utils/chunkRecovery';
import { registerGlobalErrorTracking } from './utils/errorTracking';
import { dispatchGmpQuotaExceeded, isMapsQuotaErrorMessage } from './utils/gmpHelpers';

(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  dispatchGmpQuotaExceeded();
};
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (isMapsQuotaErrorMessage(msg)) {
    dispatchGmpQuotaExceeded();
  }
};

registerChunkRecoveryHandlers();
registerGlobalErrorTracking();

createRoot(document.getElementById('root')!).render(<App />);


