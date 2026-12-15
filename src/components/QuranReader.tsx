import { useEffect, useMemo, useState } from 'react'
import { Bookmark, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import type { AppSettings } from '../storage'
import { getSurahReviews } from '../storage'
import { getReviewApprovalStatus, type ReviewApproval } from '../review/review-state'
import { getWarshEdition } from '../data/warsh'
import type { WarshEdition } from '../data/warsh-schema'
import { surahLatinName } from '../i18n/surah-latin'

type Props = { settings: AppSettings | null; onSettings: (settings: AppSettings) => void }
const digits = (value: number) => new Intl.NumberFormat(document.documentElement.lang === 'en' ? 'en' : 'ar').format(value)

export default function QuranReader({ settings, onSettings }: Props) {
  const [edition, setEdition] = useState<WarshEdition | null>(null)
  const [error, setError] = useState('')
  const [surahNumber, setSurahNumber] = useState(settings?.lastRead?.surah ?? 1)
  const [ayahNumber, setAyahNumber] = useState(settings?.lastRead?.ayah ?? 1)
  const [notice, setNotice] = useState('')
  const [reviewedSurahs, setReviewedSurahs] = useState<Set<number>>(new Set())
  const [approvedSurahs, setApprovedSurahs] = useState<Set<number>>(new Set())
  const [approval, setApproval] = useState<ReviewApproval | null>(null)
  const [staleApprovedSurahs, setStaleApprovedSurahs] = useState<number[]>([])
  const fontScale = settings?.fontScale ?? 1
  const surah = edition?.surahs[surahNumber - 1]
  const ayah = surah?.ayahs[ayahNumber - 1]
  const position = `${surahNumber}:${ayahNumber}`
  const bookmarked = settings?.bookmarks.includes(position) ?? false

  useEffect(() => {
    Promise.all([getWarshEdition(), getSurahReviews()]).then(async ([data, reviews]) => { setEdition(data); setReviewedSurahs(new Set(reviews.map(item => item.surahNumber))); const status = await getReviewApprovalStatus(data).catch(() => ({ approval: null, validSurahs: new Set<number>(), staleSurahs: [] as number[] })); setApproval(status.approval); setApprovedSurahs(status.validSurahs); setStaleApprovedSurahs(status.staleSurahs) })
      .catch(reason => setError(reason instanceof Error ? reason.message : 'تعذر تحميل البيانات'))
  }, [])
  useEffect(() => {
    if (settings?.lastRead) { setSurahNumber(settings.lastRead.surah); setAyahNumber(settings.lastRead.ayah) }
  }, [settings?.lastRead?.surah, settings?.lastRead?.ayah])

  const savePosition = (nextSurah: number, nextAyah: number) => {
    if (!edition) return
    const next = Math.max(1, Math.min(edition.surahs[nextSurah - 1]?.ayahCount ?? 1, nextAyah))
    setSurahNumber(nextSurah); setAyahNumber(next)
    if (settings) onSettings({ ...settings, lastRead: { surah: nextSurah, ayah: next } })
  }
  const move = (direction: -1 | 1) => {
    if (!surah) return
    if (ayahNumber + direction >= 1 && ayahNumber + direction <= surah.ayahCount) savePosition(surahNumber, ayahNumber + direction)
    else if (direction < 0 && surahNumber > 1) savePosition(surahNumber - 1, edition!.surahs[surahNumber - 2].ayahCount)
    else if (direction > 0 && surahNumber < 114) savePosition(surahNumber + 1, 1)
  }
  const toggleBookmark = () => {
    if (!settings) return
    const bookmarks = bookmarked ? settings.bookmarks.filter(item => item !== position) : [...settings.bookmarks, position]
    onSettings({ ...settings, bookmarks }); setNotice(bookmarked ? 'أُزيلت العلامة المرجعية' : 'حُفظت العلامة المرجعية')
  }
  const saveReadingPosition = () => {
    if (!settings) return
    onSettings({ ...settings, lastRead: { surah: surahNumber, ayah: ayahNumber } })
    setNotice('حُفظ موضع القراءة')
  }
  const bookmarks = useMemo(() => settings?.bookmarks ?? [], [settings?.bookmarks])

  return <section className="reader-workspace" aria-labelledby="reader-title">
    <div className="section-heading"><div className="eyebrow"><span className="eyebrow-line"/> قراءة القرآن</div><h1 id="reader-title">مصحف ورش</h1><p>رواية ورش عن نافع · طريق الأزرق · النص قيد المراجعة الكاملة</p></div>
    <div className="source-card"><div className="source-icon">۞</div><div><strong>نص Quranpedia · الطبعة 4</strong><p>النص الأصلي دون تطبيع أو تعديل · بصمة المصدر موثقة في صفحة المصادر</p></div></div>
    {error ? <div className="reader-empty"><h2>تعذر تحميل نص المصحف</h2><p>{error}</p></div> : !edition || !surah || !ayah ? <div className="reader-empty" role="status">جارٍ تحميل بيانات المصحف…</div> : <>
      <div className="reader-controls panel">
        <label>السورة<select value={surahNumber} onChange={event => savePosition(Number(event.target.value), 1)}>{edition.surahs.map(item => <option key={item.number} value={item.number}>{digits(item.number)} · {item.nameArabic}{document.documentElement.lang === 'en' ? ` (${surahLatinName(item.number)})` : ''}</option>)}</select></label>
        <label>الآية<select value={ayahNumber} onChange={event => savePosition(surahNumber, Number(event.target.value))}>{surah.ayahs.map(item => <option key={item.ayahNumber} value={item.ayahNumber}>{digits(item.ayahNumber)}</option>)}</select></label>
        <button className={`reader-bookmark ${bookmarked ? 'saved' : ''}`} onClick={toggleBookmark} aria-pressed={bookmarked}><Bookmark size={19}/>{bookmarked ? 'إزالة العلامة' : 'حفظ علامة'}</button>
      </div>
      {staleApprovedSurahs.length > 0 && <div className="review-stale-banner" role="alert">تغيّرت بصمة النص؛ أُعيدت السور {staleApprovedSurahs.map(digits).join('، ')} إلى قيد المراجعة.</div>}
      <article className="warsh-reading panel" aria-label={`${surah.nameArabic}، ${surah.ayahCount} آية`}>
        <div className="warsh-reading-heading"><h2>{surah.nameArabic}{document.documentElement.lang === 'en' && <small> ({surahLatinName(surahNumber)})</small>}<small> · {digits(surah.ayahCount)} آية</small></h2>{approvedSurahs.has(surahNumber) && approval ? <strong className="review-approval-badge">تمت المراجعة بواسطة {approval.reviewedBy} بتاريخ {new Date(approval.approvedAt).toLocaleDateString(document.documentElement.lang === 'en' ? 'en' : 'ar')}</strong> : <strong className="review-badge">{reviewedSurahs.has(surahNumber) ? 'تمت مراجعتها محليًا · غير معتمدة' : 'النص قيد المراجعة'}</strong>}</div>
        <div className="warsh-selected-ayah" style={{ fontSize: `${32 * fontScale}px` }} id={`reader-ayah-${ayahNumber}`}>
          <p className="warsh-ayah-text" dir="rtl" lang="ar">{ayah.text}</p><span className="verse-number" aria-label={`رقم الآية ${ayahNumber}`}>{digits(ayahNumber)}</span>
        </div>
        <div className="reader-page-nav"><button className="outline-button" onClick={() => move(-1)} disabled={surahNumber === 1 && ayahNumber === 1}><ChevronRight/> السابقة</button><span>{digits(surahNumber)} : {digits(ayahNumber)}</span><button className="outline-button" onClick={() => move(1)} disabled={surahNumber === 114 && ayahNumber === surah.ayahCount}>التالية <ChevronLeft/></button></div>
      </article>
      <div className="reader-tools panel"><button className="reader-bookmark position-save" onClick={saveReadingPosition}><Bookmark size={18}/> حفظ الموضع</button><strong>حجم الخط</strong><div className="font-stepper"><button aria-label="تصغير الخط" onClick={() => settings && onSettings({ ...settings, fontScale: Math.max(.75, fontScale - .05) })}><Minus/></button><span>{Math.round(fontScale * 100)}%</span><button aria-label="تكبير الخط" onClick={() => settings && onSettings({ ...settings, fontScale: Math.min(1.5, fontScale + .05) })}><Plus/></button></div></div>
      {bookmarks.length > 0 && <div className="reader-saved panel"><strong>المواضع المحفوظة</strong><div>{bookmarks.map(item => { const [s, a] = item.split(':').map(Number); return <button key={item} onClick={() => savePosition(s, a)}>السورة {digits(s)} · الآية {digits(a)}</button> })}</div></div>}
    </>}
    <span className="sr-only" aria-live="polite">{notice}</span>
  </section>
}
