# تدقيق الخصوصية والأمان قبل النشر العام

تاريخ استكمال الفحص: 2026-12-15. قرأت الملف الحالي مباشرة؛ كان يحتوي على 5,895 علامة استفهام بدل الأحرف العربية، لذلك كانت عناوينه ونتائجه غير مقروءة. أعدت كتابة هذا التقرير وحده بصيغة UTF-8 سليمة، وأضفت فحص أحجام الملفات المرشحة للرفع. لم أغيّر ملفات المشروع الأخرى، ولم أنشر أو أدفع شيئًا.

## 1. النطاق والمنهج

راجعت قواعد `.gitignore` والملفات المرشحة، وسير GitHub Actions، ومسارات الاتصال الخارجية، ومخازن بيانات التطبيق، وحقن الشيفرة، وسياسة CSP، وعينات الصور، وأحجام الملفات. لا يوجد مجلد `.git` ولا أمر Git في بيئة العمل؛ لذا قائمة الملفات أدناه هي الملفات غير المستثناة بحسب قواعد ignore الحالية، وليست تأكيدًا لما هو مسجّل فعليًا في Git. الملفات المستثناة إذا كانت متتبعة مسبقًا ستظل قابلة للرفع.

## 2. خلاصة البنود المطلوبة

| البند | النتيجة |
|---|---|
| أمان سير العمل | الإعدادات بأقل صلاحيات عملية: `contents: read` للبناء، وصلاحيات Pages وOIDC والنظر في Actions ضمن مهمة النشر فقط. الإجراءات مثبتة بإصدارات محددة. لم أجد `pull_request_target` أو أسرارًا أو تنفيذًا لكود PR غير موثوق. سير العمل ينشر عند push إلى `main` أو تشغيله يدويًا. |
| الاتصالات الخارجية وحقن الشيفرة | اتصالات التطبيق المعروفة هي Web Speech API عبر المتصفح وواجهات/ملفات MP3Quran. التطبيق لا يملك خادمًا يرسل إليه بيانات المستخدم. لم أعثر على `innerHTML` أو `eval` أو `new Function` أو `document.write`؛ النصوص تعرض عبر React. |
| CSP على Pages | لا توجد CSP حاليًا. Pages لا يتيح إعداد رؤوس HTTP المخصصة من ملفات المستودع؛ يمكن وضع CSP أساسية في meta، مع محدودية توجيهات meta والحاجة للسماح بسكربت الثيم المضمّن عبر hash مناسب. |
| إعداد أول commit | لا يوجد `author` في `package.json`، ولا Git أو تاريخ commits لفحصه. اضبط `git config user.name` باسم العرض و`git config user.email` بعنوان GitHub noreply الخاص بك، ثم راجع `git log` و`git status`. |
| الترخيص | أُضيف ترخيص MIT لكود المشروع في `LICENSE` والحقل `license` في `package.json` وملف القفل. نص القرآن والخط والصوت باقون تحت الشروط المنفصلة الموثقة في `public/THIRD_PARTY.md`. |
| عينة اللقطات | عاينت بصريًا لقطة القارئ، ولقطة جلسة التسميع، ولقطة إعدادات إنجليزية داكنة. تعرض واجهة التطبيق فقط ولا يظهر شريط النظام أو اسم الحساب أو بيانات مستخدم حقيقية في العينات. لم أجر OCR شاملًا لكل اللقطات. |
| قائمة الملفات والأحجام | وفق `.gitignore` المحدّث توجد 86 ملفًا مرشحًا للرفع حاليًا (وتشمل LICENSE والتقرير نفسه). اثنان منها أكبر من 1MB؛ القائمة التفصيلية أدناه. لا يمكن تأكيد الفهرس الفعلي دون Git. |

## 3. الملفات المرشحة للرفع الأكبر من 1MB

| الملف | الحجم بالبايت |
|---|---:|
| `public/quran/warsh-edition.json` | 2,199,046 |
| `src/data/warsh-checksums.json` | 1,466,034 |

هذه النتائج من ملفات غير مستثناة حاليًا. استثناء `.gitignore` لا يسحب ملفًا سبق تتبعه من Git.

أُضيف الآن `/verify-report.json` باستثناء جذري فقط؛ سكربت `npm run verify:quran` يعيد توليده عند البناء. صفحات التطبيق تقرأ ملخص التقرير من `public/quran/verify-report.json`، وهذا الملف العام لا يستثنيه النمط الجذري. عند غيابه تعرض شاشتا المراجعة وحالة المراجعة «لم يُنشأ بعد، شغّل البناء» بدل التعطل.

## 4. نتائج الخصوصية والأمان التفصيلية

### معلومات شخصية وأسرار

لم أجد في الملفات المرشحة مسارات جهاز مطلقة، أو اسم الحساب/الحاسوب، أو بريدًا أو رقم هاتف يعود لصاحب المشروع، أو مفاتيح API أو tokens أو كلمات مرور أو ملفات `.env` أو شهادات وبيانات اعتماد. لا يوجد `public/review-approval.json`، ولم أجد تصدير مراجعة أو ملاحظات مراجع شخصية داخل المشروع. سلاسل SHA-256 في تقارير وبيانات ورش بصمات سلامة وليست أسرار وصول. ظهر بريد صيانة عام لطرف ثالث في `package-lock.json:4174`، وأُخفي جزء منه هنا: `i@…me`؛ لا يبدو أنه يخص صاحب المشروع.

### ما يحفظ محليًا وما قد يخرج من الجهاز

يستخدم التطبيق IndexedDB لتخزين الإعدادات والتقدم والملاحظات وقرارات مراجعة ورش والتنزيلات الصوتية وسجلات المحاولات. يحفظ الثيم نسخة صغيرة في `localStorage`. عينات الكلمات المختلف عليها اختيارية وإعدادها الافتراضي متوقف؛ عند تفعيلها تحفظ كلمات وبدائل محدودة محليًا ويمكن تصديرها. لا يحفظ التطبيق صوت الميكروفون أو التفريغ الكامل.

يستخدم التسميع الصوتي `SpeechRecognition`/`webkitSpeechRecognition` الذي يوفره المتصفح (`src/components/MemorizationTest.tsx:21,123` و`src/components/ContinuousSpeechSession.tsx:18,81`). تعرض شاشة الاختبار أن الصوت يعالَج عبر خدمة المتصفح (`MemorizationTest.tsx:253,257`). قد يرسل المتصفح الصوت إلى مزوده؛ لا يحدد التطبيق جهة المعالجة ولا يضمن أنها محلية. لم ألتقط حركة شبكة فعلية، وهذا استنتاج من واجهة البرمجة والكود.

يجلب مشغل التلاوة بيانات القارئ والتوقيتات من MP3Quran ويطلب ملف الصوت من مصدره (`src/components/WarshAudio.tsx:82-95,185` و`src/data/warsh-audio.ts:25-58`). يرى المصدر طلب HTTP المعتاد، مثل عنوان IP وبيانات المتصفح/المرجع، ومعرّف القارئ والسورة المطلوبة. لا يرسل التطبيق للمصدر اسم مستخدم أو ملاحظات المراجعة أو سجل الحفظ. تنزيل السورة اختياري وتخزينه محلي في IndexedDB.

### ملفات يجب عدم رفعها

تستثني `.gitignore` مجلدات `node_modules/` و`dist/` و`test-results/` و`playwright-report/` و`artifacts/` و`fonts-eval/` و`experiments/asr-eval/`، وكذلك `my-recordings/` ولقطة الجذر `reader-preview.png` وملفات مفاتيح محددة. يوجد 73 PNG داخل `artifacts/` بحجم إجمالي يقارب 6.84 MB. أظهرت مراجعة metadata لصور PNG عدم وجود chunks من نوع EXIF أو نص أو طابع وقت؛ كما أن metadata الخط يذكر Scheherazade New 4.500 ولا يحتوي اسم شخص أو مسارًا محليًا.

يتضمن `experiments/asr-eval/` بيئة Python محلية كبيرة وثلاثة أوزان نماذج بحجم إجمالي 3,502,561,315 بايت. مجلد `my-recordings` موجود داخله؛ لم أجد ملفات امتدادات الصوت الشائعة عند مسح الامتدادات، لكن لم أفحص كل ملف في البيئة أو أفكك الأوزان. خارج المجلدات المستثناة لم أرصد سجلات أو traces أو ملفات صوت شائعة. يُستحسن مستقبلًا تعميم الاستثناءات على `*.log` و`*.trace` و`*.wav` و`*.mp3` و`*.webm` و`.venv/` و`__pycache__/`؛ لا توجد قواعد عامة لها حاليًا.

### GitHub Actions

`.github/workflows/pages.yml:8-10` يحدد `contents: read` للبناء؛ ومهمة النشر في الأسطر 48-51 تمنح `pages: write` و`id-token: write` و`actions: read`. الإجراءات مثبتة بإصدارات محددة: `actions/checkout@v7.0.1`، `actions/setup-node@v6.1.0`، `actions/configure-pages@v6.0.0`، `actions/upload-pages-artifact@v5.0.0`، و`actions/deploy-pages@v5.0.1`. لم أجد `pull_request_target` أو استخدام secrets. يعتمد النشر على push إلى `main` أو تشغيل يدوي، ولم أشغّل Workflow فعليًا.

### الخادم وCSP وحقن الشيفرة

إعداد المعاينة المحلية يستخدم `127.0.0.1:4173` في `scripts/start-preview.ps1` ولا يعرض خادمًا على `0.0.0.0`. لا يوجد إعداد CSP أو ملف رؤوس في المشروع. يمكن تجربة CSP عبر meta بعد حصر نطاقات MP3Quran وخدمة الخط/التطبيق، مع hash لسكربت الثيم المبكر في `index.html`. رؤوس مثل `frame-ancestors` وسياسة التقرير تتطلب رؤوس HTTP ولا يمكن ضبطها من meta وحدها. فحصت الكود بحثًا عن `innerHTML` و`outerHTML` و`dangerouslySetInnerHTML` و`eval` و`new Function` و`document.write` ولم أجد استعمالًا لها.

### اعتماديات npm

`npm audit --omit=dev` أعاد صفر ثغرات. التدقيق الكامل أبلغ عن ثلاث ثغرات متوسطة متعلقة بـ`glob` و`minimatch` عبر `workbox-build`، وهي ضمن شجرة التطوير/البناء وليست اعتماديات تشغيل مباشرة. أفاد npm بوجود إصلاح متاح. لم أطبّق ترقية؛ المقترح هو `npm audit fix` في فرع منفصل، ثم مراجعة lockfile وإعادة الاختبارات والبناء.

### نص خصوصية مقترح (لم يُضف)

> تحفظ إعداداتك وتقدمك وملاحظات المراجعة وسجل المحاولات والتنزيلات الصوتية محليًا في هذا المتصفح. لا يرفع التطبيق هذه البيانات إلى خادم خاص به. عند اختيار التسميع الصوتي، يستخدم التطبيق خدمة التعرف التي يوفرها المتصفح؛ وقد يرسل المتصفح صوت الميكروفون إلى مزود خدمته لمعالجته. لا يحفظ التطبيق تسجيل الميكروفون أو التفريغ الكامل. لا تحفظ عينات الكلمات المختلف عليها إلا إذا فعّلت ذلك صراحة.

## 5. ما لم أستطع فحصه

- تعذّر فحص Git index وتاريخ commits أو معرفة ما إذا كانت ملفات مستثناة متتبعة مسبقًا؛ لا يوجد `.git` ولا أمر Git.
- فحصت ثلاث لقطات بصريًا وmetadata للصور، ولم أجر OCR لكل لقطة من الـ73.
- لم أفكك أوزان ASR أو أفحص كل ملفات بيئة Python البالغ عددها 26,401 ملفًا.
- لم ألتقط الشبكة من متصفح فعلي أو أشغّل Workflow/Pages؛ وصف الاتصالات مبني على الكود.
- npm audit يفحص قاعدة advisories ولا يثبت إمكانية الاستغلال؛ لم أطبق التحديث المقترح.

## 6. قائمة الملفات غير المستثناة حاليًا

> القائمة التالية بحسب مسارات الملفات الموجودة وقواعد `.gitignore` فقط؛ يلزم التحقق من Git index قبل أول commit. العدد 86 ملفًا ويشمل `publish-audit.md`.

### `.github/workflows/`
- `pages.yml`

### جذر المشروع
- `.gitignore`
- `LICENSE`
- `index.html`
- `package-lock.json`
- `package.json`
- `playwright.config.ts`
- `playwright.pages.config.ts`
- `postcss.config.js`
- `quran-update-diff.json`
- `quran-update-diff.md`
- `README.md`
- `start-app.bat`
- `tailwind.config.js`
- `tsconfig.app.json`
- `tsconfig.json`
- `tsconfig.node.json`
- `verify-report.md`
- `vite.config.ts`
- `publish-audit.md`

### `assets/shortcut/`
- `rafiq-al-quran.ico`

### `docs/`
- `font-evaluation.md`
- `quran-verification.md`
- `warsh-review-priority.json`

### `public/`
- `icon.svg`
- `THIRD_PARTY.md`

### `public/fonts/`
- `NOTICE.txt`
- `OFL-ScheherazadeNew.txt`
- `quran-current.woff2`

### `public/quran/`
- `review-checksums.json`
- `review-priority.json`
- `verify-report.json`
- `warsh-edition.json`

### `scripts/`
- `audit-matcher.mjs`
- `build-pages.mjs`
- `compare-quranpedia.mjs`
- `create-shortcut-icon.mjs`
- `create-shortcut.ps1`
- `prepare-warsh-data.mjs`
- `review-approve.mjs`
- `serve-pages-subpath.mjs`
- `start-preview.ps1`
- `update-quran-baseline.mjs`
- `verify-quran.mjs`
- `write-review-checksums.mjs`

### `src/`
- `App.tsx`
- `main.tsx`
- `storage.ts`
- `styles.css`
- `vite-env.d.ts`

### `src/components/`
- `ContinuousSpeechSession.tsx`
- `MemorizationTest.tsx`
- `QuranReader.tsx`
- `ReviewStatus.tsx`
- `WarshAudio.tsx`
- `WarshReview.tsx`

### `src/config/`
- `base-url.ts`
- `quran-font.ts`

### `src/data/`
- `quran.ts`
- `README.md`
- `warsh-audio.ts`
- `warsh-checksums.json`
- `warsh-schema.ts`
- `warsh.ts`

### `src/i18n/`
- `ar.ts`
- `en-extra.ts`
- `en.ts`
- `LocalizedDOM.tsx`
- `surah-latin.ts`

### `src/memorization/`
- `continuous-session.ts`
- `masked-word.ts`
- `matcher.ts`
- `orthographic-variants.ts`
- `speech-errors.ts`
- `speech-matcher.ts`

### `src/review/`
- `review-state.ts`

### `tests/browser/`
- `reader.spec.ts`

### `tests/pages/`
- `pages.spec.ts`

### `tests/unit/`
- `continuous-session.test.ts`
- `i18n.test.ts`
- `masked-word.test.ts`
- `matcher.test.ts`
- `quran-asr-coverage.test.ts`
- `review-state.test.ts`
- `speech-errors.test.ts`
- `speech-matcher.test.ts`
