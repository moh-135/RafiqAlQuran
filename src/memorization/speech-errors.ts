export type SpeechErrorDetails = { message: string; nextStep: string }

const speechErrors: Record<string, SpeechErrorDetails> = {
  'not-allowed': {
    message: 'لم يسمح المتصفح باستخدام الميكروفون.',
    nextStep: 'من إعدادات الموقع في Edge أو Chrome، اسمح بالميكروفون. وتحقق من إعدادات خصوصية Windows وإتاحة الميكروفون لتطبيقات سطح المكتب.',
  },
  'service-not-allowed': {
    message: 'خدمة التعرف على الكلام مرفوضة من المتصفح أو النظام.',
    nextStep: 'فعّل خدمة الكلام عبر الإنترنت في إعدادات Windows، ثم أعد تحميل التطبيق وتحقق من إذن الميكروفون.',
  },
  network: {
    message: 'تعذر اتصال خدمة التعرف على الكلام بالشبكة.',
    nextStep: 'تحقق من الاتصال، وأوقف VPN أو الوكيل مؤقتًا، ثم أعد المحاولة.',
  },
  'audio-capture': {
    message: 'لم يتمكن المتصفح من الوصول إلى صوت الميكروفون.',
    nextStep: 'اختر ميكروفونًا آخر من إعدادات Windows، وتأكد أنه موصول وغير مكتوم وأن التطبيقات تستطيع استخدامه.',
  },
  'no-speech': {
    message: 'لم يلتقط المتصفح كلامًا واضحًا.',
    nextStep: 'تأكد أن الميكروفون غير مكتوم، واقترب منه وتحدث بوضوح، ثم أعد المحاولة.',
  },
  'language-not-supported': {
    message: 'خدمة المتصفح لا تدعم لغة التعرف المختارة.',
    nextStep: 'تأكد من دعم العربية السعودية (ar-SA) في إعدادات التعرف على الكلام بالمتصفح، ثم أعد المحاولة.',
  },
  aborted: {
    message: 'أُوقف التعرف على الكلام قبل اكتماله.',
    nextStep: 'ابدأ المحاولة مرة أخرى، أو تابع بالوضع اليدوي دون اتصال.',
  },
}

export function describeSpeechError(code: string): SpeechErrorDetails {
  return speechErrors[code] ?? {
    message: 'تعذر على المتصفح إكمال التعرف على الكلام.',
    nextStep: 'تحقق من الميكروفون والاتصال، ثم أعد المحاولة أو تابع بالوضع اليدوي.',
  }
}
