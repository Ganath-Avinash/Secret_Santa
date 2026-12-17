import type { WeatherId, WeatherParams } from '../contracts/weather';

/** Colors are "r g b" channel strings. Sky values keep >= 4.5:1 against the text colour chosen by index.tsx. */
export const PRESETS: Readonly<Record<WeatherId, Readonly<WeatherParams>>> = {
  clear: {
    id: 'clear', snowDensity: 0, wind: 0.05, visibility: 1,
    skyTop: '169 216 245', skyBottom: '227 243 252',
    night: 0, aurora: 0, lightning: 0, sun: 1, capHeight: 0.1,
  },
  flurry: {
    id: 'flurry', snowDensity: 0.2, wind: 0.15, visibility: 0.95,
    skyTop: '176 214 240', skyBottom: '226 240 250',
    night: 0, aurora: 0, lightning: 0, sun: 0.5, capHeight: 0.25,
  },
  snowfall: {
    id: 'snowfall', snowDensity: 0.5, wind: 0.15, visibility: 0.85,
    skyTop: '169 205 232', skyBottom: '222 236 247',
    night: 0, aurora: 0, lightning: 0, sun: 0.2, capHeight: 0.5,
  },
  blizzard: {
    id: 'blizzard', snowDensity: 1, wind: 0.9, visibility: 0.3,
    skyTop: '190 202 214', skyBottom: '226 232 238',
    night: 0, aurora: 0, lightning: 0, sun: 0, capHeight: 1,
  },
  thundersnow: {
    id: 'thundersnow', snowDensity: 0.8, wind: 0.5, visibility: 0.5,
    skyTop: '38 44 70', skyBottom: '84 94 122',
    night: 0.6, aurora: 0, lightning: 0.6, sun: 0, capHeight: 0.7,
  },
  aurora: {
    id: 'aurora', snowDensity: 0.15, wind: 0.05, visibility: 0.9,
    skyTop: '11 19 48', skyBottom: '27 43 94',
    night: 1, aurora: 1, lightning: 0, sun: 0, capHeight: 0.5,
  },
  sunrise: {
    id: 'sunrise', snowDensity: 0.1, wind: 0.05, visibility: 1,
    skyTop: '236 170 190', skyBottom: '255 214 150',
    night: 0.1, aurora: 0, lightning: 0, sun: 0.7, capHeight: 0.3,
  },
};

export const getPreset = (id: WeatherId): WeatherParams => ({ ...PRESETS[id] });
