import '@testing-library/jest-dom/vitest';
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', {
    value: webcrypto,
    configurable: true,
  });
}

const memStore = new Map<string, string>();
const memoryStorage: Storage = {
  get length() {
    return memStore.size;
  },
  clear: () => memStore.clear(),
  getItem: (k: string) => memStore.get(k) ?? null,
  key: (i: number) => Array.from(memStore.keys())[i] ?? null,
  removeItem: (k: string) => {
    memStore.delete(k);
  },
  setItem: (k: string, v: string) => {
    memStore.set(k, String(v));
  },
};

Object.defineProperty(globalThis, 'localStorage', {
  value: memoryStorage,
  configurable: true,
});
Object.defineProperty(window, 'localStorage', {
  value: memoryStorage,
  configurable: true,
});
