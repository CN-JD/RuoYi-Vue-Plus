import assert from 'node:assert/strict'
import {readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

export function verifyConverters(root) {
  const names=readFileSync(join(root,'META-INF/mapstruct-plus/module-mappers'),'utf8')
    .split(/\r?\n/).filter(line=>/^(bean|adapter)=/.test(line))
  assert.ok(names.some(line=>line.startsWith('bean=')) && names.some(line=>line.startsWith('adapter=')),
    'Incomplete converter index')
  for(const line of names) {
    const name=line.split('=')[1]
    assert.match(name,/^[\w$]+(?:\.[\w$]+)+$/)
    const file=join(root,name.replaceAll('.','/')+'.class')
    assert.ok(statSync(file,{throwIfNoEntry:false})?.size,'Missing generated converter '+file)
  }
  return names.length
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log('Verified converter entries',verifyConverters(process.argv[2]))
