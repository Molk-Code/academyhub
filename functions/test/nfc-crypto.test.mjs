// SUN/SDM crypto for NTAG 424 DNA (functions/src/nfc.ts), AES mode.
//
// The vectors are the AN12196 examples ("page 12" and "page 18", zero keys) as
// quoted in the open-source sdm-backend test suite (tests/test_libsdm.py,
// github.com/nfc-developer/sdm-backend, which is not affiliated with NXP).
// They were NOT checked against the AN12196 PDF itself, so they are
// second-hand; a test with a real tag is still required.
//   npm --prefix functions run build && node --test functions/test/nfc-crypto.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.GCLOUD_PROJECT ||= 'demo-cineforge'
const { decryptPiccData, verifySdmMac, sdmMac, keyFromHex } = await import('../lib/nfc.js')

const ZERO = keyFromHex('00000000000000000000000000000000')

test('AN12196 p.12: PICCData decrypts to UID 04DE5F1EACC040, counter 61; MAC over empty input', () => {
  const picc = decryptPiccData(ZERO, 'EF963FF7828658A599F3041510671E88')
  assert.deepEqual(picc, { uid: '04DE5F1EACC040', counter: 61 })
  assert.equal(sdmMac(ZERO, picc).toString('hex').toUpperCase(), '94EED9EE65337086')
  assert.equal(verifySdmMac(ZERO, picc, '94EED9EE65337086'), true)
  assert.equal(verifySdmMac(ZERO, picc, '94eed9ee65337086'), true, 'hex case does not matter')
})

test('AN12196 p.18: PICCData decrypts to UID 04958CAA5C5E80, counter 8; MAC over the "<enc>&cmac=" ASCII', () => {
  const picc = decryptPiccData(ZERO, 'FD91EC264309878BE6345CBE53BADF40')
  assert.deepEqual(picc, { uid: '04958CAA5C5E80', counter: 8 })
  assert.equal(verifySdmMac(ZERO, picc, 'ECC1E7F6C6C73BF6', 'CEE9A53E3E463EF1F459635736738962&cmac='), true)
})

test('rejects a wrong MAC, a wrong key, another counter and malformed input', () => {
  const picc = decryptPiccData(ZERO, 'EF963FF7828658A599F3041510671E88')
  assert.equal(verifySdmMac(ZERO, picc, '94EED9EE65337087'), false)
  assert.equal(verifySdmMac(ZERO, { ...picc, counter: 62 }, '94EED9EE65337086'), false)
  const other = keyFromHex('000102030405060708090A0B0C0D0E0F')
  assert.equal(verifySdmMac(other, picc, '94EED9EE65337086'), false)
  // Wrong meta key: the plaintext isn't a well-formed PICCData
  assert.equal(decryptPiccData(other, 'EF963FF7828658A599F3041510671E88'), null)
  assert.equal(decryptPiccData(ZERO, 'nothex'), null)
  assert.equal(verifySdmMac(ZERO, picc, '94EED9EE6533'), false)
  assert.equal(keyFromHex('abc'), null)
})
