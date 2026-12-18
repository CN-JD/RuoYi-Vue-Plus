import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {registry} from './registry.mjs';
import {tasks,workspace} from './impact.mjs';
import {review} from './rules.mjs';

const [, , action,ui,base,uiBase,mysql,redis] = process.argv;
if (action === 'review') {
  review(ui);
  console.log('Review passed: released SQL, package boundaries, permissions, adapters and generated files');
} else if (action === 'doctor') {
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME,'bin/java.exe') : 'java';
  const jdk = spawnSync(java,['-version'],{encoding:'utf8'});
  const checks = {node24: Number(process.versions.node.split('.')[0]) >= 24,
    java21:/version "21[."]/.test(jdk.stderr ?? ''),git:spawnSync('git',['--version']).status === 0,
    wrapper:existsSync('mvnw.cmd'),typescript:existsSync(join(ui,'node_modules/.bin/vue-tsc.cmd')),
    vite:existsSync(join(ui,'node_modules/.bin/vite.cmd')),
    paired:readFileSync(join(ui,'.ai-baseline-version'),'utf8').trim() === registry.version};
  const matrix = {mysql:!!mysql && existsSync(join(mysql,'bin/mysqld.exe')),
    redis:!!redis && existsSync(join(redis,'redis-server.exe')),playwright:existsSync('script/e2e/node_modules/@playwright/test/cli.js')};
  console.log(JSON.stringify({checks,matrix},null,2));
  if (Object.values(checks).includes(false) || (base === 'matrix' && Object.values(matrix).includes(false))) process.exitCode = 1;
} else {
  const data = workspace(ui,base || 'HEAD',uiBase || base || 'HEAD');
  if (action === 'context') {
    const version = readFileSync(join(ui,'.ai-baseline-version'),'utf8').trim();
    Object.assign(data,{baseline:registry.version,uiVersion:version,paired:registry.version === version,
      modules:registry.modules.map(({key,model,route,dependsOn}) => ({key,model,route,dependsOn})),
      tasks:tasks(),entry:['AGENTS.md','AI-BASELINE.md','docs/agent/automation.md','ui/AGENTS.md']});
  }
  console.log(JSON.stringify(data,null,2));
}
