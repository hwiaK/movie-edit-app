import type { MoaApi } from '../main/preload';
declare global {
  interface Window {
    moa: MoaApi;
  }
}
export {};
