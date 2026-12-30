import type { VyroAPI } from './shared/types';

declare global {
  interface Window {
    vyro: VyroAPI;
  }
}

export {};
