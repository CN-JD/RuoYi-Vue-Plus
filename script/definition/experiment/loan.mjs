// M0.4 test fixture only. Each worker opens a separate database connection.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'

export const definition = JSON.parse(readFileSync(new URL(
  '../../../docs/agent/examples/equipment-loan.application.json', import.meta.url), 'utf8'))
const { actions, inputs } = definition.lifecycle

export function open(file) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout = 10000')
  return db
}

export function seed(db) {
  db.exec(`
    CREATE TABLE loan(id INTEGER PRIMARY KEY, version INTEGER NOT NULL, status TEXT NOT NULL,
      borrower_id INTEGER NOT NULL, purpose TEXT NOT NULL);
    CREATE TABLE line(id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loan(id),
      qty INTEGER NOT NULL CHECK(qty>0), device_code TEXT NOT NULL, UNIQUE(loan_id,device_code));
    CREATE TABLE movement(
      loan_id INTEGER, version INTEGER, line_id INTEGER REFERENCES line(id), kind TEXT,
      amount INTEGER CHECK(amount>0), reference TEXT, PRIMARY KEY(loan_id,version,line_id)
    );
    CREATE UNIQUE INDEX issue_once ON movement(line_id) WHERE kind='issue';
    CREATE TABLE history(loan_id INTEGER, version INTEGER, action TEXT, status TEXT, actor TEXT,
      PRIMARY KEY(loan_id,version));
    CREATE TABLE receipt(actor TEXT, action TEXT, token TEXT, payload TEXT, result TEXT,
      PRIMARY KEY(actor,action,token));
    CREATE VIEW balances AS
      SELECT l.loan_id,l.id,
        SUM(CASE WHEN m.kind='issue' THEN m.amount ELSE 0 END) AS issued,
        SUM(CASE WHEN m.kind='receive' THEN m.amount ELSE 0 END) AS received
      FROM line l LEFT JOIN movement m ON l.id=m.line_id AND l.loan_id=m.loan_id
      GROUP BY l.loan_id,l.id;
    INSERT INTO loan VALUES(1,2,'PENDING',21,'Training'),(2,2,'PENDING',22,'Meeting');
    INSERT INTO line VALUES(11,1,5,'A'),(12,1,2,'B'),(21,2,2,'B');
  `)
}

function requireThat(ok, code) {
  if (!ok) throw Error(code)
}

function movement(db, cmd, next) {
  const { id, action, input } = cmd
  const handler = definition.execution.handlers.byInput[actions[action].input]
  if (handler === 'loan.review') return
  if (handler === 'loan.issue') {
    const inserted = db.prepare(`INSERT INTO movement
      SELECT loan_id, ?, id, 'issue', qty, ? FROM line WHERE loan_id=?`).run(next, input.reference, id)
    requireThat(inserted.changes > 0, 'EMPTY')
    return
  }
  requireThat(handler === 'loan.receive', 'HANDLER')
  const row = db.prepare('SELECT * FROM balances WHERE loan_id=? AND id=?').get(id, input.lineId)
  requireThat(row, 'LINE')
  requireThat(input.amount <= row.issued - row.received, 'EXCESS')
  db.prepare("INSERT INTO movement VALUES(?,?,?,'receive',?,NULL)").run(id, next, input.lineId, input.amount)
  const due = db.prepare('SELECT 1 FROM balances WHERE loan_id=? AND received<issued').get(id)
  return due ? 'outstanding' : 'settled'
}

// Simulated authenticated principals, limited to the three operations under review.
const principals = new Map([['reviewer', ['approve']], ['desk', ['issue', 'receive']]])
export function execute(db, cmd, fault) {
  const { actor, action, key, id, version, input } = cmd
  requireThat(principals.get(actor)?.includes(action), 'DENIED')
  const spec = actions[action]
  const fields = inputs[spec.input].fields
  requireThat(Object.keys(input).every(k => Object.hasOwn(fields, k)), 'INPUT')
  for (const [k, f] of Object.entries(fields)) {
    const v = input[k]
    if (v === undefined && !f.required) continue
    if (f.type === 'integer') requireThat(Number.isSafeInteger(v) && v >= f.min && v <= f.max, 'INPUT')
    if (f.type === 'id') requireThat(Number.isSafeInteger(v) && v > 0, 'INPUT')
    if (f.type === 'string') requireThat(typeof v === 'string' && (!f.nonBlank || v.trim()) &&
      (!f.maxLength || v.length <= f.maxLength), 'INPUT')
  }
  requireThat(new RegExp(definition.execution.idempotency.pattern).test(key), 'KEY')
  const payload = JSON.stringify([id, version, Object.keys(fields).map(k => input[k])])
  db.exec('BEGIN IMMEDIATE')
  try {
    const old = db.prepare('SELECT * FROM receipt WHERE actor=? AND action=? AND token=?').get(actor, action, key)
    if (old) {
      requireThat(old.payload === payload, 'KEY_REUSED')
      db.exec('COMMIT')
      return JSON.parse(old.result)
    }
    const row = db.prepare('SELECT * FROM loan WHERE id=?').get(id)
    requireThat(row && row.version === version, 'CONFLICT')
    requireThat(spec.from.includes(row.status), 'STATE')
    const next = version + 1
    const changed = db.prepare('UPDATE loan SET version=? WHERE id=? AND version=? AND status=?')
      .run(next, id, version, row.status)
    requireThat(changed.changes === 1, 'CONFLICT')
    const outcome = movement(db, cmd, next)
    const status = typeof spec.to === 'string' ? spec.to : spec.to.byOutcome[outcome]
    requireThat(Object.hasOwn(definition.lifecycle.states, status), 'OUTCOME')
    db.prepare('UPDATE loan SET status=? WHERE id=? AND version=?').run(status, id, next)
    db.prepare('INSERT INTO history VALUES(?,?,?,?,?)').run(id, next, action, status, actor)
    const result = { id, version: next, status }
    db.prepare('INSERT INTO receipt VALUES(?,?,?,?,?)').run(actor, action, key, payload, JSON.stringify(result))
    if (fault) throw Error('INJECTED')
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

if (workerData?.loanRace) {
  const { file, command, gate } = workerData
  const db = open(file)
  try {
    parentPort.postMessage('ready')
    requireThat(Atomics.wait(gate, 0, 0, 10000) !== 'timed-out', 'BARRIER_TIMEOUT')
    parentPort.postMessage(execute(db, command))
  } catch (e) {
    parentPort.postMessage({ error: e.message })
  } finally {
    db.close()
  }
}
