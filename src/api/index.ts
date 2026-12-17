import type { SantaApi } from './contract';

let instance: Promise<SantaApi> | null = null;

/** Picks the implementation from VITE_API_MODE ("mock" by default, "http" for the deployed stack). */
export function getApi(): Promise<SantaApi> {
  instance ??=
    import.meta.env.VITE_API_MODE === 'http'
      ? import('./http').then((m) => m.createHttpApi())
      : import('./mock').then((m) => m.createMockApi());
  return instance;
}

export type { SantaApi } from './contract';
