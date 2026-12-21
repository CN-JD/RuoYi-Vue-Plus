import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const digest=data=>createHash('sha256').update(data).digest('hex');
export const json=file=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const names=['RuoYi-Vue-Plus','plus-ui'];
const local=/(^|\/)(\.env(?:\..*)?|\.npmrc|(?:application|bootstrap)[^/]*\.(?:ya?ml|properties)|.*\.(?:key|pem|jks|pfx|p12))$/i;
const expected='C01 C02 C03 C04 C05 A01 A02 A03 A04 B01 B02 B03 B04 B05 X01 X02 X03 X04 X05 X06 X07'.split(' ');
const capture=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',maxBuffer:30000000});
function sources(root,store){
  const repos={};
  for(const name of names){
    const cwd=join(root,name);
    const list=[...new Set(capture(cwd,'ls-files','-co','--exclude-standard','-z').split('\0').filter(Boolean))].sort();
    const files=[],removed=[];
    for(const path of list){
      const file=join(cwd,path);
      if(!existsSync(file)){removed.push(path);continue}
      assert(lstatSync(file).isFile(),path);
      const data=readFileSync(file),hash=digest(data);
      const external=local.test(path);
      files.push({path,hash,external});
      if(store&&!external&&!existsSync(join(store,hash)))writeFileSync(join(store,hash),data,{flag:'wx'});
    }
    repos[name]={head:capture(cwd,'rev-parse','HEAD').trim(),branch:capture(cwd,'branch','--show-current').trim(),files,removed};
  }
  return repos;
}

export function freeze(root,out){
  for(const name of names)assert(!resolve(out).toLowerCase().startsWith(resolve(root,name).toLowerCase()),'freeze outside repositories');
  mkdirSync(out);
  const store=join(out,'objects');
  mkdirSync(store);
  const repos=sources(root,store);
  const card=repos[names[0]].files.find(f=>f.path==='docs/agent/m9-cases.md');
  const tasks=readFileSync(join(store,card.hash),'utf8').split(/\r?\n/).filter(line=>/^\| [CABX]\d\d \|/.test(line));
  assert.deepEqual(tasks.map(t=>t.split('|')[1].trim()),expected);
  const manifest={format:'M9.0',repos,card:card.hash,tasks};
  assert.deepEqual(sources(root),repos,'worktree changed during freeze');
  const bytes=JSON.stringify(manifest,null,2)+'\n';
  writeFileSync(join(out,'baseline.json'),bytes,{flag:'wx'});
  writeFileSync(join(out,'baseline.sha256'),digest(bytes)+'\n',{flag:'wx'});
  return digest(bytes);
}

export function loadBaseline(out,id){
  const raw=readFileSync(join(out,'baseline.json'));
  assert.equal(digest(raw),id,'baseline mismatch');
  const manifest=JSON.parse(raw);
  assert.equal(manifest.format,'M9.0');
  assert.deepEqual(Object.keys(manifest.repos),names);
  return manifest;
}

// Restore only into a newly created sibling workspace. Never change either original Git index.
export function materialize(root,out,target,id,verify=false){
  const {repos}=loadBaseline(out,id);
  if(!verify)mkdirSync(target);
  const counts={};
  for(const name of names){
    const repo=repos[name];
    for(const {path,hash,external} of repo.files){
      assert(path.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[\\:]/.test(p)&&p.toLowerCase()!=='.git'));
      assert.match(hash,/^[a-f0-9]{64}$/);
      assert.equal(external,local.test(path));
      const dest=join(target,name,path);
      if(!verify){
        const data=readFileSync(external?join(root,name,path):join(out,'objects',hash));
        assert.equal(digest(data),hash,'missing or changed source: '+path);
        mkdirSync(dirname(dest),{recursive:true});
        writeFileSync(dest,data,{flag:'wx'});
      }
      assert.equal(digest(readFileSync(dest)),hash,'restored content drift: '+path);
    }
    for(const path of repo.removed)assert(!existsSync(join(target,name,path)),'deleted file reappeared');
    counts[name]={head:repo.head,files:repo.files.length,external:repo.files.filter(f=>f.external).length,removed:repo.removed.length};
  }
  return {baseline:id,counts};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [mode,out,target,id]=process.argv.slice(2);
  assert(['freeze','restore','verify'].includes(mode));
  const root=resolve('..');
  console.log(mode==='freeze'?freeze(root,out):JSON.stringify(materialize(root,out,target,id,mode==='verify')));
}
