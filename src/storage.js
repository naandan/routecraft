import { defaults } from './nginx.js';

export const KEY = 'routecraft.v1';

export const create = (over = {}) => ({ ...defaults(), ...over, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) });

/** Data lama atau rusak tetap aman: field yang hilang diisi nilai default. */
export function parse(raw) {
  try {
    const s = JSON.parse(raw);
    const configs = s.configs.filter((c) => c && c.id).map((c) => ({ ...defaults(), ...c }));
    if (!configs.length) return null;
    return { configs, activeId: configs.some((c) => c.id === s.activeId) ? s.activeId : configs[0].id };
  } catch {
    return null;
  }
}

export function load() {
  let state = null;
  try {
    state = parse(localStorage.getItem(KEY));
  } catch {
    // localStorage diblokir browser
  }
  if (state) return state;
  const c = create({ name: 'Aplikasi saya' });
  return { configs: [c], activeId: c.id };
}

export function save(json) {
  try {
    localStorage.setItem(KEY, json);
    return true;
  } catch {
    return false;
  }
}
