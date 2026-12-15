import { createHash, webcrypto } from 'node:crypto'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { evaluateReviewApproval, validateReviewStateExport } from '../../src/review/review-state.ts'

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto })
const text = 'وَرش'
const fingerprint = createHash('sha256').update(JSON.stringify([[1, text]])).digest('hex').toUpperCase()
const checksums = { schemaVersion: 1, source: { responseSha256: 'baseline-response' }, expectedSurahs: 1, surahs: [{ number: 1, sha256: fingerprint }] }
const originalFetch = globalThis.fetch
globalThis.fetch = (async () => new Response(JSON.stringify(checksums), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch
const edition = { id: 'warsh-nafi-al-azraq', source: { editionId: '4', version: 'edition 4' }, surahs: [{ number: 1, ayahCount: 1, ayahs: [{ surahNumber: 1, ayahNumber: 1, text }] }] }
const review = { surahReviews: [{ surahNumber: 1, reviewedAt: '2026-01-01T00:00:00.000Z' }], ayahNotes: [], ignoredFindings: [] }
const exportState = { schema: 'rafiq-warsh-review-state/v1', edition: { id: edition.id, editionId: '4', version: 'edition 4' }, checksums: { manifestVersion: 1, responseSha256: 'baseline-response', surahs: [{ number: 1, sha256: fingerprint }] }, review }
after(() => { globalThis.fetch = originalFetch })

test('review-state import accepts the matching checksum and rejects a different fingerprint without changing data', async () => {
  const valid = await validateReviewStateExport(exportState, edition as never)
  assert.equal(valid.ok, true)
  const changed = structuredClone(exportState)
  changed.checksums.responseSha256 = 'different-text'
  const rejected = await validateReviewStateExport(changed, edition as never)
  assert.equal(rejected.ok, false)
  if (!rejected.ok) assert.match(rejected.reason, /بصمة النص/u)
})

test('approval validity is revoked only for surahs whose live text fingerprint changed', async () => {
  const approval = { schemaVersion: 1, reviewedBy: 'Reviewer', approvedAt: '2026-01-01T00:00:00.000Z', editionVersion: 'edition 4', textFingerprint: 'baseline-response', surahs: [{ surahNumber: 1, reviewedAt: '2026-01-01T00:00:00.000Z', textFingerprint: fingerprint }] }
  const current = await evaluateReviewApproval(approval, edition as never)
  assert.deepEqual([...current.validSurahs], [1])
  const editedEdition = structuredClone(edition)
  editedEdition.surahs[0].ayahs[0].text += ' changed'
  const stale = await evaluateReviewApproval(approval, editedEdition as never)
  assert.deepEqual([...stale.validSurahs], [])
  assert.deepEqual(stale.staleSurahs, [1])
})

test('approval command rejects a mismatched import and does not generate approval output', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'rafiq-review-state-'))
  try {
    const input = join(directory, 'mismatched.json')
    await writeFile(input, JSON.stringify({ schema: 'rafiq-warsh-review-state/v1', checksums: { responseSha256: 'not-current' } }))
    const result = spawnSync(process.execPath, [resolve('scripts/review-approve.mjs'), input, '--reviewer', 'Test reviewer'], { cwd: process.cwd(), encoding: 'utf8' })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /does not match the current Warsh data/u)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
