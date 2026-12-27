import type { GitPulseBridge } from '../preload/index.js';

declare global {
  interface Window {
    gitpulse: GitPulseBridge;
  }
}
