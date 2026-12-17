/** STUB (Phase 0). Phase 1 owns this folder and replaces the implementation. Keep the exports. */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { WeatherApi, WeatherParams } from '../contracts/weather';

const STATIC: WeatherParams = {
  id: 'snowfall', snowDensity: 0.5, wind: 0.15, visibility: 0.85,
  skyTop: '169 216 245', skyBottom: '227 243 252',
  night: 0, aurora: 0, lightning: 0, sun: 0.2, capHeight: 0.4,
};

const noop = () => {};
const api: WeatherApi = {
  current: STATIC, target: 'snowfall', auto: false, paused: false, secondsToNext: 0,
  setWeather: noop, setAuto: noop, setPaused: noop,
};
const Ctx = createContext<WeatherApi>(api);

export function WeatherProvider({ children }: { children: ReactNode }) {
  const value = useMemo(() => api, []);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useWeather = (): WeatherApi => useContext(Ctx);
/** Read inside requestAnimationFrame, never triggers React renders. */
export const getParams = (): WeatherParams => STATIC;
