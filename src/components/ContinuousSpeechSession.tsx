import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronUp, Eye, Mic, Pause, Play, RotateCcw, SkipForward, Square } from 'lucide-react'
import { clearSpeechSessionPosition, getSpeechSessionPosition, saveMemorizationAttempt, saveSpeechDispute, saveSpeechSessionPosition, updateMemorizationAttempt, type AppSettings, type MemorizationAttempt, type SpeechSensitivity } from '../storage'
import type { WarshAyah } from '../data/warsh-schema'
import { advanceSessionTokens, buildSessionSummary, retryPolicy, skipExpectedWord, startContinuousSession, type SessionStep } from '../memorization/continuous-session'
import { compareArabicWord, recognizedSpeechTokens } from '../memorization/matcher'
import { hasLatinLetters, isArabicSpeechAlternative } from '../memorization/orthographic-variants'
import type { SpeechAlternative } from '../memorization/speech-matcher'
import { describeSpeechError } from '../memorization/speech-errors'
import { compareSpeechAlternatives } from '../memorization/speech-matcher'
import { maskedWordText, measureQuranWord } from '../memorization/masked-word'

type RecognitionItem = { transcript: string; confidence?: number }
type RecognitionResult = { length?: number; isFinal: boolean; [index: number]: RecognitionItem }
type RecognitionEvent = { resultIndex?: number; results: ArrayLike<RecognitionResult> }
type Recognition = { lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number; onresult: ((event: RecognitionEvent) => void) | null; onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null; start: () => void; stop: () => void }
type Constructor = new () => Recognition
type SpeechWindow = Window & { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor }

export default function ContinuousSpeechSession({ verses, surahNumber, firstAyah, lastAyah, settings, onClose, onSaved }: { verses: WarshAyah[]; surahNumber: number; firstAyah: number; lastAyah: number; settings: AppSettings | null; onClose: () => void; onSaved: (attempt: MemorizationAttempt) => void }) {
  const [session, setSession] = useState<SessionStep>(() => startContinuousSession(verses))
  const sessionRef = useRef(session)
  const [active, setActive] = useState(false)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState('')
  const [nonArabicTranscript, setNonArabicTranscript] = useState('')
  const [languageWarning, setLanguageWarning] = useState('')
  const [interim, setInterim] = useState<SpeechAlternative[]>([])
  const [silence, setSilence] = useState(false)
  const [summary, setSummary] = useState<MemorizationAttempt | null>(null)
  const [comparisonDetail, setComparisonDetail] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [restored, setRestored] = useState(false)
  const recognitionRef = useRef<Recognition | null>(null)
  const activeRef = useRef(false)
  const restartCountRef = useRef(0)
  const nonArabicResultCountRef = useRef(0)
  const lastRestartRef = useRef(0)
  const startTimerRef = useRef<number | null>(null)
  const silenceTimerRef = useRef<number | null>(null)
  const eventWordsRef = useRef<string[]>([])
  const processedResultCountRef = useRef(0)
  const startedAtRef = useRef(Date.now())
  const autoScrollRef = useRef<HTMLDivElement | null>(null)
  const sensitivity: SpeechSensitivity = settings?.speechSensitivity ?? 'medium'
  const current = session.words[session.ayahIndex]
  const silenceSeconds = settings?.speechSilenceSeconds ?? 6

  const updateSession = (next: SessionStep) => {
    sessionRef.current = next; setSession(next)
    const ayah = next.words[next.ayahIndex]
    if (restored && ayah && !next.finished) void saveSpeechSessionPosition({ surahNumber, firstAyah: next.words[0]?.number ?? firstAyah, lastAyah: next.words[next.words.length - 1]?.number ?? lastAyah, ayahNumber: ayah.number, wordIndex: next.wordIndex })
  }
  const clearTimers = () => {
    if (startTimerRef.current !== null) window.clearTimeout(startTimerRef.current)
    if (silenceTimerRef.current !== null) window.clearTimeout(silenceTimerRef.current)
    startTimerRef.current = null; silenceTimerRef.current = null
  }
  const armSilenceTimer = () => {
    if (silenceTimerRef.current !== null) window.clearTimeout(silenceTimerRef.current)
    setSilence(false)
    silenceTimerRef.current = window.setTimeout(() => setSilence(true), silenceSeconds * 1000)
  }

  const saveAndFinish = async (state: SessionStep) => {
    if (summary || saving) return
    activeRef.current = false; setActive(false); clearTimers(); recognitionRef.current?.stop(); recognitionRef.current = null
    void clearSpeechSessionPosition()
    setSaving(true)
    const report = buildSessionSummary(state)
    const mistakes = report.failedAyahs.flatMap(item => item.words.map(word => ({ surahNumber, ayahNumber: item.ayahNumber, wordIndex: Math.max(0, state.words.find(ayah => ayah.number === item.ayahNumber)?.words.findIndex(entry => entry.expected === word) ?? 0), word })))
    try {
      const saved = await saveMemorizationAttempt({ mode: 'speech', surahNumber, firstAyah: state.words[0]?.number ?? firstAyah, lastAyah: state.words[state.words.length - 1]?.number ?? lastAyah, totalWords: state.words.reduce((total, ayah) => total + ayah.words.filter(word => word.expected).length, 0), correctWords: report.correct, mistakes, sessionStats: { completedAyahs: report.completedAyahs, wrong: report.wrong, near: report.near } })
      setSummary(saved); onSaved(saved)
    } catch { setError('تعذر حفظ الملخص محليًا؛ يمكنك تصدير أو تدوين النتيجة قبل إغلاق الجلسة.') }
    finally { setSaving(false) }
  }

  const beginListening = () => {
    const w = window as SpeechWindow
    const Speech = w.SpeechRecognition ?? w.webkitSpeechRecognition
    if (!Speech || !navigator.onLine || !window.isSecureContext) { setError('تعذر بدء التعرف. تحقق من الاتصال ودعم المتصفح، ويمكنك إغلاق الجلسة.'); return }
    if (!activeRef.current || sessionRef.current.finished || recognitionRef.current) return
    const positionAyah = sessionRef.current.words[sessionRef.current.ayahIndex]
    if (restored && positionAyah) void saveSpeechSessionPosition({ surahNumber, firstAyah: sessionRef.current.words[0]?.number ?? firstAyah, lastAyah: sessionRef.current.words[sessionRef.current.words.length - 1]?.number ?? lastAyah, ayahNumber: positionAyah.number, wordIndex: sessionRef.current.wordIndex })
    try {
      const recognition = new Speech()
      recognition.lang = 'ar-SA'
      recognition.continuous = true
      recognition.interimResults = true
      recognition.maxAlternatives = 5
      recognition.onresult = event => {
        const results = Array.from(event.results)
        const resultStart = event.resultIndex ?? 0
        const newest = results.slice(Math.max(0, resultStart))
        const rawLive = newest.flatMap(result => Array.from({ length: result.length ?? (result[0] ? 1 : 0) }, (_, i) => result[i]).filter((item): item is RecognitionItem => !!item?.transcript).map(item => ({ transcript: item.transcript, confidence: item.confidence })))
        const foreign = rawLive.filter(item => hasLatinLetters(item.transcript))
        if (foreign.length) {
          nonArabicResultCountRef.current++
          setNonArabicTranscript(foreign.map(item => item.transcript).join(' · '))
          setLanguageWarning(nonArabicResultCountRef.current >= 2 ? 'لغة التعرف ليست عربية. تحقق من لغة التعرف في الإعدادات، ثم من لغة التعرف على الكلام في إعدادات Microsoft Edge.' : 'لغة التعرف ليست عربية، تحقق من الإعدادات.')
        }
        const live = rawLive.filter(item => isArabicSpeechAlternative(item.transcript))
        const finalResults = newest.filter(result => result.isFinal)
        setInterim(live)
        if (live.length) {
          armSilenceTimer()
        }
        for (const result of finalResults) {
          const alternatives: SpeechAlternative[] = Array.from({ length: result.length ?? (result[0] ? 1 : 0) }, (_, i) => result[i]).filter((item): item is RecognitionItem => !!item?.transcript && isArabicSpeechAlternative(item.transcript)).map(item => ({ transcript: item.transcript, confidence: item.confidence }))
          if (!alternatives.length) continue
          const activeAyah = sessionRef.current.words[sessionRef.current.ayahIndex]
          const bestAlternative = activeAyah ? compareSpeechAlternatives(activeAyah.text, alternatives, sensitivity) : null
          const primary = bestAlternative ? alternatives[bestAlternative.usedAlternative]?.transcript ?? alternatives[0]?.transcript ?? '' : alternatives[0]?.transcript ?? ''
          const tokens = recognizedSpeechTokens(primary)
          const alternativesByWord = alternatives.map(item => recognizedSpeechTokens(item.transcript))
          const next = advanceSessionTokens(sessionRef.current, tokens, tokens.map((_, i) => alternativesByWord.map(words => words[i]).filter((word): word is string => !!word)))
          eventWordsRef.current = tokens
          updateSession(next)
          setInterim([])
          if (next.finished) { void saveAndFinish(next); return }
          if (next.ayahIndex !== sessionRef.current.ayahIndex) setSilence(false)
        }
        processedResultCountRef.current = results.length
      }
      recognition.onerror = event => {
        setError(`${describeSpeechError(event.error).message} ${describeSpeechError(event.error).nextStep}`)
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'audio-capture') { activeRef.current = false; setActive(false); setPaused(true) }
      }
      recognition.onend = () => {
        recognitionRef.current = null
        if (!activeRef.current || sessionRef.current.finished) return
        const now = Date.now()
        const policy = retryPolicy(restartCountRef.current, lastRestartRef.current, now)
        if (!policy.allowed) { activeRef.current = false; setActive(false); setPaused(true); setError('توقفت خدمة الكلام عدة مرات متقاربة. موضعك محفوظ على الشاشة؛ اضغط استئناف للمتابعة.'); return }
        restartCountRef.current = now - lastRestartRef.current < 2500 ? restartCountRef.current + 1 : 1
        lastRestartRef.current = now
        startTimerRef.current = window.setTimeout(beginListening, policy.delayMs)
      }
      recognitionRef.current = recognition
      console.info('[RafiqAlQuran] SpeechRecognition start', { lang: recognition.lang, online: navigator.onLine })
      recognition.start()
      armSilenceTimer()
    } catch (cause) {
      recognitionRef.current = null
      setError(cause instanceof Error ? cause.message : 'تعذر تشغيل خدمة التعرف على الكلام.')
      activeRef.current = false; setActive(false); setPaused(true)
    }
  }

  const start = () => { if (sessionRef.current.finished) return; setError(''); setPaused(false); setActive(true); activeRef.current = true; startedAtRef.current = Date.now(); beginListening() }
  const pause = () => { activeRef.current = false; setActive(false); setPaused(true); clearTimers(); recognitionRef.current?.stop(); recognitionRef.current = null }
  const stop = () => { activeRef.current = false; setActive(false); clearTimers(); recognitionRef.current?.stop(); recognitionRef.current = null; void saveAndFinish(sessionRef.current) }
  const transition = (next: SessionStep) => { updateSession(next); setInterim([]); setSilence(false); if (next.finished) void saveAndFinish(next) }
  const skip = () => {
    const ayah = sessionRef.current.words[sessionRef.current.ayahIndex]
    if (!ayah) return
    const nextWords = sessionRef.current.words.map((item, i) => i === sessionRef.current.ayahIndex ? { ...item, completed: true } : item)
    const nextIndex = sessionRef.current.ayahIndex + 1
    transition({ ...sessionRef.current, words: nextWords, completedAyahs: [...sessionRef.current.completedAyahs, ayah.number], ayahIndex: nextIndex, wordIndex: 0, finished: nextIndex >= nextWords.length })
  }
  const retryAyah = () => {
    const index = sessionRef.current.ayahIndex
    const currentAyah = sessionRef.current.words[index]
    if (!currentAyah) return
    const words = sessionRef.current.words.map((ayah, i) => i === index ? { ...ayah, completed: false, words: ayah.words.map(word => ({ expected: word.expected, state: 'missing' as const, alternatives: [], interim: false })) } : ayah)
    transition({ ...sessionRef.current, words, wordIndex: 0, finished: false })
    if (!activeRef.current) { setActive(true); activeRef.current = true; setPaused(false); beginListening() }
  }
  const previousAyah = () => {
    const previous = Math.max(0, sessionRef.current.ayahIndex - 1)
    const words = sessionRef.current.words.map((ayah, i) => i === previous ? { ...ayah, completed: false } : ayah)
    transition({ ...sessionRef.current, words, ayahIndex: previous, wordIndex: 0, finished: false, completedAyahs: sessionRef.current.completedAyahs.filter(number => number !== words[previous]?.number) })
  }
  const revealNext = () => {
    transition(skipExpectedWord(sessionRef.current))
  }

  const userCorrect = (ayahIndex: number, wordIndex: number) => {
    const entry = sessionRef.current.words[ayahIndex]?.words[wordIndex]
    if (!entry) return
    const words = sessionRef.current.words.map((ayah, i) => i === ayahIndex ? { ...ayah, words: ayah.words.map((word, j) => j === wordIndex ? { ...word, state: 'correct' as const, userCorrect: true } : word) } : ayah)
    updateSession({ ...sessionRef.current, words })
    if (summary) {
      const nextState = { ...sessionRef.current, words }
      const report = buildSessionSummary(nextState)
      const mistakes = report.failedAyahs.flatMap(item => item.words.map(word => ({ surahNumber, ayahNumber: item.ayahNumber, wordIndex: Math.max(0, nextState.words.find(ayah => ayah.number === item.ayahNumber)?.words.findIndex(entry => entry.expected === word) ?? 0), word })))
      const updated = { ...summary, correctWords: report.correct, mistakes, sessionStats: { completedAyahs: report.completedAyahs, wrong: report.wrong, near: report.near } }
      setSummary(updated); void updateMemorizationAttempt(updated); onSaved(updated)
    }
    if (settings?.saveSpeechDisputes) void saveSpeechDispute({ surahNumber, ayahNumber: sessionRef.current.words[ayahIndex].number, expectedWord: entry.expected, alternatives: entry.alternatives.slice(0, 5).map(text => ({ text })), decision: 'accepted', sensitivity, userAccepted: true })
  }

  useEffect(() => {
    void getSpeechSessionPosition().then(position => {
      if (position && position.surahNumber === surahNumber && position.firstAyah === firstAyah && position.lastAyah === lastAyah) {
        const index = sessionRef.current.words.findIndex(ayah => ayah.number === position.ayahNumber)
        if (index >= 0) updateSession({ ...sessionRef.current, ayahIndex: index, wordIndex: Math.min(position.wordIndex, sessionRef.current.words[index].words.length - 1) })
      }
    }).finally(() => setRestored(true))
  }, [])
  useEffect(() => { if (restored) start() }, [restored])
  useEffect(() => { if (current) autoScrollRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [session.ayahIndex, current])
  useEffect(() => () => { activeRef.current = false; clearTimers(); recognitionRef.current?.stop() }, [])

  const overall = buildSessionSummary(session)
  const visibleFailedAyahs = overall.failedAyahs.map(item => ({ ...item, words: item.words.filter(expected => session.words.find(ayah => ayah.number === item.ayahNumber)?.words.some(word => word.expected === expected && word.state !== 'missing' && word.state !== 'skipped')) })).filter(item => item.words.length > 0)
  const currentInterim = interim[0]?.transcript ?? ''
  const interimTokens = recognizedSpeechTokens(currentInterim)
  const saveReviewOnly = () => {
    const failed = session.words.filter(ayah => ayah.words.some(word => word.state === 'substitution' || word.state === 'missing'))
    const reviewVerses = verses.filter(verse => failed.some(ayah => ayah.number === verse.ayahNumber))
    if (!reviewVerses.length) return
    updateSession(startContinuousSession(reviewVerses))
    setSummary(null); setError(''); setActive(false); activeRef.current = false; setPaused(true)
    setActive(true); activeRef.current = true; setPaused(false); beginListening()
  }

  return <div className="continuous-session">
    <div className="panel continuous-toolbar"><div><strong>{active ? 'جلسة التسميع جارية' : paused ? 'الجلسة متوقفة مؤقتًا' : summary ? 'ملخص الجلسة' : 'الجلسة جاهزة'}</strong><small>{current ? `الآية ${current.number} · ${overall.completedAyahs} من ${verses.length} آيات` : 'اكتمل النطاق المحدد'}</small></div><div className="continuous-buttons">{!summary && !active && <button className="primary-button" onClick={start}><Play size={17}/> {paused ? 'استئناف' : 'ابدأ'}</button>}{!summary && active && <button className="outline-button" onClick={pause}><Pause size={17}/> إيقاف مؤقت</button>}{!summary && <button className="outline-button" onClick={skip}><SkipForward size={17}/> تخطي الآية</button>}{!summary && <button className="outline-button" onClick={retryAyah}><RotateCcw size={17}/> إعادة الآية</button>}{!summary && <button className="outline-button" onClick={previousAyah} disabled={session.ayahIndex === 0}><ChevronUp size={17}/> السابقة</button>}{!summary && <button className="outline-button" onClick={stop}><Square size={17}/> إيقاف وإنهاء</button>}</div></div>
    {error && <p className="memorization-status" role="alert">{error}</p>}
    {nonArabicTranscript && <div className="speech-non-arabic" role="status"><strong>لغة التعرف ليست عربية، تحقق من الإعدادات.</strong><span>ما التقطه المتصفح (مستبعد من المقارنة): {nonArabicTranscript}</span>{nonArabicResultCountRef.current >= 2 && <small>{languageWarning} في Edge: افتح Settings → Languages وتحقق من Speech recognition language.</small>}</div>}
    <p className="session-privacy">يعرض ما التقطه المتصفح في الذاكرة أثناء هذه الجلسة فقط. لا يُحفظ الصوت أو التفريغ بعد إغلاقها.</p>
    {active && <details className="session-live-audio"><summary><Mic size={16}/> ما سمعه التطبيق</summary><div dir="rtl" lang="ar">{interimTokens.map((word, i) => <span key={i} className="live-word interim" dir="rtl" lang="ar">{word} </span>)}{!interimTokens.length && <span className="muted">{silence ? `مرّت ${silenceSeconds} ثوانٍ دون كلام. خذ وقتك أو اكشف الكلمة التالية.` : 'أستمع…'}</span>}</div>{silence && <button className="outline-button" onClick={revealNext}><Eye size={15}/> كشف الكلمة التالية</button>}</details>}
    <div className="session-ayah-list">
      {session.words.slice(0, summary ? session.words.length : session.ayahIndex + 1).map((ayah, ayahIndex) => {
        const isCurrent = ayahIndex === session.ayahIndex && !summary
        return <article key={ayah.number} ref={isCurrent ? autoScrollRef : undefined} className={`session-ayah ${isCurrent ? 'current' : ''} ${ayah.completed ? 'complete' : ''}`}>
          <header><small className="session-ayah-number">{`\u0627\u0644\u0622\u064a\u0629 ${ayah.number}`}</small>{isCurrent && <span className="session-current-tag">{'\u062c\u0627\u0631\u064a\u0629'}</span>}</header>
          <div className="session-ayah-text" dir="rtl" lang="ar" aria-label={`\u0646\u0635 \u0627\u0644\u0622\u064a\u0629 ${ayah.number}`} style={{ fontSize: `${29 * (settings?.fontScale ?? 1)}px` }}>
            {ayah.words.map((word, wordIndex) => {
              const isInterim = isCurrent && interimTokens[wordIndex - session.wordIndex]
              const displayState = word.userCorrect ? 'correct' : word.state === 'missing' && !ayah.completed && !summary ? 'hidden' : word.state
              const expectedVisible = word.state !== 'missing' && word.state !== 'skipped' && (!!summary || ayah.completed || !!word.heard || isCurrent && wordIndex < session.wordIndex)
              const maskLevel = settings?.memorizationMaskLevel ?? 'full'
              const maskText = expectedVisible ? word.expected : maskedWordText(word.expected, maskLevel, wordIndex, false)
              const maskLabel = maskLevel === 'first-word' && wordIndex === 0 ? '\u0643\u0644\u0645\u0629 \u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0622\u064a\u0629' : `\u0627\u0644\u062d\u0631\u0641 \u0627\u0644\u0623\u0648\u0644 \u0645\u0646 \u0627\u0644\u0643\u0644\u0645\u0629 ${wordIndex + 1}`
              const fontSize = 29 * (settings?.fontScale ?? 1)
              const maskWidth = expectedVisible || maskText ? undefined : measureQuranWord(word.expected, fontSize)
              const detailKey = `${ayah.number}:${wordIndex}`
              const stateLabel = displayState === 'uncertain' ? '\u0642\u0631\u064a\u0628\u0629\u060c \u0627\u0636\u063a\u0637 \u0644\u0627\u062e\u062a\u064a\u0627\u0631 \u0635\u062d\u064a\u062d' : displayState === 'substitution' ? '\u0643\u0644\u0645\u0629 \u062e\u0627\u0637\u0626\u0629' : displayState === 'missing' ? '\u0643\u0644\u0645\u0629 \u0646\u0627\u0642\u0635\u0629' : '\u0643\u0644\u0645\u0629 \u0635\u062d\u064a\u062d\u0629'
              const activate = () => {
                if (settings?.showComparisonDetails) setComparisonDetail(previous => previous === detailKey ? null : detailKey)
                if (displayState === 'uncertain') userCorrect(ayahIndex, wordIndex)
              }
              return <Fragment key={detailKey}><span className={`verse-unit ${displayState}`} dir="rtl" lang="ar">
                <span className={`verse-word ${displayState} ${isCurrent && wordIndex === session.wordIndex ? 'is-current' : ''} ${!maskText ? 'masked-word-placeholder' : ''}`} dir="rtl" lang="ar" role={expectedVisible && (settings?.showComparisonDetails || displayState === 'uncertain') ? 'button' : undefined} tabIndex={expectedVisible && (settings?.showComparisonDetails || displayState === 'uncertain') ? 0 : undefined} aria-label={expectedVisible ? `${stateLabel}: ${word.expected}` : maskText ? maskLabel : undefined} aria-hidden={!expectedVisible && !maskText} style={maskWidth ? { width: `${maskWidth}px` } : undefined} onClick={expectedVisible && (settings?.showComparisonDetails || displayState === 'uncertain') ? activate : undefined} onKeyDown={event => { if ((event.key === 'Enter' || event.key === ' ') && expectedVisible && (settings?.showComparisonDetails || displayState === 'uncertain')) { event.preventDefault(); activate() } }}>{maskText}</span>
                {displayState === 'uncertain' && <button className="verse-confirm" onClick={() => userCorrect(ayahIndex, wordIndex)}>{'\u0647\u0630\u0627 \u0635\u062d\u064a\u062d'}</button>}
                {(displayState === 'substitution' || displayState === 'missing' || displayState === 'uncertain') && word.heard && <small className={`verse-heard ${displayState}`} dir="rtl" lang="ar">{isInterim ? isInterim : word.heard}</small>}
                {settings?.showComparisonDetails && comparisonDetail === detailKey && word.heard && (() => { const diagnostic = compareArabicWord(word.expected, word.heard); return <small className="comparison-detail" dir="rtl" lang="ar"><span>\u0627\u0644\u0645\u0633\u0645\u0648\u0639: {word.heard}</span><span>\u0627\u0644\u0645\u0633\u0645\u0648\u0639 \u0627\u0644\u0645\u0637\u0628\u0651\u0639: {diagnostic.heardNormalized}</span><span>\u0627\u0644\u0645\u062a\u0648\u0642\u0639: {word.expected}</span><span>\u062a\u0637\u0628\u064a\u0639 \u0627\u0644\u0645\u062a\u0648\u0642\u0639: {diagnostic.expectedNormalized}</span><span>\u0627\u0644\u0645\u0633\u0627\u0641\u0629: {diagnostic.editDistance}</span><span>\u0627\u0644\u0642\u0627\u0639\u062f\u0629: {diagnostic.rule}</span></small> })()}
              </span>{' '}</Fragment>
            })}
            {ayah.extras.map((word, extraIndex) => <span className="verse-extra" key={`extra-${ayah.number}-${extraIndex}`}><span aria-hidden="true">{'\u00b7'}</span><small>{word.heard}</small>{' '}</span>)}
          </div>
        </article>
      })}
    </div>
    {summary && <div className="panel session-summary" role="status"><h2>انتهت الجلسة</h2><p>الآيات المنجزة: {overall.completedAyahs} · الصحيحة: {overall.correct} · الخاطئة/الناقصة: {overall.wrong} · القريبة: {overall.near}</p>{overall.failedAyahs.length > 0 && <><h3>آيات للمراجعة</h3>{visibleFailedAyahs.length > 0 && <ul>{visibleFailedAyahs.map(item => <li key={item.ayahNumber}>الآية {item.ayahNumber}: <span dir="rtl" lang="ar">{item.words.join('، ')}</span></li>)}</ul>}<button className="outline-button" onClick={saveReviewOnly}>راجع الآيات الخاطئة</button></>}<button className="outline-button" onClick={onClose}>إغلاق الجلسة</button></div>}
    {saving && <p role="status">جارٍ حفظ ملخص الجلسة…</p>}
  </div>
}
