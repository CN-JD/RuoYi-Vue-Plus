import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const hash=data=>createHash('sha256').update(data).digest('hex');
function snapshot(cwd){
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',maxBuffer:30000000});
  const files=git('ls-files','-co','--exclude-standard','-z').split('\0').filter(p=>p&&existsSync(join(cwd,p))).sort();
  return {head:git('rev-parse','HEAD').trim(),files:files.map(p=>[p,hash(readFileSync(join(cwd,p)))])};
}
const [ui,out]=process.argv.slice(2);
const data={backend:snapshot('.'),ui:snapshot(ui)};
writeFileSync(out,JSON.stringify(data,null,2));
