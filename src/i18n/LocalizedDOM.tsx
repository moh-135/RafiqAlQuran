import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ar } from './ar'
import { en } from './en'
import type { AppLanguage } from '../storage'

type Props = { language: AppLanguage; children: ReactNode }
const translatedValues = new WeakMap<Text, string>()
const originalAttributes = new WeakMap<Element, Map<string, string>>()
const skipTextSelector = '.warsh-ayah-text,.quran-script,.manual-verse-text,.session-ayah-text,[data-quran-text]'

function dictionary(language: AppLanguage): Record<string, string> { return language === 'en' ? en : ar }
function translate(value: string, language: AppLanguage) {
  const map = dictionary(language)
  if (map[value]) return map[value]
  if (language === 'en') {
    let match = value.match(/^رمز Unicode نادر (U\+[0-9A-F]+)$/u)
    if (match) return `Rare Unicode code point ${match[1]}`
    match = value.match(/^(\d+) ظهورًا؛ المحرف (U\+[0-9A-F]+) معروض للمراجعة ولم يُحذف\.$/u)
    if (match) return `${match[1]} occurrences; character ${match[2]} is shown for review and was not removed.`
    match = value.match(/^ظهر (\d+) مرة؛ هذه أولوية فحص آلي وليست حكمًا بوجود خطأ\.$/u)
    if (match) return `Appeared ${match[1]} times; this is an automated review priority, not a finding of an error.`
    match = value.match(/^التتابع (U\+[0-9A-F]+(?: \+ U\+[0-9A-F]+)*) ظهر (\d+) مرة\.$/u)
    if (match) return `Sequence ${match[1]} appeared ${match[2]} times.`
    match = value.match(/^آخر موضع محفوظ: السورة (\d+)، الآية (\d+)$/)
    if (match) return `Last saved position: Surah ${match[1]}, ayah ${match[2]}`
    match = value.match(/^آخر نتيجة محفوظة: (\d+) من (\d+) كلمة · (.+)$/)
    if (match) return `Last saved result: ${match[1]} of ${match[2]} words · ${match[3]}`
    match = value.match(/^تذكرت (\d+) من (\d+) كلمة\. سجّلت (\d+) موضعًا للمراجعة الذاتية\.$/)
    if (match) return `You remembered ${match[1]} of ${match[2]} words. ${match[3]} items were recorded for self-review.`
    match = value.match(/^الآية (\d+): (.*)$/)
    if (match) return `Ayah ${match[1]}: ${match[2]}`
    match = value.match(/^الآية (\d+) · (\d+) من (\d+) آيات$/)
    if (match) return `Ayah ${match[1]} · ${match[2]} of ${match[3]} ayahs`
    match = value.match(/^الكلمة (\d+) من (\d+)$/)
    if (match) return `Word ${match[1]} of ${match[2]}`
    match = value.match(/^سورة (\d+) · الآية (\d+)$/)
    if (match) return `Surah ${match[1]} · ayah ${match[2]}`
    match = value.match(/^السورة (\d+) · الآية (\d+)$/)
    if (match) return `Surah ${match[1]} · ayah ${match[2]}`
    match = value.match(/^الآية الجارية · (.+)$/)
    if (match) return `Current ayah · ${match[1]}`
    match = value.match(/^آيات (.+)$/)
    if (match) return `Ayahs in ${match[1]}`
    match = value.match(/^آيات محفوظة$/)
    if (match) return 'Ayahs memorized'
    match = value.match(/^سورة الاختبار$/)
    if (match) return 'Test surah'
  }
  return value
}

function preserveSpace(original: string, translated: string) {
  const leading = original.match(/^\s*/u)?.[0] ?? ''
  const trailing = original.match(/\s*$/u)?.[0] ?? ''
  return `${leading}${translated}${trailing}`
}

function localizeText(node: Text, language: AppLanguage) {
  if (node.parentElement?.closest(skipTextSelector)) return
  let source = translatedValues.get(node)
  const current = node.nodeValue ?? ''
  if (source === undefined || (current !== preserveSpace(source, translate(source, 'ar')) && current !== preserveSpace(source, translate(source, 'en')))) {
    source = current
    translatedValues.set(node, source)
  }
  const trimmed = source.trim()
  if (!trimmed) return
  const next = preserveSpace(source, translate(trimmed, language))
  if (current !== next) node.nodeValue = next
}

function localizeAttributes(element: Element, language: AppLanguage) {
  const values = originalAttributes.get(element) ?? new Map<string, string>()
  for (const attr of ['aria-label', 'title', 'placeholder']) {
    const current = element.getAttribute(attr)
    if (current === null) continue
    const source = values.get(attr) ?? current
    if (values.get(attr) === undefined || (current !== translate(source, 'ar') && current !== translate(source, 'en'))) values.set(attr, current)
    const translated = translate(source, language)
    if (current !== translated) element.setAttribute(attr, translated)
  }
  originalAttributes.set(element, values)
}

function visit(root: Element, language: AppLanguage) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) localizeText(node, language)
  localizeAttributes(root, language)
  root.querySelectorAll('*').forEach(element => localizeAttributes(element, language))
}

export default function LocalizedDOM({ language, children }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    document.documentElement.lang = language === 'ar' ? 'ar' : 'en'
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
    const root = ref.current
    if (!root) return
    if (language === 'ar') { visit(root, language); return }
    visit(root, language)
    let queuedNodes: Node[] = []
    let fullPass = false
    let frame = 0
    const flush = () => {
      frame = 0
      if (fullPass) visit(root, language)
      else queuedNodes.forEach(node => {
        if (node instanceof Element) visit(node, language)
        else if (node instanceof Text) localizeText(node, language)
      })
      queuedNodes = []
      fullPass = false
    }
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'characterData' && record.target instanceof Text) localizeText(record.target, language)
        else if (record.type === 'childList') {
          queuedNodes.push(...Array.from(record.addedNodes))
          if (queuedNodes.length > 40) fullPass = true
        } else if (record.type === 'attributes' && record.target instanceof Element) localizeAttributes(record.target, language)
      }
      if (!frame && (queuedNodes.length || fullPass)) frame = requestAnimationFrame(flush)
    })
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'title', 'placeholder'] })
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame) }
  }, [language])
  return <div className="localized-root" ref={ref}>{children}</div>
}

export function getLocaleKeys() { return { ar: Object.keys(ar).sort(), en: Object.keys(en).sort() } }
