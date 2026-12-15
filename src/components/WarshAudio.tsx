import { useEffect, useRef, useState } from 'react'
import { Download, Headphones, Pause, Play, Trash2 } from 'lucide-react'
import { getWarshEdition } from '../data/warsh'
import type { WarshEdition } from '../data/warsh-schema'
import { surahLatinName } from '../i18n/surah-latin'
import { getAudioDownload, saveAudioDownload, deleteAudioDownload, type AudioTiming, type AudioDownloadRecord, type AppSettings } from '../storage'
import { getWarshRecitation, WARSH_RECITATIONS } from '../data/warsh-audio'

type Props = { settings: AppSettings | null; onSettings: (settings: AppSettings) => void }
type AudioInfo = { url: string; remoteUrl?: string; bytes: number; timings: AudioTiming[]; aligned: boolean }
const digits = (value: number) => new Intl.NumberFormat(document.documentElement.lang === 'en' ? 'en' : 'ar').format(value)
const formatBytes = (bytes: number) => !bytes ? 'الحجم غير متاح' : bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1024))} كيلوبايت` : `${(bytes / 1_000_000).toFixed(1)} ميغابايت`

function validateWarshTimings(rows: AudioTiming[], expectedAyahs: number) {
  // MP3Quran documents ayah 0 as basmalah and -1 as istiadhah. The Quranpedia
  // Warsh schema excludes both from verse numbering. Repeated IDs are allowed
  // because the reciter can repeat a verse; the set must still cover 1..N only.
  if (!rows.length) return false
  let previousStart = -1
  const ids = new Set<number>()
  let basmalahCount = 0
  let istiadhahCount = 0
  for (const [ayah, start, end] of rows) {
    if (!Number.isInteger(ayah) || start < 0 || end <= start || start < previousStart || ayah < -1 || ayah > expectedAyahs) return false
    previousStart = start
    if (ayah === 0) basmalahCount++
    else if (ayah === -1) istiadhahCount++
    else ids.add(ayah)
  }
  if (basmalahCount > 1 || istiadhahCount > 1 || ids.size !== expectedAyahs) return false
  for (let ayah = 1; ayah <= expectedAyahs; ayah++) if (!ids.has(ayah)) return false
  return true
}

export default function WarshAudio({ settings, onSettings }: Props) {
  const [edition, setEdition] = useState<WarshEdition | null>(null)
  const [surahNumber, setSurahNumber] = useState(settings?.lastRead?.surah ?? 1)
  const [selectedAyahNumber, setSelectedAyahNumber] = useState(settings?.lastRead?.ayah ?? 1)
  const [recitationCode, setRecitationCode] = useState(settings?.audioRecitation ?? WARSH_RECITATIONS[0].code)
  const [audioInfo, setAudioInfo] = useState<AudioInfo | null>(null)
  const [download, setDownload] = useState<AudioDownloadRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [downloading, setDownloading] = useState(false)
  const [repeatCount, setRepeatCount] = useState(1)
  const [repeatRemaining, setRepeatRemaining] = useState(1)
  const [playbackMode, setPlaybackMode] = useState<'idle' | 'surah' | 'ayah'>('idle')
  const [currentAyah, setCurrentAyah] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [isPlaying, setIsPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement>(null)
  const objectUrlRef = useRef<string | null>(null)
  const recitation = getWarshRecitation(recitationCode)
  const surah = edition?.surahs[surahNumber - 1]
  const selectedAyah = currentAyah ? surah?.ayahs[currentAyah - 1] : null

  useEffect(() => { void getWarshEdition().then(setEdition).catch(() => setMessage('تعذر تحميل بيانات المصحف اللازمة لعرض الآية.')) }, [])
  useEffect(() => {
    let active = true
    setLoading(true); setAudioInfo(null); setDownload(null); setCurrentAyah(null); setPlaybackMode('idle'); setMessage('')
    if (objectUrlRef.current) { URL.revokeObjectURL(objectUrlRef.current); objectUrlRef.current = null }
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.removeAttribute('src'); audioRef.current.load() }
    if (!edition || !surah) { setLoading(false); return () => { active = false } }
    let foundLocal = false
    const initialize = async () => {
      try {
        const local = await getAudioDownload(recitationCode, surahNumber)
        if (!active) return
        if (local) {
          foundLocal = true
          setDownload(local)
          const localUrl = URL.createObjectURL(local.blob); objectUrlRef.current = localUrl
          const aligned = !!surah && validateWarshTimings(local.timings, surah.ayahCount)
          setAudioInfo({ url: localUrl, bytes: local.sizeBytes, timings: local.timings, aligned: local.aligned && aligned })
          setMessage('التسجيل محفوظ على هذا الجهاز للاستخدام دون اتصال.')
          if (!navigator.onLine) { setLoading(false); return }
        } else if (!navigator.onLine) {
          setMessage('لا يوجد اتصال، ولم يُنزّل تسجيل هذه السورة على هذا الجهاز.')
          setLoading(false); return
        }

        const [infoResponse, timingResponse] = await Promise.all([
          fetch(`${recitation.apiUrl}/surahs/${surahNumber}`),
          fetch(`${recitation.apiUrl}/surahs/${surahNumber}/ayah-timings`),
        ])
        if (!infoResponse.ok || !timingResponse.ok) throw new Error(infoResponse.status === 404 ? 'لا يتوفر تسجيل لهذه السورة لهذا القارئ.' : `تعذر تحميل بيانات التسجيل (${infoResponse.status || timingResponse.status}).`)
        const info = await infoResponse.json()
        const timingPayload = await timingResponse.json()
        if (!active) return
        const file = info.data?.files?.original
        const timings = timingPayload.data?.ayahs as AudioTiming[] | undefined
        if (!file?.url || !Array.isArray(timings)) throw new Error('مصدر التسجيل لم يُرجع ملفًا أو توقيتات واضحة.')
        let fileBytes = typeof file.bytes === 'number' && file.bytes > 0 ? file.bytes : 0
        if (!fileBytes) {
          try {
            const head = await fetch(file.url, { method: 'HEAD' })
            const contentLength = Number(head.headers.get('content-length'))
            if (head.ok && Number.isFinite(contentLength) && contentLength > 0) fileBytes = contentLength
          } catch { /* Playback may still work when this host hides size metadata. */ }
        }
        const aligned = !!surah && timingPayload.data.complete === true && validateWarshTimings(timings, surah.ayahCount)
        setAudioInfo({ url: local ? objectUrlRef.current! : file.url, remoteUrl: file.url, bytes: local?.sizeBytes ?? fileBytes, timings: local?.timings ?? timings, aligned: local ? validateWarshTimings(local.timings, surah?.ayahCount ?? 0) : aligned })
        if (!aligned) setMessage('توقيتات الآيات لا تطابق أعداد آيات هذه السورة؛ يمكن تشغيل السورة كاملة فقط دون ربط آية محددة.')
        else if (local) setMessage('التسجيل محفوظ على هذا الجهاز للاستخدام دون اتصال.')
      } catch (error) {
        if (!active) return
        if (foundLocal) setMessage('التسجيل المحفوظ متاح دون اتصال؛ لم أتمكن من تحديث معلومات المصدر.')
        else if (error instanceof TypeError || (error instanceof Error && /fetch|network/i.test(error.message))) setMessage('تعذر الاتصال بمصدر MP3Quran؛ يحتاج تشغيل التسجيل إلى اتصال، أو نزّل السورة مسبقًا.')
        else setMessage(error instanceof Error ? error.message : 'تعذر الوصول إلى التسجيل. تحقق من الاتصال ثم أعد المحاولة.')
      } finally { if (active) setLoading(false) }
    }
    void initialize()
    return () => { active = false }
  // audioInfo/download intentionally excluded: changing selection alone reloads its source.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recitationCode, surahNumber, edition?.surahs[surahNumber - 1]?.ayahCount])

  useEffect(() => {
    const element = audioRef.current
    if (!element || !audioInfo?.url) return
    if (element.src !== audioInfo.url) { element.src = audioInfo.url; element.load() }
  }, [audioInfo?.url])

  const playRange = async (startMs: number, mode: 'surah' | 'ayah') => {
    const audio = audioRef.current
    if (!audioInfo || !audio) { setMessage('انتظر حتى تكتمل معلومات التسجيل، أو تحقق من الاتصال.'); return }
    if (mode === 'ayah' && !audioInfo.aligned) { setMessage('لا يمكن ربط هذا التوقيت بآية ورش بأمان؛ شغّل السورة كاملة.'); return }
    try {
      if (audio.readyState === 0) await new Promise<void>((resolve, reject) => {
        const ready = () => { cleanup(); resolve() }, failed = () => { cleanup(); reject(new Error('تعذر تحميل ملف الصوت.')) }
        const cleanup = () => { audio.removeEventListener('loadedmetadata', ready); audio.removeEventListener('error', failed) }
        audio.addEventListener('loadedmetadata', ready, { once: true }); audio.addEventListener('error', failed, { once: true })
      })
      audio.currentTime = startMs / 1000
      setPlaybackMode(mode)
      if (mode === 'ayah') setRepeatRemaining(repeatCount === 0 ? Number.POSITIVE_INFINITY : repeatCount)
      setMessage('')
      await audio.play()
      setIsPlaying(true)
    } catch (error) { setIsPlaying(false); setMessage(error instanceof Error ? error.message : 'تعذر تشغيل التسجيل. جرّب مرة أخرى.') }
  }

  const playSurah = () => { setCurrentAyah(null); void playRange(0, 'surah') }
  const togglePlayback = () => {
    const audio = audioRef.current
    if (!audio) return
    if (!audio.paused) { audio.pause(); return }
    if (playbackMode !== 'idle' && audio.currentTime > 0) {
      void audio.play().then(() => setIsPlaying(true)).catch(() => setMessage('تعذر استئناف التسجيل؛ تحقق من الاتصال.'))
    } else playSurah()
  }
  const playSelectedAyah = () => {
    if (!audioInfo?.aligned) { setMessage('توقيت الآيات لا يطابق هذا المصحف؛ لا يمكن تشغيل آية منفردة بأمان.'); return }
    const timing = audioInfo.timings.find(row => row[0] === selectedAyahNumber)
    if (!timing) { setMessage('لا يتوفر توقيت موثّق لهذه الآية.'); return }
    const ayahNumber = timing[0]
    setCurrentAyah(ayahNumber)
    void playRange(timing[1], 'ayah')
  }

  const handleTimeUpdate = () => {
    const audio = audioRef.current
    if (!audio || !audioInfo || !surah) return
    const now = audio.currentTime * 1000
    if (playbackMode === 'ayah') {
      const timing = audioInfo.timings.find(row => row[0] === currentAyah)
      if (timing && now >= timing[2]) {
        if (repeatRemaining > 1) {
          setRepeatRemaining(value => value === Number.POSITIVE_INFINITY ? value : value - 1)
          audio.currentTime = timing[1] / 1000
        } else { audio.pause(); setIsPlaying(false); setPlaybackMode('idle') }
      }
      return
    }
    if (playbackMode === 'surah') {
      if (!audioInfo.aligned) { setCurrentAyah(null); return }
      const row = audioInfo.timings.find(item => item[0] > 0 && item[0] <= surah.ayahCount && item[1] <= now && now < item[2])
      setCurrentAyah(row ? row[0] : null)
    }
  }

  const handleDownload = async () => {
    if (!audioInfo || !audioInfo.url || !audioInfo.url.startsWith('https://')) return
    setDownloading(true); setMessage('جارٍ تنزيل السورة التي اخترتها إلى هذا الجهاز…')
    try {
      const response = await fetch(audioInfo.url)
      if (!response.ok) throw new Error(`تعذر تنزيل الملف (${response.status}).`)
      const blob = await response.blob()
      const timings = audioInfo.timings
      await saveAudioDownload({ recitationCode, surahNumber, blob, sizeBytes: blob.size, timings, aligned: audioInfo.aligned })
      const saved = await getAudioDownload(recitationCode, surahNumber)
      if (!saved) throw new Error('لم أتمكن من حفظ التسجيل محليًا.')
      setDownload(saved)
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      const localUrl = URL.createObjectURL(blob); objectUrlRef.current = localUrl
      setAudioInfo({ ...audioInfo, url: localUrl, remoteUrl: audioInfo.url, bytes: blob.size })
      setMessage(`حُفظ التسجيل محليًا (${formatBytes(blob.size)}).`)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'فشل تنزيل التسجيل؛ تأكد من مساحة التخزين والاتصال.') }
    finally { setDownloading(false) }
  }

  const removeDownload = async () => {
    await deleteAudioDownload(recitationCode, surahNumber)
    setDownload(null)
    if (objectUrlRef.current) { URL.revokeObjectURL(objectUrlRef.current); objectUrlRef.current = null }
    setAudioInfo(current => current?.remoteUrl ? { ...current, url: current.remoteUrl } : null)
    setMessage('أُزيل التسجيل من التخزين المحلي.')
  }

  const chooseReciter = (code: string) => {
    setRecitationCode(code)
    if (settings) onSettings({ ...settings, audioRecitation: code })
  }

  return <section className="audio-workspace">
    <div className="section-heading"><div className="eyebrow"><span className="eyebrow-line"/> تلاوة موثقة</div><h1>الاستماع برواية ورش</h1><p>اختر قارئًا وسورة؛ ملفات الصوت لا تُنزّل إلا بطلبك.</p></div>
    <div className="panel audio-controls">
      <label>القارئ والرواية<select aria-label="القارئ" value={recitationCode} onChange={event => chooseReciter(event.target.value)}>{WARSH_RECITATIONS.map(item => <option key={item.code} value={item.code}>{item.reciterArabic} · ورش عن نافع · الأزرق{item.surahs.length < 114 ? ` (${item.surahs.length} سورة)` : ''}</option>)}</select></label>
      <label>السورة<select aria-label="السورة" value={surahNumber} onChange={event => { setSurahNumber(Number(event.target.value)); setSelectedAyahNumber(1); setCurrentAyah(null) }}>{edition?.surahs.map(item => <option key={item.number} value={item.number}>{digits(item.number)} · {item.nameArabic}</option>)}</select></label>
      <label>الآية<select aria-label="الآية" value={selectedAyahNumber} onChange={event => setSelectedAyahNumber(Number(event.target.value))}>{surah?.ayahs.map(item => <option key={item.ayahNumber} value={item.ayahNumber}>{digits(item.ayahNumber)}</option>)}</select></label>
      <label>تكرار الآية<select aria-label="عدد تكرار الآية" value={repeatCount} onChange={event => setRepeatCount(Number(event.target.value))}><option value="1">مرة واحدة</option><option value="3">٣ مرات</option><option value="5">٥ مرات</option><option value="10">١٠ مرات</option><option value="0">مستمر</option></select></label>
    </div>
    {!recitation.surahs.includes(surahNumber) && <div className="audio-notice" role="status">لا يتوفر لهذا القارئ تسجيل للسورة المختارة. اختر سورة أخرى أو القارئ الكامل.</div>}
    <div className="panel audio-player-card">
      <div className="audio-card-heading"><span className="round-icon"><Headphones size={21}/></span><div><strong>{recitation.reciterArabic}</strong><small>ورش عن نافع · طريق الأزرق · مرتّل · MP3Quran.net</small></div><span className="review-badge">{surah ? `${surah.nameArabic}${document.documentElement.lang === 'en' ? ` (${surahLatinName(surahNumber)})` : ''}` : `السورة ${digits(surahNumber)}`}</span></div>
      <div className="audio-buttons"><button className="primary-button" onClick={togglePlayback} disabled={loading || !recitation.surahs.includes(surahNumber)}>{isPlaying ? <Pause size={18}/> : <Play size={18}/>} {isPlaying ? 'إيقاف مؤقت' : 'تشغيل السورة'}</button><button className="outline-button" onClick={playSelectedAyah} disabled={loading || !audioInfo?.aligned || !recitation.surahs.includes(surahNumber)}>تشغيل الآية {digits(selectedAyahNumber)}</button></div>
      <audio ref={audioRef} preload="none" onTimeUpdate={handleTimeUpdate} onEnded={() => { setIsPlaying(false); setPlaybackMode('idle') }} onPlay={() => setIsPlaying(true)} onPause={() => setIsPlaying(false)} aria-label="تلاوة السورة" />
      {selectedAyah && <div className="audio-current-ayah" aria-live="polite"><small>الآية الجارية · {digits(surahNumber)}:{digits(selectedAyah.ayahNumber)}</small><p className="warsh-ayah-text" dir="rtl" lang="ar">{selectedAyah.text}</p></div>}
      {loading && <p className="audio-status" role="status">جارٍ التحقق من توفر التسجيل والتوقيتات…</p>}
      {!loading && audioInfo && <p className="audio-status">حجم الملف: {formatBytes(audioInfo.bytes)} · {download ? 'متاح دون اتصال' : 'يُبث عند التشغيل ولا يدخل في التخزين المسبق'}</p>}
      {audioInfo && !download && audioInfo.url.startsWith('https://') && <button className="outline-button audio-download" onClick={handleDownload} disabled={downloading || !audioInfo.bytes}><Download size={17}/>{downloading ? 'جارٍ التنزيل…' : `تنزيل هذه السورة للاستخدام دون اتصال · ${formatBytes(audioInfo.bytes)}`}</button>}
      {download && <button className="text-button audio-delete" onClick={() => void removeDownload()}><Trash2 size={17}/> إزالة التنزيل المحلي ({formatBytes(download.sizeBytes)})</button>}
      {message && <p className="audio-notice" role="status">{message}</p>}
      <small className="audio-caveat">توقيتات الآيات من فهرس MP3Quran؛ تتحقق الواجهة من عددها وتسلسلها قبل ربطها بترقيم ورش. قد تختلف التوقيتات قليلًا عن الصوت الفعلي.</small>
    </div>
  </section>
}
