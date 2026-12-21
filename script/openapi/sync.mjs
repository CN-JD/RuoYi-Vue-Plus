import {area} from '../baseline/registry.mjs';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {contract, render} from './render.mjs';

const read = path => existsSync(path) ? readFileSync(path, 'utf8').replaceAll('\r\n', '\n') : undefined;
const json = value => JSON.stringify(value, null, 2) + '\n';
const hash = value => createHash('sha256').update(value).digest('hex');
function write(path, value) {
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, value);
}

function compare(before, after, path, lines) {
  if (before === after) return;
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    if (Array.isArray(before) && path.endsWith('.parameters')) {
      const keyed = list => Object.fromEntries(list.map(p => [p.in + '.' + p.name, p]));
      return compare(keyed(before), keyed(after), path, lines);
    }
    if (!Array.isArray(before) && !Array.isArray(after)) {
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        compare(before[key], after[key], path + '.' + key, lines);
      }
      return;
    }
  }
  if (json(before) === json(after)) return;
  const show = value => JSON.stringify(value)?.slice(0, 200) ?? '(absent)';
  lines.push(path + '  ' + show(before) + ' -> ' + show(after));
}

export function sync(action, source, ui, keys, root = '.') {
  if (!['generate','verify','diff'].includes(action) || !keys.length) throw Error('Invalid command');
  const output = join(root, 'ruoyi-modules/ruoyi-system/target/openapi-report');
  const pending = [];
  const lines = [];
  let conflict = false;
  for (const key of keys) {
    if (!/^[a-z]\w*$/.test(key)) throw Error('Invalid module ' + key);
    const spec = contract(source, key);
    const files = {'openapi.json': json(spec), ...render(spec)};
    const base = join(root, 'openapi', area(key), key);
    const generated = join(ui, 'src/api', area(key), key, 'generated');
    const manifest = join(base, 'sha256.json');
    const previous = read(manifest);
    const hashes = previous === undefined ? {} : JSON.parse(previous);
    if (previous !== undefined && previous !== json(Object.fromEntries(Object.keys(files).map(name => [name, hashes[name]])))) {
      lines.push('CONFLICT ' + manifest + ' (unexpected manifest structure)');
      conflict = true;
    }
    const next = {};
    for (const [name, value] of Object.entries(files)) {
      const path = join(name === 'openapi.json' ? base : generated, name);
      const current = read(path);
      next[name] = hash(value);
      if (name === 'openapi.json') {
        if (current === undefined) lines.push(key + ' new contract');
        else {
          try { compare(JSON.parse(current), spec, key, lines); }
          catch { lines.push(key + ' invalid baseline'); }
        }
      }
      if (current !== undefined && hashes[name] !== hash(current)) {
        lines.push('CONFLICT ' + path + ' (unmanaged or modified)');
        conflict = true;
      }
      if (current !== value) {
        lines.push('STALE ' + path);
        pending.push({path, value});
      }
      write(join(output, key, name), value);
    }
    write(join(output, key, 'sha256.json'), json(next));
    if (previous !== json(next)) {
      lines.push('STALE ' + manifest);
      pending.push({path: manifest, value: json(next)});
    }
  }
  write(join(output, 'diff.txt'), lines.join('\n') + '\n');
  if (conflict || (action !== 'generate' && pending.length)) {
    throw Error(lines.join('\n') + '\nNo source files written. Review ' + output);
  }
  for (const {path, value} of pending) write(path, value);
  return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , action, ui, ...keys] = process.argv;
  const source = JSON.parse(read('ruoyi-modules/ruoyi-system/target/openapi.json'));
  const lines = sync(action, source, ui, keys);
  console.log(lines.join('\n') || 'OpenAPI contracts and clients match: ' + keys.join(', '));
}
