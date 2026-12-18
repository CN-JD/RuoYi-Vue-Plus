import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';
import {tasks,conflicts} from './impact.mjs';

const [, , action, ui, task, ...paths] = process.argv;
const roots = {backend: realpathSync.native('.'), ui: realpathSync.native(ui)};
const git = (root, ...args) => execFileSync('git', ['--literal-pathspecs', ...args], {cwd:root, encoding:'utf8'}).trimEnd();
const digest = data => createHash('sha256').update(data).digest('hex');
const state = {};
const dirs = {};
for (const [name, root] of Object.entries(roots)) {
  assert.equal(realpathSync.native(git(root, 'rev-parse', '--show-toplevel')), root);
  dirs[name] = join(git(root, 'rev-parse', '--absolute-git-dir'), 'ai-tasks');
  state[name] = {root, head:git(root, 'rev-parse', 'HEAD'), branch:git(root, 'branch', '--show-current')};
  if (action === 'status') console.log(name, state[name], git(root, 'status', '--short'));
}
assert.notEqual(roots.backend, roots.ui);
if (action === 'status') process.exit(0);
if (action === 'list' || action === 'conflicts') {
  const result = action === 'list' ? tasks() : conflicts();
  console.log(JSON.stringify(result,null,2));
  process.exitCode = action === 'conflicts' && result.length ? 1 : 0;
} else {
  runTask();
}

function runTask() {
  assert.match(task, /^[a-zA-Z0-9_-]{1,64}$/);
  const record = join(dirs.backend, task + '.json');
  const load = () => JSON.parse(readFileSync(record, 'utf8'));
  const id = path => path.toLowerCase();
  function target(path) {
    const [name, ...parts] = path.split('/');
    assert.ok(Object.hasOwn(roots, name) && parts.length && parts.every(p =>
      p && !/^\.\.?$|^\.git$|[\\:*?"<>|\x00-\x1f]|[. ]$/i.test(p)), 'Invalid file ' + path);
    const root = roots[name];
    let file = root;
    for (const part of parts) {
      file = join(file, part);
      const stat = lstatSync(file, {throwIfNoEntry:false});
      assert.ok(!stat?.isSymbolicLink(), 'Link ' + file);
    }
    assert.ok(!existsSync(file) || lstatSync(file).isFile(), 'Expected file ' + path);
    return {file, root, relative:parts.join('/'), lock:join(dirs[name], digest(id(path)) + '.lock')};
  }
  function snapshot(files) {
    return files.map(path => {
      const {file} = target(path);
      return existsSync(file) ? digest(readFileSync(file)) : null;
    });
  }
  if (action === 'start') {
    assert.ok(paths.length && !existsSync(record), 'Supply files and an unused task name');
    const acquired = [];
    try {
      for (const path of paths) {
        const {root, relative, lock} = target(path);
        mkdirSync(resolve(lock, '..'), {recursive:true});
        assert.ok(!existsSync(lock), 'Claimed ' + path);
        writeFileSync(lock, record, {flag:'wx'});
        acquired.push(lock);
        assert.equal(git(root, 'status', '--porcelain', '--ignored', '--', relative), '', 'Dirty ' + path);
      }
      writeFileSync(record, JSON.stringify({state, paths, before:snapshot(paths)}), {flag:'wx'});
    } catch (error) {
      for (const file of acquired) unlinkSync(file);
      throw error;
    }
  } else {
    const plan = load();
    assert.equal(plan.state.ui.root, roots.ui);
    if (action === 'handoff') {
      const current = snapshot(plan.paths);
      const changed = plan.paths.filter((_,i) => current[i] !== plan.before[i]);
      const stale = plan.reviewed ? plan.paths.filter((_,i) => current[i] !== plan.reviewed[i]) : [];
      const drift = Object.keys(state).filter(k => state[k].head !== plan.state[k].head || state[k].branch !== plan.state[k].branch);
      console.log(JSON.stringify({task,startedAt:plan.state,state,paths:plan.paths,changed,reviewed:!!plan.reviewed,stale,drift},null,2));
      return;
    }
    const locks = plan.paths.map(path => target(path).lock);
    for (const lock of locks) assert.equal(readFileSync(lock, 'utf8'), record);
    if (action === 'finish') {
      for (const lock of locks) unlinkSync(lock);
      unlinkSync(record);
    } else {
      assert.deepEqual(state, plan.state, 'Repository or HEAD changed');
      const current = snapshot(plan.paths);
      if (action === 'check') {
        assert.deepEqual(current, plan.reviewed ?? plan.before, 'Files changed');
        for (const path of plan.paths) {
          const {root, relative} = target(path);
          assert.equal(git(root, 'diff', '--cached', '--name-only', '--', relative), '', 'Already staged ' + path);
        }
      } else if (action === 'review') {
        assert.ok(!plan.reviewed, 'Already reviewed');
        assert.notDeepEqual(current, plan.before, 'No changes');
        writeFileSync(record, JSON.stringify({...plan, reviewed:current}));
      } else {
        assert.equal(action, 'staged');
        assert.deepEqual(current, plan.reviewed, 'Review missing or files changed');
        const expected = plan.paths.filter((_, i) => current[i] !== plan.before[i]);
        const actual = [];
        for (const [name, root] of Object.entries(roots)) {
          const staged = git(root, 'diff', '--cached', '--no-renames', '--name-only', '-z').split('\0').filter(Boolean);
          for (const path of staged) {
            actual.push(name + '/' + path);
            git(root, 'diff', '--exit-code', '--quiet', '--', path);
          }
          git(root, 'diff', '--cached', '--check');
        }
        assert.deepEqual(actual.sort(), expected.sort(), 'Unexpected or missing staged files');
      }
    }
  }
  console.log(action, task, 'OK');
}
