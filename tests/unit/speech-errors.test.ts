import test from 'node:test'
import assert from 'node:assert/strict'
import { describeSpeechError } from '../../src/memorization/speech-errors.ts'

const cases = [
  ['not-allowed', /الميكروفون/, /Windows/],
  ['service-not-allowed', /خدمة التعرف/, /الكلام عبر الإنترنت/],
  ['network', /الشبكة/, /VPN/],
  ['audio-capture', /صوت الميكروفون/, /ميكروفونًا آخر/],
  ['no-speech', /كلامًا واضحًا/, /غير مكتوم/],
  ['language-not-supported', /لغة التعرف/, /ar-SA/],
  ['aborted', /أُوقف التعرف/, /الوضع اليدوي/],
] as const

for (const [code, message, nextStep] of cases) {
  test(`speech error ${code} has a distinct Arabic explanation and action`, () => {
    const details = describeSpeechError(code)
    assert.match(details.message, message)
    assert.match(details.nextStep, nextStep)
  })
}

test('unknown speech errors retain a useful fallback', () => {
  const details = describeSpeechError('unexpected-error')
  assert.match(details.message, /المتصفح/)
  assert.match(details.nextStep, /الوضع اليدوي/)
})
