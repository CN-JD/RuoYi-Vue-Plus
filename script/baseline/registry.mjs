import {readFileSync} from 'node:fs';

export const registry = JSON.parse(readFileSync(new URL('./modules.json', import.meta.url)));
export const modules = registry.modules;
export const keys = modules.map(item => item.key);
export const area = key => modules.find(feature => feature.key === key)?.module ?? 'system';
