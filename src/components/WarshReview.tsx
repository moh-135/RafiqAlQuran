import { useEffect, useMemo, useState } from 'react'
import { Download, FileText, ShieldAlert, Upload } from 'lucide-react'
import { getWarshEdition } from '../data/warsh'
import type { WarshEdition } from '../data/warsh-schema'
import { surahLatinName } from '../i18n/surah-latin'
import { getAyahNotes, getIgnoredFindings, getSurahReviews, ignoreFinding, replaceReviewState, saveAyahNote, setSurahReviewed, type AyahNoteRecord } from '../storage'
import { createReviewStateExport, getActualSurahFingerprints, getReviewApprovalStatus, getReviewChecksums, validateReviewStateExport, type ReviewApproval } from '../review/review-state'
import { appBaseUrl } from '../config/base-url.ts'

const digits = (value: number) => new Intl.NumberFormat(document.documentElement.lang === 'en' ? 'en' : 'ar').format(value)
type ReviewPriority = { rareCodePoints: { codePoint: string; character: string; unicodeName: string; count: number; ayahs: string[] }[]; stackedMarkAyahs: { reference: string; maxConsecutiveMarks: number }[] }
type AuditFinding = { id: string; severity: 'critical' | 'high' | 'medium' | 'low'; category: string; title: string; detail: string; codePoint: string | null; locations: string[] }
type AuditReport = { generatedAt: string; result: string; counts: { errors: number; warnings: number; missingGlyphs: number; surahs: number; ayahs: number }; reviewFindings: AuditFinding[]; humanReviewNotice: string }

export default function WarshReview() {
  const [edition, setEdition] = useState<WarshEdition | null>(null)
  const [selectedSurah, setSelectedSurah] = useState(1)
  const [reviewed, setReviewed] = useState<Set<number>>(new Set())
  const [notes, setNotes] = useState<Map<string, AyahNoteRecord>>(new Map())
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [priority, setPriority] = useState<ReviewPriority | null>(null)
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null)
  const [auditReportMissing, setAuditReportMissing] = useState(false)
  const [ignoredFindings, setIgnoredFindings] = useState<Set<string>>(new Set())
  const [approval, setApproval] = useState<ReviewApproval | null>(null)
  const [validApprovedSurahs, setValidApprovedSurahs] = useState<Set<number>>(new Set())
  const [staleApprovedSurahs, setStaleApprovedSurahs] = useState<number[]>([])
  const surah = edition?.surahs[selectedSurah - 1]
  const selectedReviewed = reviewed.has(selectedSurah)
  const selectedApproved = validApprovedSurahs.has(selectedSurah)

  useEffect(() => {
    Promise.all([getWarshEdition(), getSurahReviews(), getAyahNotes(), getIgnoredFindings()]).then(async ([data, done, savedNotes, ignored]) => {
      setEdition(data); setReviewed(new Set(done.map(item => item.surahNumber)))
      setNotes(new Map(savedNotes.map(note => [note.key, note])))
      setIgnoredFindings(new Set(ignored.map(item => item.findingId)))
      const approvalStatus = await getReviewApprovalStatus(data).catch(() => ({ approval: null, validSurahs: new Set<number>(), staleSurahs: [] as number[] }))
      setApproval(approvalStatus.approval); setValidApprovedSurahs(approvalStatus.validSurahs); setStaleApprovedSurahs(approvalStatus.staleSurahs)
    }).catch(reason => setError(reason instanceof Error ? reason.message : 'تعذر تحميل البيانات'))
  }, [])
  useEffect(() => { fetch(`${appBaseUrl}quran/review-priority.json`).then(response => response.json()).then(setPriority).catch(() => undefined) }, [])
  useEffect(() => { fetch(`${appBaseUrl}quran/verify-report.json`).then(response => { if (!response.ok) throw new Error('report unavailable'); return response.json() }).then(setAuditReport).catch(() => setAuditReportMissing(true)) }, [])

  const noteList = useMemo(() => [...notes.values()].sort((a, b) => a.surahNumber - b.surahNumber || a.ayahNumber - b.ayahNumber), [notes])
  const toggleReviewed = async () => {
    const next = !selectedReviewed
    await setSurahReviewed(selectedSurah, next)
    setReviewed(previous => { const result = new Set(previous); next ? result.add(selectedSurah) : result.delete(selectedSurah); return result })
    setNotice(next ? `تم حفظ مراجعة ${surah?.nameArabic}` : 'أُعيدت السورة إلى قائمة المراجعة')
  }
  const openNote = (key: string) => { setEditing(key); setDraft(notes.get(key)?.note ?? '') }
  const saveNote = async (surahNumber: number, ayahNumber: number) => {
    await saveAyahNote(surahNumber, ayahNumber, draft)
    const key = `${surahNumber}:${ayahNumber}`
    setNotes(previous => {
      const next = new Map(previous)
      if (!draft.trim()) next.delete(key)
      else next.set(key, { key, surahNumber, ayahNumber, note: draft.trim(), updatedAt: new Date().toISOString() })
      return next
    })
    setEditing(null); setDraft(''); setNotice('حُفظت الملاحظة على هذا الجهاز')
  }
  const exportNotes = () => {
    const blob = new Blob([JSON.stringify({ source: 'Quranpedia Warsh edition 4', exportedAt: new Date().toISOString(), notes: noteList }, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'rafiq-warsh-review-notes.json'; anchor.click()
    URL.revokeObjectURL(url)
  }
  const downloadJson = (filename: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click()
    URL.revokeObjectURL(url)
  }
  const exportReviewState = async () => {
    if (!edition) return
    const [actual, checksums] = await Promise.all([getActualSurahFingerprints(edition), getReviewChecksums()])
    if (edition.surahs.some(item => actual.get(item.number) !== checksums.surahs[item.number - 1]?.sha256)) {
      setNotice('تعذر التصدير: بصمة نص ورش لا تطابق بصمات التطبيق.')
      return
    }
    const review = { surahReviews: await getSurahReviews(), ayahNotes: await getAyahNotes(), ignoredFindings: await getIgnoredFindings() }
    downloadJson('rafiq-warsh-review-state.json', await createReviewStateExport(review, edition))
    setNotice('تم تصدير حالة المراجعة.')
  }
  const importReviewState = async (file: File | undefined) => {
    if (!file || !edition) return
    try {
      const result = await validateReviewStateExport(JSON.parse(await file.text()) as unknown, edition)
      if (!result.ok) { setNotice(result.reason); return }
      await replaceReviewState(result.review)
      setReviewed(new Set(result.review.surahReviews.map(item => item.surahNumber)))
      setNotes(new Map(result.review.ayahNotes.map(note => [note.key, note])))
      setIgnoredFindings(new Set(result.review.ignoredFindings.map(item => item.findingId)))
      setNotice('تم استيراد حالة المراجعة بعد مطابقة بصمة النص.')
    } catch {
      setNotice('تعذر قراءة الملف؛ لم تُطبّق أي حالة مراجعة.')
    }
  }
  const reviewAll = async () => {
    const responsibility = window.confirm('تعليم كل السور كمراجَعة مسؤولية بشرية كاملة. أؤكد أن المراجع فحص النص كاملًا مقابل مصحف ورش موثوق.')
    if (!responsibility) return
    const secondConfirmation = window.confirm('تأكيد نهائي: ستُسجّل السور الـ114 كمراجَعة على هذا الجهاز. هل تريد المتابعة؟')
    if (!secondConfirmation || !edition) return
    const reviewedAt = new Date().toISOString()
    await replaceReviewState({ surahReviews: edition.surahs.map(item => ({ surahNumber: item.number, reviewedAt })), ayahNotes: await getAyahNotes(), ignoredFindings: await getIgnoredFindings() })
    setReviewed(new Set(edition.surahs.map(item => item.number)))
    setNotice('تم تعليم السور كمراجَعة محليًا. لا تصبح معتمدة في التطبيق إلا بعد إنشاء ملف اعتماد المراجعة.')
  }
  const jumpToAyah = (reference: string) => {
    const surahNumber = Number(reference.split(':')[0])
    setSelectedSurah(surahNumber); setEditing(null)
    window.setTimeout(() => document.getElementById(`review-${reference}`)?.scrollIntoView({ block: 'center' }), 80)
  }
  const dismissFinding = async (id: string) => {
    await ignoreFinding(id, true)
    setIgnoredFindings(previous => new Set(previous).add(id))
    setNotice('حُفظ تجاهل الملاحظة على هذا الجهاز')
  }
  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 }
  const visibleFindings = (auditReport?.reviewFindings ?? []).filter(item => !ignoredFindings.has(item.id)).sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || (a.locations[0] ?? '').localeCompare(b.locations[0] ?? '', undefined, { numeric: true }))
  const approvedRange = (() => {
    if (!validApprovedSurahs.has(selectedSurah)) return null
    let first = selectedSurah; let last = selectedSurah
    while (validApprovedSurahs.has(first - 1)) first--
    while (validApprovedSurahs.has(last + 1)) last++
    return first === last ? `${digits(first)}` : `${digits(first)}–${digits(last)}`
  })()

  return <section className="review-workspace" aria-labelledby="review-heading">
    <div className="section-heading"><div className="eyebrow"><span className="eyebrow-line"/> وضع التدقيق</div><h1 id="review-heading">مراجعة المصحف</h1><p>تصفح السور بالترتيب، وسجّل الملاحظات محليًا لمراجعتها مع قارئ متقن.</p></div>
    <div className="reader-preview-banner"><ShieldAlert/><div><strong>النص قيد المراجعة الكاملة</strong><p>الخط واعتماد النص مشروطان بمراجعة بشرية شاملة. هذه الأداة تحفظ حالة المراجعة والملاحظات على هذا الجهاز فقط.</p></div></div>
    {approval && approvedRange && <div className="review-approval-banner" role="status">تمت مراجعة السور {approvedRange} بواسطة {approval.reviewedBy} بتاريخ {new Date(approval.approvedAt).toLocaleDateString(document.documentElement.lang === 'en' ? 'en' : 'ar')}</div>}
    {staleApprovedSurahs.length > 0 && <div className="review-stale-banner" role="alert">تغيّرت بصمة نص ورش للسور: {staleApprovedSurahs.map(digits).join('، ')}. أُعيدت هذه السور إلى حالة قيد المراجعة حتى يُنشأ اعتماد جديد.</div>}
    {notice && <p className="review-notice" role="status">{notice}</p>}
    {error ? <div className="reader-empty"><h2>تعذر تحميل بيانات المراجعة</h2><p>{error}</p></div> : !edition || !surah ? <div className="reader-empty" role="status">جارٍ تحميل السور…</div> : <>
      <div className="review-controls panel"><label htmlFor="review-surah">اختر السورة</label><select id="review-surah" value={selectedSurah} onChange={event => { setSelectedSurah(Number(event.target.value)); setEditing(null) }}>{edition.surahs.map(item => <option key={item.number} value={item.number}>{digits(item.number)} · {item.nameArabic}{document.documentElement.lang === 'en' ? ` (${surahLatinName(item.number)})` : ''}{reviewed.has(item.number) ? ' · تمت المراجعة' : ' · قيد المراجعة'}</option>)}</select><button className={selectedReviewed ? 'review-complete' : 'primary-button'} onClick={toggleReviewed}>{selectedReviewed ? '✓ تمت مراجعتها · إلغاء' : 'تمت مراجعتها'}</button></div>
      {auditReport && <section className="audit-panel panel" aria-labelledby="audit-title"><div className="audit-panel-heading"><div><h2 id="audit-title">مدقق سلامة النص</h2><p>{auditReport.result === 'FAIL' ? 'وجد المدقق مشكلات تقنية يجب فحصها.' : 'اكتملت الفحوص الآلية مع مواضع تحتاج نظرًا بشريًا.'} · {digits(visibleFindings.length)} ملاحظة غير متجاهلة</p></div><a href={`${appBaseUrl}quran/verify-report.json`} download="verify-report.json">التقرير الكامل</a></div><p className="audit-human-note">{auditReport.humanReviewNotice}</p>{visibleFindings.length ? <ol className="audit-findings">{visibleFindings.map(item => <li key={item.id} className={`audit-finding severity-${item.severity}`}><div><span className="severity-label">{item.severity === 'critical' ? 'حرج' : item.severity === 'high' ? 'مرتفع' : item.severity === 'medium' ? 'متوسط' : 'منخفض'}</span><strong>{item.title}</strong><p>{item.detail}</p>{item.codePoint && <bdi className="finding-codepoint">{item.codePoint}</bdi>}</div>{item.locations.length > 0 && <div className="finding-locations" aria-label="مواضع الملاحظة">{item.locations.map(location => <button key={location} onClick={() => jumpToAyah(location)}>{digits(Number(location.split(':')[0]))}:{digits(Number(location.split(':')[1]))}</button>)}</div>}<button className="ignore-finding" onClick={() => void dismissFinding(item.id)}>تجاهل هذه الملاحظة</button></li>)}</ol> : <p className="audit-empty">لا توجد ملاحظات آلية مفتوحة. يظل التحقق البشري من المصحف كاملًا ضروريًا.</p>}</section>}
      {auditReportMissing && <section className="audit-panel panel" aria-labelledby="audit-title"><h2 id="audit-title">مدقق سلامة النص</h2><p>لم يُنشأ بعد، شغّل البناء.</p></section>}
      <nav className="review-surah-list panel" aria-label="قائمة السور للمراجعة">{edition.surahs.map(item => <button key={item.number} className={item.number === selectedSurah ? 'current' : ''} onClick={() => { setSelectedSurah(item.number); setEditing(null) }} aria-current={item.number === selectedSurah ? 'page' : undefined}><span>{digits(item.number)}. {item.nameArabic}{document.documentElement.lang === 'en' ? ` (${surahLatinName(item.number)})` : ''}</span>{!reviewed.has(item.number) && <small>النص قيد المراجعة</small>}</button>)}</nav>
      {priority && <details className="review-priority panel"><summary>أولوية العلامات النادرة والمتراكبة · {digits(priority.rareCodePoints.length)} رموز نادرة، {digits(priority.stackedMarkAyahs.length)} آية بعلامات متتابعة</summary><p>قائمة آلية لأولوية الفحص، لا تعني وجود خطأ. تشمل الآيات التي فيها نقط Unicode نادرة أو علامتان تشكيل متتاليتان على الأقل. <a href={`${appBaseUrl}quran/review-priority.json`} download="warsh-review-priority.json">تحميل التقرير الكامل</a>.</p>{priority.rareCodePoints.map(item => <section key={item.codePoint}><h3><bdi>{item.codePoint}</bdi> · {item.unicodeName} <small>({digits(item.count)} مرة)</small></h3><div className="priority-references">{item.ayahs.map(reference => <button key={reference} onClick={() => jumpToAyah(reference)}>{digits(Number(reference.split(':')[0]))}:{digits(Number(reference.split(':')[1]))}</button>)}</div></section>)}</details>}
      <div className="review-surah-heading"><h2>{surah.nameArabic}{document.documentElement.lang === 'en' && <small> ({surahLatinName(selectedSurah)})</small>}</h2><span>{digits(surah.ayahCount)} آية</span>{!selectedApproved && <strong className="review-badge">{selectedReviewed ? 'تمت مراجعتها محليًا · غير معتمدة' : 'النص قيد المراجعة'}</strong>}</div>
      <article className="review-ayah-list" aria-label={`آيات ${surah.nameArabic}`}>
        {surah.ayahs.map(ayah => {
          const key = `${surah.number}:${ayah.ayahNumber}`
          const note = notes.get(key)
          return <section className="review-ayah panel" key={key} id={`review-${key}`}>
            <div className="review-ayah-text"><span className="review-ayah-number">{digits(ayah.ayahNumber)}</span><p className="quran-script" dir="rtl" lang="ar">{ayah.text}</p></div>
            {note && <p className="saved-note"><FileText size={16}/>{note.note}</p>}
            {editing === key ? <div className="note-editor"><label htmlFor={`note-${key}`}>ملاحظة المراجع · الآية {digits(ayah.ayahNumber)}</label><textarea id={`note-${key}`} value={draft} onChange={event => setDraft(event.target.value)} rows={3} maxLength={2000}/><div><button className="primary-button" onClick={() => void saveNote(surah.number, ayah.ayahNumber)}>حفظ الملاحظة</button><button className="outline-button" onClick={() => { setEditing(null); setDraft('') }}>إلغاء</button></div></div> : <button className="outline-button note-button" onClick={() => openNote(key)}>{note ? 'تعديل الملاحظة' : 'أبلغ عن ملاحظة'}</button>}
          </section>
        })}
      </article>
      <div className="review-state-tools panel">
        <div><strong>حالة مراجعة هذا الجهاز</strong><small>التعليم المحلي لا ينشئ اعتمادًا مدمجًا في التطبيق.</small></div>
        <div className="review-state-actions">
          <button className="outline-button" onClick={() => void exportReviewState()}><Download size={16}/> تصدير حالة المراجعة</button>
          <label className="outline-button review-import-button"><Upload size={16}/> استيراد حالة المراجعة<input type="file" accept="application/json,.json" onChange={event => { void importReviewState(event.target.files?.[0]); event.currentTarget.value = '' }}/></label>
          <button className="review-danger-button" onClick={() => void reviewAll()}>تعليم كل السور كمراجَعة</button>
        </div>
      </div>
      <div className="review-export panel"><div><strong>ملاحظات محفوظة: {digits(noteList.length)}</strong><small>الملاحظات تبقى على هذا الجهاز ما لم تصدّرها.</small></div><button className="outline-button" onClick={exportNotes} disabled={!noteList.length}><Download size={17}/> تصدير الملاحظات</button></div>
    </>}
    <span className="sr-only" aria-live="polite">{notice}</span>
  </section>
}
