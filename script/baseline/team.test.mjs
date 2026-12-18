import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('./team.mjs', import.meta.url));
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'team test '));
  t.after(() => rmSync(base, {recursive:true, force:true}));
  const backend = join(base, 'backend');
  const ui = join(base, 'ui');
  const git = (root, ...args) => execFileSync('git', ['-C',root,...args], {stdio:'pipe'});
  const write = (path, data) => writeFileSync(join(base,path), data);
  for (const root of [backend,ui]) {
    execFileSync('git', ['init','-q',root]);
    git(root, 'config','user.name','test');
    git(root, 'config','user.email','test@example.invalid');
    git(root, 'config','commit.gpgsign','false');
    writeFileSync(join(root,'a.txt'), 'initial\n');
    git(root,'add','a.txt');
    git(root,'commit','-qm','initial');
  }
  const team = (action, name='one', ...paths) => execFileSync(process.execPath,
    [script, action, ui, name, ...paths], {cwd:backend,stdio:'pipe'});
  return {team, write, backend, ui, git};
}

test('claims reject overlaps, invalid paths and existing changes, rolling back partial claims', t => {
  const {team,write} = fixture(t);
  write('ui/new','user');
  assert.throws(() => team('start','one','ui/new'), /Dirty/);
  assert.throws(() => team('start','one','ui/../backend/a.txt'), /Invalid/);
  team('start','one','backend/a.txt');
  assert.throws(() => team('start','two','ui/a.txt','backend/A.txt'), /Claimed/);
  team('start','two','ui/a.txt');
  team('finish','two');
  team('check');
  write('backend/a.txt','drift');
  assert.throws(() => team('check'), /Files changed/);
  team('finish');
});

test('two repositories require exact reviewed files, no extra staging or partial edits', t => {
  const {team,write,backend,ui,git} = fixture(t);
  write('backend/other','unrelated\n');
  team('start','one','backend/a.txt','ui/new');
  write('backend/a.txt','changed\n');
  write('ui/new','created\n');
  team('review');
  git(backend,'add','a.txt');
  assert.throws(() => team('staged'), /missing staged/);
  git(ui,'add','new');
  team('staged');
  write('ui/new','later\n');
  assert.throws(() => team('staged'), /files changed/);
  write('ui/new','created\n');
  git(backend,'add','other');
  assert.throws(() => team('staged'), /Unexpected/);
  git(ui,'commit','-qm','advanced');
  assert.throws(() => team('check'), /HEAD changed/);
  team('finish');
});

test('linked worktree keeps claim records separate from the primary checkout', t => {
  const {team,backend,ui,git} = fixture(t);
  const worktree = join(backend,'..','linked');
  git(backend,'worktree','add','--detach',worktree,'HEAD');
  const linked = action => execFileSync(process.execPath,
    [script,action,ui,'one','backend/a.txt'],{cwd:worktree,stdio:'pipe'});
  team('start','one','backend/a.txt');
  linked('start');
  linked('check');
  linked('finish');
  team('check');
  team('finish');
});
