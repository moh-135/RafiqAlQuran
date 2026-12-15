import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Eye, Mic, X } from 'lucide-react'
import { getWarshEdition } from '../data/warsh'
import type { WarshEdition } from '../data/warsh-schema'
import { surahLatinName } from '../i18n/surah-latin'
import { getMemorizationAttempts, getSpeechSessionPosition, saveMemorizationAttempt, saveSpeechDispute, type AppSettings, type MemorizationAttempt, type MemorizationMistake, type SpeechSessionPosition } from '../storage'
import { compareArabicWords, normalizeArabicForMatch, type WordComparison } from '../memorization/matcher'
import { compareSpeechAlternatives, interimSpeechComparison, type SpeechAlternative } from '../memorization/speech-matcher'
import { describeSpeechError } from '../memorization/speech-errors'
import { hasLatinLetters, isArabicSpeechAlternative } from '../memorization/orthographic-variants'
import { maskedWordText, measureQuranWord } from '../memorization/masked-word'
import ContinuousSpeechSession from './ContinuousSpeechSession'

const digits = (value: number) => new Intl.NumberFormat(document.documentElement.lang === 'en' ? 'en' : 'ar').format(value)
const splitWords = (text: string) => text.trim().split(/\s+/u).filter(word => Boolean(word) && Boolean(normalizeArabicForMatch(word)))
type RecognitionResultItem = { transcript: string; confidence?: number }
type RecognitionResultEvent = { results: ArrayLike<{ [index: number]: RecognitionResultItem; length?: number; isFinal: boolean }> }
type RecognitionErrorEvent = { error: string }
type RecognitionInstance = { lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number; onresult: ((event: RecognitionResultEvent) => void) | null; onerror: ((event: RecognitionErrorEvent) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void }
type RecognitionConstructor = new () => RecognitionInstance
type SpeechWindow = Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
type Props = { settings: AppSettings | null }

export default function MemorizationTest({ settings }: Props) {
  const [edition, setEdition] = useState<WarshEdition | null>(null)
  const [loadError, setLoadError] = useState('')
  const [surahNumber, setSurahNumber] = useState(1)
  const [firstAyah, setFirstAyah] = useState(1)
  const [lastAyah, setLastAyah] = useState(1)
  const [started, setStarted] = useState(false)
  const [sessionActive, setSessionActive] = useState(false)
  const [verseOffset, setVerseOffset] = useState(0)
  const [wordIndex, setWordIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [manualWordStates, setManualWordStates] = useState<Record<string, 'correct' | 'wrong'>>({})
  const [correctWords, setCorrectWords] = useState(0)
  const [mistakes, setMistakes] = useState<MemorizationMistake[]>([])
  const [totalWords, setTotalWords] = useState(0)
  const [summary, setSummary] = useState<MemorizationAttempt | null>(null)
  const [lastAttempt, setLastAttempt] = useState<MemorizationAttempt | null>(null)
  const [resumePosition, setResumePosition] = useState<SpeechSessionPosition | null>(null)
  const [saving, setSaving] = useState(false)
  const [mode, setMode] = useState<'manual' | 'speech'>('manual')
  const [online, setOnline] = useState(navigator.onLine)
  const [speechSupported, setSpeechSupported] = useState(false)
  const [secureContext, setSecureContext] = useState(window.isSecureContext)
  const [hasWebkitRecognition, setHasWebkitRecognition] = useState(false)
  const [speechActive, setSpeechActive] = useState(false)
  const [speechTranscript, setSpeechTranscript] = useState('')
  const [nonArabicTranscript, setNonArabicTranscript] = useState('')
  const [nonArabicNotice, setNonArabicNotice] = useState('')
  const [speechMatch, setSpeechMatch] = useState<WordComparison | null>(null)
  const [speechNotice, setSpeechNotice] = useState('')
  const [speechError, setSpeechError] = useState<{ code: string; message: string; nextStep: string } | null>(null)
  const [speechSuccess, setSpeechSuccess] = useState(false)
  const [hint, setHint] = useState<{ index: number; text: string } | null>(null)
  const recognitionRef = useRef<RecognitionInstance | null>(null)
  const nonArabicResultCountRef = useRef(0)
  const selectedSurah = edition?.surahs[surahNumber - 1]
  const verses = useMemo(() => selectedSurah?.ayahs.filter(ayah => ayah.ayahNumber >= firstAyah && ayah.ayahNumber <= lastAyah) ?? [], [selectedSurah, firstAyah, lastAyah])
  const currentVerse = verses[verseOffset]
  const currentWords = currentVerse ? splitWords(currentVerse.text) : []

  useEffect(() => {
    void Promise.all([getWarshEdition(), getMemorizationAttempts()])
      .then(([data, attempts]) => { setEdition(data); setLastAttempt(attempts[0] ?? null) })
      .catch(error => setLoadError(error instanceof Error ? error.message : 'تعذر تحميل بيانات التدريب المحفوظة.'))
    void getSpeechSessionPosition().then(position => setResumePosition(position ?? null)).catch(() => setResumePosition(null))
  }, [])

  useEffect(() => {
    const detect = () => {
      setOnline(navigator.onLine)
      const speechWindow = window as SpeechWindow
      const hasSpeechRecognition = !!(speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition)
      setSpeechSupported(hasSpeechRecognition)
      setSecureContext(window.isSecureContext)
      setHasWebkitRecognition(!!speechWindow.webkitSpeechRecognition)
      console.info('[RafiqAlQuran] SpeechRecognition capability', { isSecureContext: window.isSecureContext, webkitSpeechRecognition: !!speechWindow.webkitSpeechRecognition, speechRecognition: !!speechWindow.SpeechRecognition, online: navigator.onLine })
      if (!navigator.onLine && mode === 'speech') {
        recognitionRef.current?.stop(); recognitionRef.current = null
        setSpeechActive(false); setMode('manual'); setSpeechNotice('انقطع الاتصال؛ عاد التدريب إلى الوضع اليدوي دون اتصال.')
      }
    }
    detect()
    window.addEventListener('online', detect); window.addEventListener('offline', detect)
    return () => { window.removeEventListener('online', detect); window.removeEventListener('offline', detect); recognitionRef.current?.stop() }
  }, [mode])

  const begin = () => {
    if (!selectedSurah || firstAyah < 1 || lastAyah < firstAyah || lastAyah > selectedSurah.ayahCount) return
    if (mode === 'speech') { setSummary(null); setSessionActive(true); return }
    setVerseOffset(0); setWordIndex(0); setRevealed(false); setManualWordStates({}); setCorrectWords(0); setMistakes([]); setSummary(null)
    setTotalWords(verses.reduce((sum, verse) => sum + splitWords(verse.text).length, 0))
    setStarted(true)
    setSpeechNotice(''); setSpeechSuccess(false); setSpeechError(null); setSpeechMatch(null); setSpeechTranscript(''); setHint(null)
  }

  const finish = async (nextCorrect: number, nextMistakes: MemorizationMistake[], attemptMode: 'manual' | 'speech' = 'manual') => {
    setSaving(true)
    try {
      const saved = await saveMemorizationAttempt({ mode: attemptMode, surahNumber, firstAyah, lastAyah, totalWords, correctWords: nextCorrect, mistakes: nextMistakes })
      setSummary(saved); setLastAttempt(saved); setStarted(false)
    } catch { setLoadError('تعذر حفظ نتيجة المحاولة على هذا الجهاز.') }
    finally { setSaving(false) }
  }

  const markWord = (known: boolean) => {
    if (!currentVerse || !revealed) return
    const nextCorrect = correctWords + (known ? 1 : 0)
    const nextMistakes = known ? mistakes : [...mistakes, { surahNumber, ayahNumber: currentVerse.ayahNumber, wordIndex, word: currentWords[wordIndex] }]
    setManualWordStates(previous => ({ ...previous, [`${verseOffset}:${wordIndex}`]: known ? 'correct' : 'wrong' }))
    setCorrectWords(nextCorrect); setMistakes(nextMistakes); setRevealed(false)
    const isLastWord = wordIndex === currentWords.length - 1
    const isLastVerse = verseOffset === verses.length - 1
    if (!isLastWord) setWordIndex(wordIndex + 1)
    else if (!isLastVerse) { setVerseOffset(verseOffset + 1); setWordIndex(0) }
    else void finish(nextCorrect, nextMistakes)
  }

  const startSpeechRecognition = (verseText: string, verseAyahNumber = currentVerse?.ayahNumber ?? firstAyah, isLastVerse = verseOffset === verses.length - 1) => {
    const speechWindow = window as SpeechWindow
    const Constructor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
    if (!navigator.onLine || !Constructor || !window.isSecureContext) {
      setSpeechActive(false)
      setSpeechNotice(!navigator.onLine ? 'لا يوجد اتصال؛ استخدم الوضع اليدوي، فهو يعمل دون اتصال.' : !window.isSecureContext ? 'التعرف على الكلام يحتاج سياقًا آمنًا. افتح التطبيق على http://127.0.0.1:4173.' : 'هذا المتصفح لا يدعم التعرف على الكلام؛ افتح التطبيق في Edge أو Chrome.')
      return
    }
    try {
      setSpeechNotice(''); setSpeechError(null); setSpeechTranscript(''); setNonArabicTranscript(''); setNonArabicNotice(''); setSpeechMatch(null); setSpeechSuccess(false); setHint(null)
      const recognition = new Constructor()
      let transcript = ''
      let finalAlternatives: SpeechAlternative[] = []
      let interimAlternatives: SpeechAlternative[] = []
      let failed = false
      const selectedLanguage = 'ar-SA'
      recognition.lang = selectedLanguage
      recognition.continuous = false
      recognition.interimResults = true
      recognition.maxAlternatives = 5
      recognition.onresult = event => {
        const results = Array.from(event.results)
        const collect = (final: boolean) => results.filter(result => result.isFinal === final).flatMap(result => Array.from({ length: result.length ?? (result[0] ? 1 : 0) }, (_, index) => result[index]).filter((item): item is RecognitionResultItem => !!item?.transcript).map(item => ({ transcript: item.transcript, confidence: item.confidence })))
        finalAlternatives = collect(true)
        interimAlternatives = collect(false)
        const available = finalAlternatives.length ? finalAlternatives : interimAlternatives
        const foreign = available.filter(item => hasLatinLetters(item.transcript))
        const arabic = available.filter(item => isArabicSpeechAlternative(item.transcript))
        if (foreign.length) {
          nonArabicResultCountRef.current++
          setNonArabicTranscript(foreign.map(item => item.transcript).join(' · '))
          setNonArabicNotice(nonArabicResultCountRef.current >= 2 ? 'لغة التعرف ليست عربية. تحقق من لغة التعرف في الإعدادات، ثم من لغة التعرف على الكلام في إعدادات Microsoft Edge.' : 'لغة التعرف ليست عربية، تحقق من الإعدادات.')
        }
        transcript = arabic[0]?.transcript ?? '' // transient display only; no transcript is written to persistent storage
        setSpeechTranscript(transcript)
        if (arabic.length) setSpeechMatch(interimSpeechComparison(verseText, arabic, settings?.speechSensitivity ?? 'medium'))
        else setSpeechMatch(null)
        console.info('[RafiqAlQuran] SpeechRecognition result', { lang: selectedLanguage, resultCount: event.results.length, alternatives: available.length, interim: interimAlternatives.length > 0, final: finalAlternatives.length > 0 })
      }
      recognition.onerror = event => {
        failed = true
        const details = describeSpeechError(event.error)
        setSpeechActive(false); setSpeechError({ code: event.error, ...details }); setWordIndex(0); setRevealed(false)
        console.warn('[RafiqAlQuran] SpeechRecognition error', { code: event.error, isSecureContext: window.isSecureContext, webkitSpeechRecognition: !!speechWindow.webkitSpeechRecognition, lang: selectedLanguage })
      }
      recognition.onend = async () => {
        recognitionRef.current = null; setSpeechActive(false)
        const finalArabic = finalAlternatives.filter(item => isArabicSpeechAlternative(item.transcript))
        const settledAlternatives = finalArabic.length ? finalArabic : interimAlternatives.filter(item => isArabicSpeechAlternative(item.transcript))
        if (failed || !settledAlternatives.length) {
          if (!failed && nonArabicResultCountRef.current > 0) return
          if (!failed) {
            const details = describeSpeechError('no-speech')
            setSpeechError({ code: 'no-speech', ...details })
            console.warn('[RafiqAlQuran] SpeechRecognition error', { code: 'no-speech', isSecureContext: window.isSecureContext, webkitSpeechRecognition: !!speechWindow.webkitSpeechRecognition, lang: selectedLanguage })
          }
          return
        }
        const matched = compareSpeechAlternatives(verseText, settledAlternatives, settings?.speechSensitivity ?? 'medium')
        const comparison = matched?.comparison ?? compareArabicWords(verseText, transcript)
        if (comparison.errorCount > 0) await new Promise(resolve => window.setTimeout(resolve, 650))
        console.info('[RafiqAlQuran] SpeechRecognition comparison', { lang: selectedLanguage, correctWords: comparison.correctCount, errorCount: comparison.errorCount })
        setSpeechMatch(comparison); setSpeechSuccess(comparison.errorCount === 0 && comparison.uncertainCount === 0)
        if (comparison.errorCount === 0 && comparison.uncertainCount === 0) {
          const nextCorrect = correctWords + splitWords(verseText).length
          setCorrectWords(nextCorrect)
          if (isLastVerse) void finish(nextCorrect, mistakes, 'speech')
        } else if (comparison.errorCount === 0 && comparison.uncertainCount > 0) {
          setSpeechNotice('بعض الكلمات قريبة من المتوقع وليست خطأً مؤكدًا. راجع الكلمات المظللة واختر «هذا صحيح» إن وافقت.')
        } else {
          const newMistakes: MemorizationMistake[] = [
            ...comparison.expectedWords.filter(word => word.state === 'substitution' || word.state === 'missing').map(word => ({ surahNumber, ayahNumber: verseAyahNumber, wordIndex: word.index, word: word.expected, ...(word.heard ? { heard: word.heard } : {}) })),
          ]
          setMistakes(previous => [...previous, ...newMistakes])
          if (settings?.saveSpeechDisputes && matched) {
            for (const word of comparison.expectedWords.filter(item => item.state !== 'correct')) {
              void saveSpeechDispute({ surahNumber, ayahNumber: verseAyahNumber, expectedWord: word.expected, alternatives: matched.alternatives.slice(0, 5).map(item => ({ text: item.transcript.trim().split(/\s+/u)[word.index] ?? '', ...(item.confidence === undefined ? {} : { confidence: item.confidence }) })).filter(item => item.text), decision: word.state === 'uncertain' ? 'uncertain' : 'rejected', sensitivity: settings.speechSensitivity ?? 'medium', userAccepted: null })
            }
          }
          setSpeechNotice('تعذر تأكيد بعض الكلمات. راجع العلامات الحمراء، ويمكنك إعادة المحاولة أو المتابعة يدويًا.')
        }
      }
      recognitionRef.current = recognition
      setSpeechActive(true)
      console.info('[RafiqAlQuran] SpeechRecognition start', { lang: recognition.lang, isSecureContext: window.isSecureContext, webkitSpeechRecognition: !!speechWindow.webkitSpeechRecognition })
      recognition.start()
    } catch (error) {
      setSpeechActive(false); setWordIndex(0); setRevealed(false)
      const code = error instanceof DOMException && error.name === 'NotAllowedError' ? 'not-allowed' : error instanceof Error ? error.name : 'unknown'
      setSpeechError({ code, ...describeSpeechError(code) })
      console.warn('[RafiqAlQuran] SpeechRecognition error', { code, isSecureContext: window.isSecureContext, webkitSpeechRecognition: !!speechWindow.webkitSpeechRecognition, lang: 'ar-SA' })
    }
  }

  const startNextSpeechVerse = () => {
    const nextVerse = verses[verseOffset + 1]
    if (!nextVerse) return
    setVerseOffset(verseOffset + 1); setWordIndex(0); setRevealed(false); setSpeechMatch(null); setSpeechTranscript(''); setSpeechSuccess(false); setHint(null)
    startSpeechRecognition(nextVerse.text, nextVerse.ayahNumber, verseOffset + 1 === verses.length - 1)
  }

  const revealHint = (nextWord: boolean) => {
    const comparison = speechMatch
    const errorIndex = comparison?.expectedWords.find(word => word.state !== 'correct')?.index ?? 0
    const index = nextWord ? Math.min(errorIndex + 1, currentWords.length - 1) : errorIndex
    const word = currentWords[index] ?? ''
    setHint({ index, text: nextWord ? word : Array.from(word)[0] ?? '' })
  }

  const acceptUncertainWord = (index: number) => {
    if (!speechMatch || speechMatch.expectedWords[index]?.state !== 'uncertain') return
    const expectedWords = speechMatch.expectedWords.map((word, wordIndex) => wordIndex === index ? { ...word, state: 'correct' as const } : word)
    const nextMatch = { ...speechMatch, expectedWords, correctCount: speechMatch.correctCount + 1, uncertainCount: Math.max(0, speechMatch.uncertainCount - 1) }
    setSpeechMatch(nextMatch)
    const item = speechMatch.expectedWords[index]
    if (settings?.saveSpeechDisputes && currentVerse) void saveSpeechDispute({ surahNumber, ayahNumber: currentVerse.ayahNumber, expectedWord: item.expected, alternatives: item.heard ? [{ text: item.heard }] : [], decision: 'accepted', sensitivity: settings.speechSensitivity ?? 'medium', userAccepted: true })
    const isConfirmed = nextMatch.errorCount === 0 && nextMatch.uncertainCount === 0
    setSpeechSuccess(isConfirmed)
    if (isConfirmed && currentVerse) {
      const nextCorrect = correctWords + currentWords.length
      setCorrectWords(nextCorrect)
      if (verseOffset === verses.length - 1) void finish(nextCorrect, mistakes, 'speech')
    }
  }

  const startManualRetry = () => { setMode('manual'); setSpeechNotice(''); setSpeechError(null); setSpeechMatch(null); setSpeechTranscript(''); setSpeechSuccess(false); setWordIndex(0); setRevealed(false); setHint(null) }

  const maskLevel = settings?.memorizationMaskLevel ?? 'full'
  const quranFontSize = 29 * (settings?.fontScale ?? 1)

  return <section className="memorization-workspace">
    <div className="section-heading"><div className="eyebrow"><span className="eyebrow-line"/> تدريب هادئ ومحفوظ محليًا</div><h1>اختبار الحفظ</h1><p>الوضع اليدوي يعمل دون اتصال. أخفِ الآية، ثم اكشف الكلمات وقيّم إجابتك بنفسك.</p></div>
    <div className="memorization-disclaimer" role="note"><strong>تنبيه حول التصحيح الآلي</strong><p>أي مطابقة آلية مساعدة قد تخطئ، خصوصًا في المدود والتسهيل والتشكيل، ولا تحل محل معلّم متقن. لا يصدر التطبيق حكمًا شرعيًا على القراءة.</p><p>وضع التعرف على الكلام اختياري ويتطلب اتصالًا؛ يُرسل الصوت لمعالجته عبر خدمة التعرف التي يوفرها المتصفح. لا يحفظ التطبيق أي تسجيل صوتي.</p></div>
    {loadError && <p className="memorization-status" role="status">{loadError}</p>}
    {!started && !summary && !sessionActive && <div className="panel memorization-setup">
      <div className="memorization-modes" role="group" aria-label="طريقة التسميع"><button aria-pressed={mode === 'manual'} className={mode === 'manual' ? 'selected' : ''} onClick={() => setMode('manual')}>يدوي · دون اتصال</button><button aria-pressed={mode === 'speech'} className={mode === 'speech' ? 'selected' : ''} disabled={!online || !speechSupported || !secureContext} onClick={() => setMode('speech')}><Mic size={17}/> التعرف على الكلام</button></div>
      <p className="speech-availability">{!speechSupported ? 'هذا المتصفح لا يدعم التعرف على الكلام؛ افتح التطبيق في Edge أو Chrome.' : !secureContext ? 'التعرف على الكلام يحتاج سياقًا آمنًا؛ افتح التطبيق على http://127.0.0.1:4173.' : !online ? 'التعرف الصوتي يحتاج اتصالًا؛ الوضع اليدوي متاح دون اتصال.' : 'التعرف الصوتي يحتاج اتصالًا وإذن الميكروفون، ويُعالج الصوت عبر خدمة المتصفح. اللغة ثابتة على العربية السعودية (ar-SA).'}</p>
      <label>السورة<select aria-label="سورة الاختبار" value={surahNumber} onChange={event => { setSurahNumber(Number(event.target.value)); setFirstAyah(1); setLastAyah(1) }}>{edition?.surahs.map(surah => <option key={surah.number} value={surah.number}>{digits(surah.number)} · {surah.nameArabic}{document.documentElement.lang === 'en' ? ` (${surahLatinName(surah.number)})` : ''}</option>)}</select></label>
      <label>من الآية<select aria-label="أول آية" value={firstAyah} onChange={event => { const number = Number(event.target.value); setFirstAyah(number); if (lastAyah < number) setLastAyah(number) }}>{selectedSurah?.ayahs.map(ayah => <option key={ayah.ayahNumber} value={ayah.ayahNumber}>{digits(ayah.ayahNumber)}</option>)}</select></label>
      <label>إلى الآية<select aria-label="آخر آية" value={lastAyah} onChange={event => setLastAyah(Number(event.target.value))}>{selectedSurah?.ayahs.filter(ayah => ayah.ayahNumber >= firstAyah).map(ayah => <option key={ayah.ayahNumber} value={ayah.ayahNumber}>{digits(ayah.ayahNumber)}</option>)}</select></label>
      <button className="primary-button memorization-begin" onClick={begin} disabled={!edition || !verses.length || (mode === 'speech' && (!online || !speechSupported || !secureContext))}><Eye size={18}/> {mode === 'manual' ? 'ابدأ التسميع اليدوي' : 'ابدأ التسميع بالتعرف الصوتي'}</button>
      {!edition && !loadError && <p role="status">جارٍ تحميل نص ورش من النسخة المحلية…</p>}
      {lastAttempt && <p className="last-attempt">آخر نتيجة محفوظة: {digits(lastAttempt.correctWords)} من {digits(lastAttempt.totalWords)} كلمة · {new Date(lastAttempt.endedAt).toLocaleDateString('ar')}</p>}
      {resumePosition && <button className="outline-button" onClick={() => { setSurahNumber(resumePosition.surahNumber); setFirstAyah(resumePosition.firstAyah); setLastAyah(resumePosition.lastAyah); setMode('speech'); setSessionActive(true); setSummary(null) }}>استئناف الجلسة المحفوظة · السورة {digits(resumePosition.surahNumber)} · الآية {digits(resumePosition.ayahNumber)}</button>}
    </div>}
    {sessionActive && selectedSurah && <ContinuousSpeechSession verses={verses} surahNumber={surahNumber} firstAyah={firstAyah} lastAyah={lastAyah} settings={settings} onClose={() => { setSessionActive(false); setSummary(null) }} onSaved={attempt => { setLastAttempt(attempt) }}/ >}
    {started && currentVerse && <div className="panel memorization-session">
      <div className="memorization-session-heading"><strong>{selectedSurah?.nameArabic}{selectedSurah && document.documentElement.lang === 'en' ? ` (${surahLatinName(selectedSurah.number)})` : ''} · الآية {digits(currentVerse.ayahNumber)}</strong><span>الكلمة {digits(wordIndex + 1)} من {digits(currentWords.length)}</span></div>
      <p className="memorization-prompt">{mode === 'manual' ? 'استمع إلى نفسك واقرأ من حفظك، ثم اكشف الكلمة التالية للتحقق.' : 'ابدأ القراءة بصوت واضح. ستظهر الكلمات التي يتعرف عليها المتصفح تدريجيًا.'}</p>
      {mode === 'manual' ? <div className="manual-verse-text" dir="rtl" lang="ar" aria-label="?? ?????" style={{ fontSize: `${quranFontSize}px` }}>
        {currentWords.map((word, index) => {
          const state = manualWordStates[`${verseOffset}:${index}`]
          const visible = Boolean(state) || revealed && index === wordIndex
          const shown = maskedWordText(word, maskLevel, index, visible)
          const width = visible ? undefined : measureQuranWord(word, quranFontSize) + quranFontSize * 0.16
          const maskLabel = maskLevel === 'first-word' && index === 0 ? '\u0643\u0644\u0645\u0629 \u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0622\u064a\u0629' : `\u0627\u0644\u062d\u0631\u0641 \u0627\u0644\u0623\u0648\u0644 \u0645\u0646 \u0627\u0644\u0643\u0644\u0645\u0629 ${index + 1}`
          return <Fragment key={`${currentVerse.ayahNumber}-${index}`}><span className={`manual-verse-word ${state ?? ''} ${revealed && index === wordIndex ? 'current' : ''} ${shown ? '' : 'masked-word-placeholder'}`} dir="rtl" lang="ar" aria-hidden={!visible && maskLevel !== 'first-letter' && !(maskLevel === 'first-word' && index === 0)} aria-label={!visible && shown ? maskLabel : undefined} style={width ? { width: `${width}px` } : undefined}>{shown}</span>{' '}</Fragment>
        })}
      </div> : <div className="hidden-verse speech-word-flow" dir="rtl" lang="ar" aria-label="????? ?????">
        {currentWords.map((word, index) => {
          const result = speechMatch?.expectedWords[index]
          const visible = result?.state !== 'missing' && Boolean(result?.heard) || hint?.index === index
          const displayWord = hint?.index === index ? hint.text : visible ? word : maskedWordText(word, maskLevel, index, false)
          const width = visible || displayWord ? undefined : measureQuranWord(word, quranFontSize)
          const wordClass = result?.state === 'correct' ? 'revealed-word speech-correct' : result?.state === 'uncertain' ? 'revealed-word speech-uncertain' : 'revealed-word speech-wrong'
          return <Fragment key={`${currentVerse.ayahNumber}-${index}`}><span dir="rtl" lang="ar" aria-hidden={!visible && !displayWord} className={visible ? wordClass : displayWord ? 'hidden-word mask-hint' : 'hidden-word masked-word-placeholder'} style={width ? { width: `${width}px` } : undefined}>{displayWord}</span>{' '}{settings?.showComparisonDetails && visible && result && <small className="comparison-detail" dir="rtl" lang="ar"><span>???????: {result.heard ?? '?'}</span><span>????????: {result.heardNormalized ?? '?'}</span><span>???????: {result.expected}</span><span>????? ???????: {result.expectedNormalized ?? '?'}</span><span>???????: {result.editDistance ?? '?'}</span><span>???????: {result.rule ?? '?'}</span></small>}</Fragment>
        })}
      </div>}
      {mode === 'manual' && (!revealed ? <button className="primary-button memorization-reveal" onClick={() => setRevealed(true)}>كشف الكلمة التالية</button> : <div className="memorization-markers"><button className="correct-answer" onClick={() => markWord(true)}><Check size={19}/> عرفتها</button><button className="wrong-answer" onClick={() => markWord(false)}><X size={19}/> أخطأت</button></div>)}
      {mode === 'speech' && <div className="speech-controls"><p role="status">{speechActive ? 'أستمع الآن…' : speechNotice || (speechSuccess ? 'تعرّف المتصفح على كلمات الآية؛ يمكنك الانتقال للآية التالية.' : 'الصوت لا يُحفظ في التطبيق.')}</p>{speechError && <div className="speech-error" role="alert"><strong>{speechError.message}</strong><span>{speechError.nextStep}</span><small className="speech-diagnostic">رمز الخطأ: {speechError.code} · سياق آمن: {secureContext ? 'نعم' : 'لا'} · webkitSpeechRecognition: {hasWebkitRecognition ? 'موجود' : 'غير موجود'}</small></div>}{speechTranscript && <p className="speech-transcript">ما تعرّف عليه المتصفح: {speechTranscript}</p>}{nonArabicTranscript && <div className="speech-non-arabic" role="status"><strong>لغة التعرف ليست عربية، تحقق من الإعدادات.</strong><span>ما التقطه المتصفح (مستبعد من المقارنة): {nonArabicTranscript}</span>{nonArabicResultCountRef.current >= 2 && <small>{nonArabicNotice} في Edge: افتح Settings → Languages وتحقق من Speech recognition language.</small>}</div>}{!speechActive && speechMatch?.expectedWords.some(word => word.state === 'uncertain') && <div className="speech-uncertain-actions">{speechMatch.expectedWords.filter(word => word.state === 'uncertain').map(word => <button key={word.index} className="uncertain-confirm" onClick={() => acceptUncertainWord(word.index)}>هذا صحيح: <span>{word.expected}</span></button>)}</div>}{speechActive && <button className="outline-button" onClick={() => recognitionRef.current?.stop()}>إيقاف الاستماع</button>}{!speechActive && speechSuccess && verseOffset < verses.length - 1 && <button className="primary-button" onClick={startNextSpeechVerse}>ابدأ الآية التالية</button>}{!speechActive && !speechSuccess && <div className="speech-hints"><button className="outline-button" onClick={() => revealHint(false)}>تلميح: أول حرف</button><button className="outline-button" onClick={() => revealHint(true)}>كشف الكلمة التالية</button><button className="outline-button" onClick={() => currentVerse && startSpeechRecognition(currentVerse.text, currentVerse.ayahNumber, verseOffset === verses.length - 1)}>إعادة المحاولة</button><button className="outline-button" onClick={startManualRetry}>المتابعة يدويًا</button></div>}</div>}
      {speechNotice && <p className="memorization-status" role="status">{speechNotice}</p>}
      <div className="memorization-counter">صحيحة حتى الآن: {digits(correctWords)} · أخطاء مسجلة: {digits(mistakes.length)}</div>
    </div>}
    {saving && <p className="memorization-status" role="status">جارٍ حفظ النتيجة محليًا…</p>}
    {summary && <div className="panel memorization-summary" role="status"><h2>انتهت المحاولة</h2><p>تذكرت {digits(summary.correctWords)} من {digits(summary.totalWords)} كلمة. سجّلت {digits(summary.mistakes.length)} موضعًا للمراجعة الذاتية.</p>{summary.mistakes.filter(item => summary.mode !== 'speech' || item.heard).length > 0 && <div><strong>الكلمات التي اخترت مراجعتها</strong><ul>{summary.mistakes.filter(item => summary.mode !== 'speech' || item.heard).map((item, index) => <li key={`${item.ayahNumber}-${item.wordIndex}-${index}`}>الآية {digits(item.ayahNumber)}: <span className="wrong-word" dir="rtl" lang="ar">{item.word}</span></li>)}</ul></div>}<button className="outline-button" onClick={() => { setSummary(null); setStarted(false) }}>محاولة جديدة</button></div>}
  </section>
}

