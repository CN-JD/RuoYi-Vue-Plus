import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, readdirSync, realpathSync} from 'node:fs';
import {join} from 'node:path';
import {registry} from './registry.mjs';

const git = (cwd,...args) => execFileSync('git',args,{cwd,encoding:'utf8',stdio:'pipe',maxBuffer:32*1024*1024});
const names = data => data.split('\0').filter(Boolean);

export function inspect(root,ref='HEAD') {
  if (realpathSync.native(git(root,'rev-parse','--show-toplevel').trim()) !== realpathSync.native(root)) throw Error('Expected repository root ' + root);
  const head = git(root,'rev-parse','HEAD').trim();
  const base = git(root,'rev-parse','--verify','--end-of-options',ref + '^{commit}').trim();
  const diff = (...args) => names(git(root,'diff','--name-only','--no-renames','-z',...args,'--'));
  const staged = diff('--cached',head);
  const modified = diff();
  const untracked = names(git(root,'ls-files','--others','--exclude-standard','-z'));
  const files = [...new Set([...diff(base,head),...staged,...modified,...untracked])].sort();
  return {branch:git(root,'branch','--show-current').trim() || 'detached',head,base,ref,staged,modified,untracked,files};
}

export function plan(files, modules=registry.modules) {
  const direct = new Set();
  const reasons = [];
  const skills = new Set(['ruoyi-review']);
  let full = files.length === 0;
  let templates = false;
  let browsers = 'none';
  for (const path of files) {
    const match = path.match(/^(?:backend\/ruoyi-modules\/ruoyi-(?:system|erp)\/src\/(?:main|test)\/java\/org\/dromara\/(?:system|erp)|backend\/openapi\/(?:system|erp)|ui\/src\/(?:api|views)\/(?:system|erp))\/([^/]+)\//);
    const feature = modules.find(m => m.key.toLowerCase() === match?.[1].toLowerCase());
    const sharedERP = !feature && (path.startsWith('backend/ruoyi-modules/ruoyi-erp/') ||
      path.startsWith('backend/script/definition/') ||
      /^backend\/docs\/agent\/examples\/[^/]+\.(definition|contract|release-plan)\.json$/.test(path) ||
      path.startsWith('backend/ruoyi-api/src/main/java/org/dromara/system/api/'));
    if (feature) {
      direct.add(feature.key);
      reasons.push([path,feature.key]);
      if (!path.startsWith('backend/openapi/')) skills.add(path.startsWith('ui/') ? 'ruoyi-vue' : 'ruoyi-java');
    } else if (sharedERP) {
      for (const m of modules.filter(m => m.template === 'document')) direct.add(m.key);
      full = true;
      skills.add('ruoyi-java');
      reasons.push([path,'shared ERP dependency']);
    } else if (/^(backend\/ruoyi-modules\/ruoyi-gen|ui\/src\/views\/tool\/gen)\//.test(path)) {
      templates = true;
      skills.add('ruoyi-module');
      reasons.push([path,'templates']);
    } else {
      full = true;
      reasons.push([path,'shared or unknown']);
      // New runtime, workflow, shared UI or build paths must not silently omit browser coverage.
      if (!/\.(md|txt)$/i.test(path) && !/\.sql$/i.test(path)) browsers = 'matrix';
    }
    if (feature?.template === 'document' || sharedERP) {
      browsers = 'matrix';
      for (const name of ['document','idempotency','state','concurrency']) skills.add('ruoyi-' + name);
    }
    if (/\/(openapi|api|controller|domain)\//.test(path)) skills.add('ruoyi-api');
    if (/\.sql$/i.test(path)) skills.add('ruoyi-sql');
    if (/usergroup|permission|roles\.sql/i.test(path)) skills.add('ruoyi-permissions');
    if (/sse|cluster|\/e2e\/|\/ruoyi-common-push\/|\/script\/(?:baseline|ci)\/|\/\.github\/workflows\//i.test(path)) browsers = 'matrix';
    else if (browsers === 'none' && (feature || /\.sql$/.test(path))) browsers = 'e2e';
  }
  if (!files.length) reasons.push(['no changes','full fallback']);
  if (browsers !== 'none') skills.add('ruoyi-regression');
  const selected = consumers(direct, modules, reasons);
  for (const key of selected) {
    for (const dep of modules.find(m => m.key === key).dependsOn) {
      if (!selected.has(dep)) reasons.push([key,'dependency ' + dep]);
      selected.add(dep);
    }
  }
  const affected = modules.filter(m => full || selected.has(m.key));
  return {full,templates:full || templates,direct:[...direct],selected:affected.map(m => m.key),
    tests:affected.map(m => m.model + 'Test'),skills:[...skills],browsers,reasons};
}

export function consumers(direct, modules=registry.modules, reasons=[]) {
  const selected = new Set(direct);
  for (const key of direct) {
    if (modules.find(m => m.key === key).shared) {
      reasons.push([key,'shared module']);
      modules.forEach(m => selected.add(m.key));
    }
  }
  // Traverse consumers of changed modules first. A dependency tested for coverage
  // does not itself count as changed.
  for (const key of selected) {
    for (const consumer of modules.filter(m => m.dependsOn.includes(key))) {
      if (!selected.has(consumer.key)) reasons.push([key,'consumer ' + consumer.key]);
      selected.add(consumer.key);
    }
  }
  return selected;
}

export function workspace(ui,backendRef,uiRef) {
  if (realpathSync.native('.') === realpathSync.native(ui)) throw Error('Expected two repositories');
  const repos = {backend:inspect('.',backendRef),ui:inspect(ui,uiRef)};
  const files = Object.entries(repos).flatMap(([repo,state]) => state.files.map(path => repo + '/' + path));
  return {repos,impact:plan(files)};
}

export function tasks(root='.') {
  const dir = join(git(root,'rev-parse','--absolute-git-dir').trim(),'ai-tasks');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => name.endsWith('.json')).map(name => {
    const task = JSON.parse(readFileSync(join(dir,name),'utf8'));
    return {task:name.slice(0,-5),paths:task.paths,reviewed:!!task.reviewed,startedAt:task.state};
  });
}

export function conflicts() {
  const claims = new Map();
  const worktrees = names(git('.','worktree','list','--porcelain','-z')).filter(line => line.startsWith('worktree '));
  for (const entry of worktrees) {
    const root = entry.slice('worktree '.length);
    if (!existsSync(root)) continue;
    for (const item of tasks(root)) {
      for (const path of item.paths) {
        const key = path.toLowerCase();
        if (!claims.has(key)) claims.set(key,[]);
        claims.get(key).push({root,task:item.task,path});
      }
    }
  }
  return [...claims.values()].filter(group => group.length > 1);
}
