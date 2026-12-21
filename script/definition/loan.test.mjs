import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { check } from './check.mjs'
import { compile, review } from './release.mjs'
import { open, seed, execute, definition } from './experiment/loan.mjs'

const read = name => readFileSync(new URL('../../docs/agent/examples/equipment-loan.' + name + '.json', import.meta.url), 'utf8')
const contract = read('contract')
test('independent loan definition and trusted outcomes', () => {
  assert.deepEqual(check(read('application'), contract), [])
})
for (const [name, value, code, suffix] of [
  ['missing response', { outstanding: 'PARTIAL' }, 'OUTCOME', 'settled'],
  ['unknown response', { outstanding: 'PARTIAL', settled: 'CLOSED', extra: 'CLOSED' }, 'OUTCOME', 'extra'],
  ['dangling target', { outstanding: 'PARTIAL', settled: 'LOST' }, 'REFERENCE', 'settled'],
  ['fixed target loses one branch', null, 'OUTCOME', 'outstanding']
]) {
  test(name, () => {
    const d = structuredClone(definition)
    d.lifecycle.actions.receive.to = value ? { byOutcome: value } : 'CLOSED'
    const errors = check(JSON.stringify(d), contract)
    assert.ok(errors.some(e => e.code === code && e.path === '/lifecycle/actions/receive/to/byOutcome/' + suffix))
  })
}
test('renaming all domain outcomes requires no change to generic checker', () => {
  const rename = raw => raw.replaceAll('outstanding', 'more').replaceAll('settled', 'done')
  assert.deepEqual(check(rename(read('application')), rename(contract)), [])
})

const approve = { actor: 'reviewer', action: 'approve', key: 'approve-00000001', version: 2, id: 1, input: {} }
const issue = { actor: 'desk', action: 'issue', key: 'handover-0000001', version: 3, id: 1, input: { reference: 'H1' } }
const receive = (version, lineId, amount, tag = 'a') => ({
  actor: 'desk', action: 'receive', key: 'receive-00000000-' + version + '-' + tag,
  version, id: 1, input: { lineId, amount }
})

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'm04-loan-'))
  const file = join(dir, 'test.sqlite')
  const db = open(file)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  seed(db)
  const run = (cmd, fault) => execute(db, cmd, fault)
  const snapshot = () => ['loan', 'line', 'movement', 'history', 'receipt'].map(table =>
    db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all())
  const reject = (cmd, code, fault) => {
    const before = snapshot()
    assert.throws(() => run(cmd, fault), { message: code })
    assert.deepEqual(snapshot(), before)
  }
  function verify(version, status, issued, received) {
    const [loans, , movements, history, receipts] = snapshot()
    assert.deepEqual({ ...loans[0] }, { id: 1, version, status, borrower_id: 21, purpose: 'Training' })
    const rows = db.prepare('SELECT * FROM balances WHERE loan_id=1 ORDER BY id').all()
    assert.deepEqual(rows.map(r => r.issued), issued)
    assert.deepEqual(rows.map(r => r.received), received)
    assert.ok(rows.every(r => r.received >= 0 && r.received <= r.issued))
    assert.equal(history.length, version - 2)
    assert.equal(receipts.length, history.length)
    assert.equal(movements.length, version < 4 ? 0 : 2 + version - 4)
  }
  return { file, run, reject, verify }
}

test('blocked settlement change leaves a partial loan payable under its original rules', t => {
  const { run, reject, verify } = fixture(t)
  run(approve)
  run(issue)
  const first = receive(4,11,2)
  const receipt = run(first)
  verify(5,'PARTIAL',[5,2],[2,0])
  const candidate = structuredClone(definition)
  candidate.lifecycle.actions.receive.to.byOutcome.outstanding = 'CLOSED'
  assert.throws(() => review(definition,candidate), /blocked/)
  const {versions} = compile(definition,[{version:'0.2.0',changes:{'/lifecycle/actions/receive/label':'登记设备归还'}}])
  assert.equal(versions[1].lifecycle.actions.receive.to.byOutcome.outstanding,'PARTIAL')
  assert.deepEqual(run(first),receipt)
  reject(receive(5,11,4),'EXCESS')
  verify(5,'PARTIAL',[5,2],[2,0])
  run(receive(5,11,3))
  verify(6,'PARTIAL',[5,2],[5,0])
  run(receive(6,12,2))
  verify(7,'CLOSED',[5,2],[5,2])
})

test('approval authorizes handover without issuing, then multiple receipts close only at zero', t => {
  const { run, reject, verify } = fixture(t)
  reject({ ...issue, version: 2 }, 'STATE')
  reject({ ...approve, actor: 'desk' }, 'DENIED')
  run(approve)
  verify(3, 'APPROVED', [0, 0], [0, 0])
  reject(receive(3, 11, 1), 'STATE')
  reject({ ...issue, actor: 'reviewer' }, 'DENIED')
  run(issue)
  verify(4, 'ISSUED', [5, 2], [0, 0])
  reject({ ...issue, version: 4, key: issue.key + '-other' }, 'STATE')
  const first = run(receive(4, 11, 2))
  verify(5, 'PARTIAL', [5, 2], [2, 0])
  run(receive(5, 11, 1))
  verify(6, 'PARTIAL', [5, 2], [3, 0])
  reject(receive(6, 11, 3), 'EXCESS')
  run(receive(6, 11, 2))
  verify(7, 'PARTIAL', [5, 2], [5, 0])
  reject(receive(7, 11, 1), 'EXCESS')
  run(receive(7, 12, 2))
  reject(receive(8, 12, 1), 'STATE')
  assert.deepEqual(run(receive(4, 11, 2)), first)
  reject(receive(4, 11, 1), 'KEY_REUSED')
  verify(8, 'CLOSED', [5, 2], [5, 2])
})
test('single-line document may close on first receipt, without an artificial partial step', t => {
  const { run, reject } = fixture(t)
  run({ ...approve, id: 2 })
  run({ ...issue, id: 2 })
  const result = run({ ...receive(4, 21, 2), id: 2 })
  assert.deepEqual(result, { id: 2, status: 'CLOSED', version: 5 })
  reject({ ...receive(5, 21, 1), id: 2 }, 'STATE')
})
test('reject wrong loan, invalid quantity, forged result and stale version without writes', t => {
  const { run, reject, verify } = fixture(t)
  run(approve)
  run(issue)
  reject(receive(4, 21, 1), 'LINE')
  for (const n of [0, -1, 1.5, '1', 1001]) reject(receive(4, 11, n), 'INPUT')
  const cmd = receive(4, 11, 2)
  cmd.input.outcome = 'settled'
  reject(cmd, 'INPUT')
  reject(receive(3, 11, 1), 'CONFLICT')
  verify(4, 'ISSUED', [5, 2], [0, 0])
})
test('abort after writing receipt rolls back the whole command, original key can retry', t => {
  const { run, reject, verify } = fixture(t)
  run(approve)
  reject(issue, 'INJECTED', true)
  run(issue)
  const cmd = receive(4, 11, 3)
  reject(cmd, 'INJECTED', true)
  run(cmd)
  verify(5, 'PARTIAL', [5, 2], [3, 0])
})

// Release both connections together. Collect results only after both handles close.
async function race(file, commands) {
  const gate = new Int32Array(new SharedArrayBuffer(4))
  let ready = 0
  return Promise.all(commands.map(command => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./experiment/loan.mjs', import.meta.url),
      { workerData: { loanRace: true, file, command, gate } })
    let result
    worker.on('message', msg => {
      if (msg !== 'ready') result = msg
      else if (++ready === commands.length) {
        Atomics.store(gate, 0, 1)
        Atomics.notify(gate, 0)
      }
    })
    worker.on('error', reject)
    worker.on('exit', code => code || !result ? reject(Error('worker failed')) : resolve(result))
  })))
}
function oneWinner(results) {
  assert.equal(results.filter(r => !r.error).length, 1)
  assert.deepEqual(results.find(r => r.error), { error: 'CONFLICT' })
}
test('different keys cannot issue twice or over-return against one version', async t => {
  const { file, run, verify } = fixture(t)
  run(approve)
  oneWinner(await race(file, [issue, { ...issue, key: issue.key + '-other' }]))
  verify(4, 'ISSUED', [5, 2], [0, 0])
  oneWinner(await race(file, [receive(4, 11, 3), receive(4, 11, 3, 'b')]))
  verify(5, 'PARTIAL', [5, 2], [3, 0])
})
test('concurrent identical keys replay one receipt and write one movement', async t => {
  const { file, run, verify } = fixture(t)
  run(approve)
  run(issue)
  const cmd = receive(4, 12, 2)
  const results = await race(file, [cmd, cmd])
  assert.deepEqual(results, Array(2).fill({ id: 1, version: 5, status: 'PARTIAL' }))
  verify(5, 'PARTIAL', [5, 2], [0, 2])
})
test('last two lines race, loser rereads and closes without losing a movement', async t => {
  const { file, run, verify } = fixture(t)
  run(approve)
  run(issue)
  const commands = [receive(4, 11, 5), receive(4, 12, 2, 'b')]
  const results = await race(file, commands)
  oneWinner(results)
  const loser = results.findIndex(r => r.error)
  verify(5, 'PARTIAL', [5, 2], loser === 0 ? [0, 2] : [5, 0])
  const { lineId, amount } = commands[loser].input
  run(receive(5, lineId, amount, 'retry'))
  verify(6, 'CLOSED', [5, 2], [5, 2])
})
