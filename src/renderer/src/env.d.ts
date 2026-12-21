/// <reference types="vite/client" />
import type { VolnaApi } from '@shared/types';

declare global {
  interface Window {
    volna: VolnaApi;
  }
}

export {};
