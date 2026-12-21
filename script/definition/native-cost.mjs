// Run from the backend root. Pass a pre-M6.7 org/dromara/erp source directory
// and an unused output directory. Only staged candidate files are written.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,dirname} from 'node:path'

const root='ruoyi-modules/ruoyi-erp/src/main/java/org/dromara/erp'
const tests='ruoyi-modules/ruoyi-system/src/test/java/org/dromara/erp'
const [before,out]=process.argv.slice(2)
assert.ok(before && out,'Expected old ERP sources and a new staging directory')
mkdirSync(out)
const keys=['requisition','loan','booking','stocktake']
const title=k=>k[0].toUpperCase()+k.slice(1)
const services=keys.map(k=>k+'/service/impl/'+title(k)+'ServiceImpl.java')
const support=['ApprovalPolicy','DocumentRequests','DocumentRows','model/DocumentModel'].map(k=>'support/'+k+'.java')
const read=p=>readFileSync(p,'utf8').replaceAll('\r','')
const count=s=>s.trimEnd().split('\n').length
function write(p,s) {
  mkdirSync(dirname(p),{recursive:true})
  writeFileSync(p,s,{flag:'wx'})
}

function trial(sources,shared,log) {
  const changes=new Map()
  function replace(file,pattern,change,reason) {
    const old=changes.get(file)??sources[file]
    const next=old.replace(pattern,change)
    assert.notEqual(old,next,reason+' '+file)
    changes.set(file,next)
    log?.(reason,file)
  }
  for(const file of shared?[support[2]]:services)
    replace(file,/size\s*>\s*100/,'size > 80','page')
  for(const file of shared?[support[0]]:services) {
    const check=shared?'can.test':file===services[1]?'actor.can':'user.can'
    replace(file,shared?/        if \(!can.test\("query"\)/:/        if \((?:!\w+.can\("query"\) \|\| \(history|history && !user.can)/,
      line=>'        if (history && !'+check+'("audit")) throw new ServiceException("trial-audit");\n'+line,'audit')
  }
  for(const file of shared?[support[1]]:services.slice(1)) {
    const version=shared?'version':file===services[1]?'input.version()':'body.version()'
    replace(file,shared?/        if \(!permitted/:/        if \(!\w+.can\(action\)/,
      line=>'        if ('+version+' != null && '+version+' < 1) throw new ServiceException("trial-version");\n'+line,'version')
  }
  replace(services[1], 'amount > line.remaining()', 'amount > 3 || amount > line.remaining()', 'receipt')
  return changes
}

const variants=[before,root].map((dir,i)=>{
  const label=i?'after':'before'
  const files=[...services,...support].filter(p=>existsSync(join(dir,p)))
  assert.equal(files.length,7+i)
  const sources=Object.fromEntries(files.map(p=>[p,read(join(dir,p))]))
  console.log(label,'physical lines / nonblank nonimport lines',files.map(p=>[p,count(sources[p]),
    sources[p].split('\n').filter(l=>l.trim()&&!/^\s*(import |package |\/|\*)/.test(l)).length]))
  const changes=trial(sources,i,(reason,file)=>console.log(label,reason,file))
  console.log(label,'distinct edited files',changes.size)
  for(const file of files) write(join(out,label,root,file),changes.get(file)??sources[file])
  return sources
})
const runs=[[],[]]
for(let n=0;n<110;n++) for(const i of [n%2,1-n%2]) {
  const start=performance.now()
  for(let k=0;k<100;k++) trial(variants[i],i)
  if(n>=10) runs[i].push((performance.now()-start)/100)
}
console.log('median candidate edits ms',runs.map(a=>{a.sort((a,b)=>a-b);return (a[49]+a[50])/2}))

for(const key of keys) {
  const file=key+'/'+title(key)+'Test.java'
  const req=key==='requisition'
  const actor=req?'new Operator(21, 1, "owner", false, Set.of("query","history","list"))':'owner'
  const page=req?'viewer, null, null, 1, ':'viewer, 1, '
  const invalid=req?'':`
        assertEquals("trial-version", assertThrows(ServiceException.class, () ->
            call(owner, 1L, "submit", new ${key==='loan'?'LoanDecision':'Decision'}(0, null))).getMessage());`
  const receipt=key!=='loan'?'':`
        long id = issued();
        long line = service.detail(owner, id).devices().getFirst().id();
        assertThrows(ServiceException.class, () -> call(keeper, id, "receive", new ReceiptInput(4, line, 4)));
        assertEquals("PARTIAL", call(keeper, id, "receive", new ReceiptInput(4, line, 3)).status());`
  const text=read(join(tests,file)).replace(/\n    @Test\n    void taskPermissionsVersionAndReadOnlyAreIndependent[\s\S]*?(?=    @Override)/,'\n')
  const candidate=text.trimEnd().slice(0,-1)+`
    @Test
    void m67Trial() {
        var viewer = ${actor};
        assertThrows(ServiceException.class, () -> service.list(${page}81));
        assertEquals(0, service.list(${page}80).getTotal());
        assertEquals("trial-audit", assertThrows(ServiceException.class, () -> service.task(viewer, 1L, true)).getMessage());${invalid}${receipt}
    }
}
`
  write(join(out,'tests',tests,file),candidate)
}
