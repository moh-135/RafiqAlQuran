import { useEffect, useState } from 'react'
import { getIgnoredFindings } from '../storage'
import { getWarshEdition } from '../data/warsh'
import { getReviewApprovalStatus } from '../review/review-state'
import { appBaseUrl } from '../config/base-url.ts'

type Counts = { approved: number; ignored: number; open: number; stale: number }

export default function ReviewStatus() {
  const [counts, setCounts] = useState<Counts | null>(null)
  const [error, setError] = useState('')
  const english = document.documentElement.lang === 'en'

  useEffect(() => {
    let active = true
    void Promise.all([getWarshEdition(), getIgnoredFindings(), fetch(`${appBaseUrl}quran/verify-report.json`).then(response => { if (!response.ok) throw new Error('لم يُنشأ بعد، شغّل البناء'); return response.json() })]).then(async ([edition, ignoredRecords, report]) => {
      const approval = await getReviewApprovalStatus(edition)
      const ignoredIds = new Set(ignoredRecords.map(item => item.findingId))
      const findings = report.reviewFindings as { id: string }[]
      if (active) setCounts({ approved: approval.validSurahs.size, ignored: findings.filter(item => ignoredIds.has(item.id)).length, open: findings.filter(item => !ignoredIds.has(item.id)).length, stale: approval.staleSurahs.length })
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'تعذر تحميل حالة المراجعة') })
    return () => { active = false }
  }, [])

  const total = 114
  return <section className="review-status-workspace" aria-labelledby="review-status-title">
    <div className="section-heading"><div className="eyebrow"><span className="eyebrow-line"/>{english ? 'Review status' : 'حالة المراجعة'}</div><h1 id="review-status-title">{english ? 'Review status' : 'حالة المراجعة'}</h1><p>{english ? 'Approval is counted only from the signed-in-project review-approval.json file.' : 'لا تُحتسب السور معتمدة إلا بوجود ملف review-approval.json المضمّن في التطبيق.'}</p></div>
    {error ? <div role="alert" className="reader-empty">{error}</div> : !counts ? <div role="status" className="reader-empty">{english ? 'Loading review status…' : 'جارٍ تحميل حالة المراجعة…'}</div> : <>
      {counts.stale > 0 && <div className="review-stale-banner" role="alert">{english ? `${counts.stale} approved surah fingerprints changed. Those surahs are no longer counted as approved.` : `تغيّرت بصمات ${counts.stale} سورة؛ أُعيدت إلى غير معتمدة.`}</div>}
      <div className="review-status-cards">
        <article className="panel"><strong>{counts.approved}</strong><span>{english ? 'Approved surahs' : 'السور المعتمدة'}</span></article>
        <article className="panel"><strong>{total - counts.approved}</strong><span>{english ? 'Surahs remaining' : 'السور المتبقية'}</span></article>
        <article className="panel"><strong>{counts.ignored}</strong><span>{english ? 'Ignored Unicode findings' : 'ملاحظات Unicode المتجاهَلة'}</span></article>
        <article className="panel"><strong>{counts.open}</strong><span>{english ? 'Open Unicode findings' : 'ملاحظات Unicode المفتوحة'}</span></article>
      </div>
      {!counts.approved && <p className="review-status-note">{english ? 'No review approval has been generated. Export the review state, verify it, then run the approval command yourself.' : 'لم يُنشأ اعتماد للمراجعة. صدّر الحالة وتحقق منها، ثم نفّذ أمر الاعتماد بنفسك.'}</p>}
    </>}
  </section>
}
