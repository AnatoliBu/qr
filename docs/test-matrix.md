# Q-002 — инвентарь функционала и матрица тестов

Срез: **2026-12-04**, исходный commit `1474a6036798cb9aea5de69d38e67d196df8a5cc`.
Это аудит, не реализация рефакторинга или исправлений. Источники требований:
`docs/REQUIREMENTS.md` (§2–7), `docs/DESIGN.md` (§1–5). При расхождении ниже
зафиксировано фактическое поведение; требования этим документом не переопределяются.

## Как читать

- Ссылки `путь:строка` относятся к исходному срезу. Связи подтверждены чтением кода и `rg`, без LSP/codegraph.
- **U** — unit/node:test; **E** — Playwright с проверкой результата; **A** — только получение screenshot-артефакта, не visual regression.
- «Нет» означает отсутствие прямого теста этой точки в `tests/`, а не отсутствие реализации. «Частично» означает, что assertions не закрывают весь контракт.
- Общая проверка списка registry не считается проверкой всех payload/валидаторов. Проверка options не доказывает видимый эффект или корректность скачанного файла.
- Для каждой строки последняя колонка указывает следующую задачу из §8. Тесты перечислены по assertions, не по обещаниям README/комментариев.

## 1. Каталог существующих тестов

| Метка | Файл / начало тестов | Фактически проверяется |
|---|---|---|
| U-types | `tests/qrTypes.test.mjs:6` | 10 тестов: URL; SMS; Wi-Fi payload/валидация/open network; ICS UTC/порядок дат; geo; unknown type; точный список 10 типов. Не вызывает общий `validate`. |
| U-options | `tests/buildQrOptions.test.mjs:97` | 16 тестов: options, аргументы size/margin/data, Byte/SVG, EC, shape, dots/eyes, spacing, logo, gradients, margin math, format-agnostic options. Последний тест (`:240`) проверяет локальные ext/mime-функции в тесте, **не** `exportBlob`. |
| U-binary | `tests/binary.test.mjs:39` | 2 теста сохранности байтов и больших массивов в `bytesToBinaryString`; не проверяют QR round-trip. |
| U-decode | `tests/decodeQr.test.mjs:76` | 6 тестов с подменённым ZXing: URL, singleton, ошибка → null, Blob URL/revoke при успехе и ошибке. Нет настоящих пикселей и canvas-ветки. |
| U-worker | `tests/batchGenerator.worker.test.mjs:45` | 3 теста: отсутствие старого export `createSegments`; отдельные вызовы Node-версии `qrcode` для SVG/PNG/кириллицы. **Не вызывают `self.onmessage`**, не проверяют ZIP/progress/errors/stale jobs. |
| U-worker-runtime (T09) | `tests/batchGenerator.worker.runtime.test.mjs` | 30 тестов (13 базовых + SVG-декод, ветви `errorMessage`, guard OffscreenCanvas): **actual `self.onmessage`** воркера с browser entry `qrcode` (`qrcode/lib/browser.js`, без `document`) и OffscreenCanvas-заглушкой с настоящим PNG-энкодером; ZIP распаковывается JSZip, PNG читается jsQR (ASCII/кириллица/цифры), SVG содержит цвета; progress по chunk/хвост/fallback chunk; per-row isolation и errors.txt (PNG/SVG/все строки failed/невалидный цвет); fatal: нет OffscreenCanvas, битый job, отказ `zip.generateAsync`; пустой job; SVG растеризуется из path и декодируется jsQR в exact payload (ASCII/кириллица/цифры); ветви `errorMessage` на уровне строки и fatal для PNG/SVG — Error другого realm и объект со строковым `message` сохраняют текст, строка/null/undefined/нечисловой `message` дают fallback; `OffscreenCanvas` не функция → fatal с точным текстом, SVG-job его не создаёт. |
| E-batch-worker (T09) | `tests/e2e/batch-worker.spec.ts` | 4 теста в реальном Chromium (UI Пакет → CSV → настоящий Web Worker → скачанный ZIP): PNG по умолчанию (D05) → один PNG, jsQR = `Hello`, без ошибки; PNG кириллица/цифры/URL → точные payload; SVG → растеризация в браузере и jsQR = `Hello` / `Привет мир`; 1000 строк PNG — все файлы, последний декодируется, цикл событий страницы не блокируется (max gap < 1,5 с, > 20 тиков). |
| U-css | `tests/qrPreview.test.mjs:64` | 5 текстовых проверок CSS: flex/frame/aspect-ratio, responsive size, crop-prevention `!important`, contain. Не layout в браузере. |
| U-legacy | `tests/noLegacyCss.test.mjs:41` | 3 проверки запрета старых preview selectors в app CSS/TSX и false positives; не общий аудит tokens/глобальных компонентов. |
| E-settings | `tests/e2e/settings.spec.ts:44` | 7 тестов: foreground, dot style, margin, dots-gradient меняют SVG; save-toast; normal/zero-contrast readability chip. |
| E-scanQR | `tests/e2e/qr-scannable.spec.ts:65` | 4 теста: jsQR читает preview URL, 3 dot-presets, dots-gradient, кириллицу+emoji. Для dot-presets SVG растеризуется в 640px (`:22`), остальные читают screenshot preview. Не использует UI Сканера/общий decoder и не читает скачанный файл. |
| E-smoke | `tests/e2e/smoke.spec.ts:74` | 3 теста: наличие geometry/spacing/advanced hint, scanner controls, наличие `window.Telegram.WebApp.platform`. Не доказывает работу камеры/SDK. |
| A-preview | `tests/e2e/qr-preview-screenshots.spec.ts:96` | 6 тестов-артефактов: default, colors, circle, dots-gradient, dot style, full page; PNG+metadata (`:71`). Нет `toHaveScreenshot`/baseline diff, нет автоматической оценки circle crop. |
| E-initData | `tests/e2e/initdata.contract.spec.ts:25` | 2 теста локального test-only HMAC helper; оба skipped без BOT_TOKEN/TEST_INITDATA. Не проверяют код приложения/сервер (бэкенда нет). |

Итого по исходникам: **75 unit-тестов / 8 файлов; 26 Playwright-тестов / 6 spec** (после Q-T09; до него 45 / 7 и 22 / 5)
до размножения по browser projects и условных skips. Это инвентарь, не заявление,
что все они запущены или зелёные; результаты запуска — §7.

## 2. Режимы, вкладки, контент и live-preview

| ID / точка | Где код | Тесты (U / E) | Пробел → задача |
|---|---|---|---|
| NAV-01 Генератор / Пакет / Сканер, initial generator, размонтирование при смене | `src/app/page.tsx:31`, dynamic imports `:13`, conditional mount `:72` | U: нет; E-smoke `:74`, `:99` — generator/scanner controls | Нет Пакета, полного цикла переключений, aria-selected, keyboard/focus и сохранности при remount; Skeleton не проверен → T01. |
| NAV-02 Контент / Стиль / Продвинутые, сохранение скрытых панелей | `src/components/GeneratorNew.tsx:52`, `:404`; `src/components/Generator.module.css:190` | U: нет; E-settings `:36`, `:40`, E-smoke `:83` — используют переключение | Нет проверки aria-pressed/visible/hidden и сохранения всех значений после смены вкладки → T01. |
| CNT-01 Picker, registry-driven поля, prefill, изоляция значений по типу | `src/components/generator/ContentPanel.tsx:33`, `:61`; `src/components/generator/constants.ts:58`; `src/components/GeneratorNew.tsx:155`, `:168`, `:213`; `src/lib/qrTypes.ts:1` | U-types `:111` — только список registry; E-scanQR `:126` — URL → text | Поля из registry, но picker из отдельного QR_TEMPLATES (D01); нет всех 10 форм, возврата значений и prefill/empty → T02. |
| CNT-02 Общая required/pattern/custom валидация, inline alerts и a11y | `src/components/generator/validate.ts:16`; `src/components/GeneratorNew.tsx:230`, `:277`; `src/components/generator/ContentPanel.tsx:61` | U-types — некоторые field.validate отдельно; E: нет invalid flow | Нет прямого U `validate`, required/pattern/empty/ошибок и очистки; нет E aria-invalid/describedby/alert и запрета невалидного экспорта → T02. |
| CNT-03 UTF-8 счётчик `N / 2953 байт`, лимит, стабильность при export/type change | `src/components/generator/validate.ts:20`, `:44`; `src/components/GeneratorNew.tsx:230`; `src/components/generator/ContentPanel.tsx:118` | U-binary — только byte-string; E-scanQR `:126` — текст декодируется | Нет 0/2953/2954 байт, Unicode byte-length, отсутствия обнуления после save и EC-зависимого переполнения генератора → T02/T05. |
| PRE-01 Live SVG 280, reuse instance, normalize viewBox, update без кнопки preview | `src/components/generator/useQrPreview.ts:16`, `:44`, `:97`; `src/components/GeneratorNew.tsx:277`, `:298`; `src/lib/qrConstants.ts:15` | U-options `:97`, U-css; E-settings `:44`, `:59`, `:75`, `:93` | Нет hook lifecycle/races/dynamic import failure, быстрых правок, invalid → valid, отсутствия повторных инстансов. Preview не debounced (debounce есть только у probe) → T05. |
| PRE-02 Sticky/необрезанный preview, quiet-zone, mobile/light/dark, scroll | `src/components/Generator.module.css:26`, `:51`, `:124`; `src/components/generator/useQrPreview.ts:16` | U-css; E-scanQR — часть конфигураций читается; A-preview `:177` circle, `:309` full page | Нет geometry/pixel assert отсутствия crop и лишней рамки при margin=0, circle round-trip, scroll/touch/light+dark и viewport extremes → T11. |
| PRE-03 Output summary size/format/margin/EC | `src/components/GeneratorNew.tsx:249`, `:400` | U: нет; E: нет | Нет initial/каждого изменения/соответствия реальному файлу → T06. |
| PRE-04 Readability idle/checking/ok/poor, exact payload, non-blocking | `src/components/generator/useReadabilityCheck.ts:34`, `:49`; `src/components/GeneratorNew.tsx:261` | U-decode — mocked decoder; E-settings `:129`, `:138` — ok/poor | Probe — отдельный PNG 512, а не pixels текущего SVG/экспорта; нет idle/checking, mismatch/errors/null, stale async/unmount, причин logo/spacing/EC, экспорта при poor → T05. |

### Все 10 типов

Требования называют `phone/email/event`, runtime ID — **`tel/mailto/ics`**;
aliases `phone/email/event` в registry нет. У всех общий путь UI/валидации — CNT-01/02;
проверка `registry includes all supported types` не засчитывается как encoder coverage.

| ID / тип и все поля | Где код | Тесты (U / E) | Пробел → задача |
|---|---|---|---|
| TYPE-01 URL: url, scheme normalization/domain | `src/lib/qrTypesRuntime.mjs:6` | U-types `:6`; E-scanQR `:65`; E-settings используют URL | Частично: URL edge cases/invalid UI/empty, payload export round-trip → T02. |
| TYPE-02 Текст: text (UTF-8 textarea) | `src/lib/qrTypesRuntime.mjs:39` | U encoder: нет; E-scanQR `:126` кириллица+emoji | Нет прямого encoder/required/whitespace/byte-boundary; переносы/спецсимволы в exported file → T02. |
| TYPE-03 Телефон (`tel`): phone, очистка номера и 5–15 цифр | `src/lib/qrTypesRuntime.mjs:55` | U: нет; E: нет | Payload, валидация границ/форматирования, поля и round-trip → T02. |
| TYPE-04 SMS: phone, message, SMSTO/URI encoding | `src/lib/qrTypesRuntime.mjs:77` | U-types `:17` encoder; E: нет | Нет required/невалидного телефона/empty message/спецсимволов и UI round-trip → T02. |
| TYPE-05 Email (`mailto`): address, subject, body, query encoding | `src/lib/qrTypesRuntime.mjs:103` | U: нет; E: нет | Нет encoder optional fields/query escaping; email только input type, без field validator (D02); UI/export → T02. |
| TYPE-06 Геометка: lat, lng, label; comma normalization/ranges | `src/lib/qrTypesRuntime.mjs:135` | U-types `:91`; E: нет | Нет ±90/±180/0/NaN/empty/label escaping и UI/round-trip → T02. |
| TYPE-07 Wi-Fi: ssid, auth, password, hidden; escaping/open network | `src/lib/qrTypesRuntime.mjs:180` | U-types `:25`, `:38`, `:57`; E: нет | Частично: все auth, default/whitespace/case, required SSID, UI/round-trip, одинаковая batch validation → T02/T08. |
| TYPE-08 vCard 3.0: firstName, lastName, organization, title, phone, email, website, notes | `src/lib/qrTypesRuntime.mjs:236` | U: нет; E: нет | Payload optional/required, спецсимволы/переносы в контактных полях, UI/round-trip → T02. |
| TYPE-09 MeCard: name, phone, email, address, note | `src/lib/qrTypesRuntime.mjs:272` | U: нет; E: нет | Payload/required, разделители/экранирование, UI/round-trip → T02. |
| TYPE-10 Событие (`ics`): summary, description, location, start, end | `src/lib/qrTypesRuntime.mjs:293`; date helpers `:373` | U-types `:65`, `:78`; E: нет | Нет optional dates/invalid calendar date/timezone/no-zone/escaping/full payload и UI/round-trip → T02. |

## 3. Все настройки генератора

Модель: `src/components/generator/types.ts:23` (`StyleOptions`), defaults и presets:
`src/components/generator/constants.ts:6`; нормы/default rationale — REQUIREMENTS §4.
Mapper `buildQrOptions` не делает UI-clamp: экспортный размер/margin приходят аргументами,
logo clamp выполняет эффект `GeneratorNew`, формат передаётся в `getRawData`.

| ID / точка (default; доступные значения) | Где код | Тесты (U / E) | Пробел → задача |
|---|---|---|---|
| SET-01 foreground (#000000) | `src/components/generator/StylePanel.tsx:86`; `src/components/generator/buildQrOptions.ts:32`, `:43` | U-options `:158`, `:186`; E-settings `:44` проверяет цвет SVG | Нет цветов corners при отключённом gradient, export parity; contrast math → T03/T06. |
| SET-02 background (#ffffff) | `src/components/generator/StylePanel.tsx:92`; `src/components/generator/buildQrOptions.ts:38` | U-options `:176`; E-settings `:138` задаёт белый фон для poor, A-preview `:130` | Нет изолированного background-change assert/readable config/export → T03. |
| SET-03 ColorSwatch hex/contrast-aware подпись | `src/components/generator/ColorSwatch.tsx:19`; `src/components/generator/colorUtils.ts:1` | U: нет; E-settings использует color input | Нет hex parsing/3-digit/invalid, luminance/light threshold, подписи/a11y. У input нет связанного label (D03) → T03/T11. |
| SET-04 4 цветовых пресета | `src/components/generator/constants.ts:50`; `src/components/generator/StylePanel.tsx:324` | U: нет; E: нет | Каждый preset → оба цвета/видимый SVG; precedence при активном gradient → T03. |
| SET-05 dotStyle rounded; square/rounded/extra-rounded/dots/classy/classy-rounded | `src/components/generator/constants.ts:79`; `src/components/generator/StylePanel.tsx:132`; `src/components/generator/buildQrOptions.ts:36` | U-options `:123` dots; E-settings `:59`; E-scanQR `:80` — square/dots/rounded | Нет всех шести вариантов, assert геометрии/читаемости/export каждого → T03. |
| SET-06 4 быстрых style-presets | `src/components/generator/constants.ts:72`; `src/components/generator/StylePanel.tsx:59` | E-scanQR `:80` — 3 presets; U: нет | Не проверен extra-rounded и выбранное aria-pressed; preset↔select coherence → T03. |
| SET-07 eyeOuter square; square/extra-rounded/dot | `src/components/generator/StylePanel.tsx:149`; `src/components/generator/buildQrOptions.ts:43` | U-options `:128` — square; E: нет | Все три значения и видимый finder/round-trip → T03. |
| SET-08 eyeInner square; square/dot | `src/components/generator/StylePanel.tsx:166`; `src/components/generator/buildQrOptions.ts:49` | U-options `:128` — dot; E: нет | Оба значения, independent eyes/gradient и видимый effect → T03. |
| SET-09 shape square/circle (square) | `src/components/generator/StylePanel.tsx:115`; `src/components/generator/buildQrOptions.ts:25` | U-options `:118`; A-preview `:177`; U-css contain — только правило | Нет E shape geometry/circle decode без crop, logo clip/export parity → T03/T04. |
| SET-10 dotSpacing 0–60%, step5 (0) | `src/components/generator/StylePanel.tsx:185`; `src/components/generator/buildQrOptions.ts:27`; `src/components/generator/svgExtension.ts:6`, `:13`, `:97` | U-options `:137` — fraction/undefined; E-smoke `:89` — только default 0 | Нет extension DOM/clamp/idempotence, nonzero effect для всех dot styles/всех размеров. Проверка только rect<=40 не доказывает работоспособность на paths/circles → T04. |
| SET-11 useDotsGradient/dotsGradient (off; linear, 0rad, 2 stops) | `src/components/generator/StylePanel.tsx:214`; `src/components/generator/buildQrOptions.ts:32` | U-options `:158`, `:168`, `:200`; E-settings `:93`, E-scanQR `:104`; A-preview `:222` | Нет UI on→off и восстановления solid, custom stop/type/angle, exported file → T03. |
| SET-12 useBackgroundGradient/backgroundGradient (off) | `src/components/generator/StylePanel.tsx:223`; `src/components/generator/buildQrOptions.ts:38` | U-options `:176`, `:200`; E: нет | Нет UI visible effect/on→off, flag=true без объекта, export/читаемость → T03. |
| SET-13 useCornersGradient/cornersGradient (off, оба eyes) | `src/components/generator/StylePanel.tsx:232`; `src/components/generator/buildQrOptions.ts:43` | U-options `:186`, `:200`; E: нет | Нет UI visible effect/оба eyes/on→off, flag=true без объекта, export → T03. |
| SET-14 Редактор каждого gradient: linear/radial, rotation 0–360°↔rad, оба цвета | `src/components/generator/GradientControl.tsx:21`; `src/components/GeneratorNew.tsx:101`, `:128`, `:136`, `:143`; `src/components/generator/colorUtils.ts:44` | U-options передаёт объект по identity, не редактирует; E: только enable dots | Нет conversions/UI linear↔radial/visibility angle/stop edits/preservation и независимости трёх editors → T03. |
| SET-15 logoDataUrl (нет): загрузить/заменить/удалить, preview image | `src/components/GeneratorNew.tsx:192`; `src/components/generator/StylePanel.tsx:246`; `src/components/generator/buildQrOptions.ts:24` | U-options `:146` — URL в options; E: нет | Нет FileReader/error/MIME, replace/remove/late-read, real PNG/JPEG/SVG и export → T04. |
| SET-16 logoSize 18%, UI min10, max по EC; clamp L15/M20/Q25/H30 | `src/components/generator/constants.ts:104`; `src/components/GeneratorNew.tsx:177`, `:186`; `src/components/generator/StylePanel.tsx:285`; `src/components/generator/buildQrOptions.ts:55` | U-options `:146` — только percent→fraction; E: нет | **Нет теста EC auto-clamp**, подсказки, уменьшения при переключении EC и сохранности при reload → T04. |
| SET-17 hideBackgroundDots true/false (true) | `src/components/generator/StylePanel.tsx:302`; `src/components/generator/buildQrOptions.ts:58` | U-options `:146` true/false; E: нет | Нет видимого logo cutout/round-trip/export → T04. |
| SET-18 Circle logo mask | `src/components/generator/svgExtension.ts:45` | U: нет; E: нет | clip-path circle/square toggle, defs lifecycle/id collisions, margin/размеры, parity → T04. |
| SET-19 Contrast ratio <4.5 warning | `src/components/generator/colorUtils.ts:29`; `src/components/GeneratorNew.tsx:236`; `src/components/generator/StylePanel.tsx:100` | U: нет; E-settings `:138` — decoder poor, не contrast alert | Нет 4.5 boundary/invalid hex и предупреждения, отличие solid contrast от gradient readability → T03/T05. |
| SET-20 exportSize 256–4096/step64 (1024); preview неизменен | `src/lib/qrConstants.ts:27`, `:76`; `src/components/generator/AdvancedPanel.tsx:36`; `src/components/GeneratorNew.tsx:86`, `:321` | U-options `:97` — bag size от args, не style.exportSize; E: нет | Нет min/max/rounding/invalid/validator tests; **нет E неизменности preview** и размеров реального PNG/SVG → T06. |
| SET-21 errorCorrection L/M/Q/H (H) | `src/components/generator/AdvancedPanel.tsx:55`; `src/components/generator/buildQrOptions.ts:28` | U-options `:111` L/H; E-smoke `:96` — наличие пояснения | Нет M/Q assertions, live matrix изменения/декодирования, logo cap (SET-16) → T03/T04. |
| SET-22 marginPercent 0–20/step2 (8); slider/number/−/+ | `src/lib/qrConstants.ts:42`, `:60`, `:87`; `src/components/generator/AdvancedPanel.tsx:77`; `src/components/GeneratorNew.tsx:75` | U-options `:212` math/0; E-settings `:75` SVG differs 8→0 | Нет clamp/step/±/sync, max/invalid; SVG inequality не доказывает отсутствие quiet zone или дополнительной рамки; export proportional margin → T06/T11. |
| SET-23 exportFormat png/svg (png) | `src/components/generator/AdvancedPanel.tsx:131`; `src/components/GeneratorNew.tsx:304`, `:329`, `:340` | U-options `:231` — bag не содержит format; `:240` — test-only функции; E-settings `:115` — toast default save | Нет реального SVG/PNG файла, extension/MIME/header/size/payload, формат не меняет preview → T06. |

## 4. Экспорт, состояния и локальные настройки

| ID / точка | Где код | Тесты (U / E) | Пробел → задача |
|---|---|---|---|
| SAVE-01 Один primary download, актуальная validation, отдельный QR для export | `src/components/GeneratorNew.tsx:304`, `:471`; `src/components/generator/buildQrOptions.ts:18` | U-options; E-settings `:115` toast; E-scanQR кликает save, но читает preview | Нет скачивания и decode PNG/SVG, preview/export parity для всех settings, invalid/overcapacity/null blob/rejection/double click → T06. |
| SAVE-02 navigator.share(files), canShare true/false/отсутствует | `src/components/GeneratorNew.tsx:345` | U: нет; E: нет прямого ветвления | Нет вызова с File/MIME/name/text и проверки success; mock не фиксирует share → T06. |
| SAVE-03 AbortError без fallback; другая share error → anchor download | `src/components/GeneratorNew.tsx:359`, `:368` | U: нет; E: нет | Нет отмены, canShare=false fallback, create/revokeObjectURL, названия slug, cleanup → T06. |
| SAVE-04 Success toast + success notification haptic, повтор/auto-dismiss | `src/components/GeneratorNew.tsx:59`, `:356`, `:376`; `src/components/generator/Toast.tsx:18`; `src/components/generator/haptics.ts:9` | E-settings `:115` — виден toast; U: нет | Не различены share/download success, нет haptic spy/таймера/повторного сохранения и отсутствия toast при cancel/error → T06/T10. |
| STATE-01 Loading/export overlay, empty/invalid/success/warn состояния | `src/components/GeneratorNew.tsx:315`, `:381`, `:482`; `src/components/ui/Skeleton.tsx:1` | E-settings — success/warn частично; U: нет | Нет loading/disabled/error recovery/import errors, состояние после отклонения getRawData (есть finally, нет catch для сообщения) → T05/T06/T11. |
| DRAFT-01 IndexedDB qr-suite/drafts, generator и batch keys; hydration/save/reset | `src/lib/indexedDb.ts:9`, `:26`, `:38`, `:43`; `src/hooks/useDraft.ts:6`; consumers `src/components/GeneratorNew.tsx:38`, `src/components/BatchGenerator.tsx:100` | U: нет; E helpers `tests/e2e/utils/generator.ts:51` **чистят** storage, не тестируют persistence | Нет reload/remount, независимости keys, late hydration/edit races, failed load/save/quota/unavailable IDB, parser/reset. Reset hook есть, UI reset/settings dialog нет → T07. |
| DRAFT-02 Миграция size→exportSize, margin→percent, defaults, gradient clone | `src/components/generator/migrateDraft.ts:30`; `src/components/GeneratorNew.tsx:44` | U: нет; E: нет | Нет legacy/current/corrupt draft, defaults/deep clone, invalid type/shape и миграции до первого доступа к данным → T07. |

«Настройки» в текущем UI — Style/Advanced и batch options, отдельного экрана
настроек, аккаунта, удалённого хранения или UI сброса нет. Упоминание `reset` выше
описывает доступный hook, а не пользовательскую кнопку.

## 5. Пакет и Сканер

| ID / точка | Где код | Тесты (U / E) | Пробел → задача |
|---|---|---|---|
| BAT-01 CSV header/empty rows; XLSX/XLS first sheet; import errors/file label | `src/components/BatchGenerator.tsx:59`, `:77`, `:147`, `:284` | U: нет; E: нет | CSV escaping/BOM/malformed/пустой XLSX, first-sheet/cell types, быстрые A→B imports, file errors/reset → T08. |
| BAT-02 type/Type/default text, mapping имени/UPPERCASE/русской label, все encoders | `src/components/BatchGenerator.tsx:169` | U-types — отдельные encoders, не batch parser; E: нет | Нет всех 10 типов в таблице, unknown/missing/validation dependencies, единообразия с generator → T08. |
| BAT-03 required/custom/2953, invalid rows, first20 preview и valid count | `src/components/BatchGenerator.tsx:183`, `:197`, `:218`, `:405` | U: нет; E: нет | Нет mixed-valid/invalid, >20/нулевых валидных; import-invalid rows не идут в worker/errors.txt, нужны явные assertions этого поведения → T08. |
| BAT-04 slug/SLUG/filename/name/fallback; sanitize40; ZIP filename/date | `src/components/BatchGenerator.tsx:49`, `:202`, `:253`; `src/workers/batchGenerator.worker.ts:58` | U: нет; E: нет | Нет Unicode/empty/collision/path-like slug, index prefix и имени архива → T08/T09. |
| BAT-05 Все batch options: png/svg, size256–1024 (600), EC L/M/Q/H (H), margin modules0–8 (4), fg/bg, chunk50–1000 (250) | `src/components/BatchGenerator.tsx:39`, `:299`, `:240` | U-worker `:57` — отдельный Node qrcode со своими options; E: нет | Модель отдельная от StyleOptions, margin **в модулях**, не %. Нет input bounds/валидности, передачи/сохранения каждой настройки и ZIP effects → T08/T09. |
| BAT-06 Worker dispatch/progress/disable generate/final done/error | `src/components/BatchGenerator.tsx:102`, `:221`, `:376`; `src/workers/batchGenerator.worker.ts` | U-worker-runtime: actual onmessage, progress chunk/final/fallback chunk, done/error с id; E-batch-worker: реальный Worker → ZIP | **T09 покрыто:** handler, progress, fatal error, реальный browser Worker. Осталось (T08): disable кнопки на время job, отображение прогресса в UI, stale-guard. |
| BAT-07 ZIP PNG/SVG, UTF-8, per-item isolation, errors.txt/failed | `src/workers/batchGenerator.worker.ts` | U-worker-runtime: распаковка ZIP, jsQR по PNG, UTF-8, mixed/all failed, errors.txt, сбой `generateAsync`; E-batch-worker: PNG/SVG из реального Worker | **T09 покрыто** (D05 исправлен). Осталось: нет проверки поведения при очень больших ZIP/нехватке памяти. |
| BAT-08 Stale-job id guard, replacing file, worker terminate, URL revoke/download | `src/components/BatchGenerator.tsx:107`, `:134`, `:139`, `:147`, `:253` | U: нет; E: нет | Нет старых progress/done/error после нового файла/задачи, remount, URL lifecycle; guard ответов не тестирует гонку двух async parsers → T08/T09. |
| SCN-01 Upload PNG/JPEG/WebP/SVG; shared decode/null/error | `src/components/Scanner.tsx:101`, `:229`; `src/lib/decodeQr.ts:32` | U-decode `:111`, `:139` — mocked Blob; E-smoke `:99` — наличие upload | Нет upload настоящих экспортов/пустого/битого файла, error UI/retry/unmount; **нет generate→save→scan round-trip** → T12. |
| SCN-02 Desktop camera enumerate/devices/start/stop, no camera/denied fallback | `src/components/Scanner.tsx:77`, `:154`, `:164`, `:219` | U: нет; E-smoke `:99` — только кнопка | Нет разрешений/нет devices/NotFound vs другие ошибки, fake stream QR, active/stop UI → T12. |
| SCN-03 Camera async lifecycle/controls.stop/tracks/srcObject/unmount | `src/components/Scanner.tsx:49`, `:62`, `:68`, `:183` | U: нет; E: нет | Нет stop/unmount пока await, repeat start, release tracks и late callback; камера использует ZXing напрямую, не `decodeQr` adapter → T12. |
| SCN-04 Mobile iOS/Android/TG: capture=environment через временный input, cancel cleanup | `src/components/Scanner.tsx:39`, `:118` | U: нет; E: нет | Эмуляция Pixel в config не вызывает capture-поток; нужны file change/cancel/focus/unmount/permissions → T12. |
| SCN-05 Последние20, source badge/time, consecutive camera dedupe | `src/components/Scanner.tsx:14`, `:110`, `:172`, `:248` | U: нет; E: нет | Нет ordering/cap/dedupe/file duplicates/time/source/empty/XSS-safe text display → T12. |
| DEC-01 Shared decoder URL/Blob/canvas/singleton/error/revoke | `src/lib/decodeQr.ts:13`, `:32` | U-decode; E-settings — indirect real decoder в probe; E-scanQR — другой jsQR | Нет canvas U, real decoder fixtures/corrupt inputs/concurrency; video camera обходит adapter, но использует тот же ZXing engine → T12. |

## 6. Telegram, i18n и сквозное качество

| ID / точка | Где код | Тесты (U / E) | Пробел → задача |
|---|---|---|---|
| TG-01 SDK beforeInteractive; ready/expand; standalone без Telegram | `src/app/layout.tsx:29`; `src/providers/TelegramThemeProvider.tsx:31` | E-smoke `:116` — наличие **mock**; все generator helpers inject mock | Нет real SDK load/unavailable/late SDK/no-Telegram path и spy ready/expand → T10. |
| TG-02 Theme initial/change/unsubscribe, border from hex, fallback light/dark tokens | `src/providers/TelegramThemeProvider.tsx:14`, `:45`, `:74`; `src/styles/telegram-theme.css:11`, `:89`; `src/hooks/useTelegramTheme.ts:10` | U: нет; E: нет theme assertions; A-preview — mock light | Нет themeChanged/CSS computed tokens/dark/mobile hydration/unsubscribe. `useTelegramTheme` определён, **не используется** (`rg` по src) → T10/T11. |
| TG-03 Haptic light/medium/heavy на выбор/редактирование/save, success notification | `src/components/generator/haptics.ts:2`; consumers `src/app/page.tsx:43`, `src/components/GeneratorNew.tsx:115`, `:316`, `:356` | U: нет; E stubs без spies в `tests/e2e/utils/generator.ts:118` | Нет проверки событий/типа/количества, отсутствия Telegram/частичного API/cancel → T10. |
| TG-04 MainButton setParams/onClick/offClick/hide/availability | `src/hooks/useMainButton.ts:15` | U: нет; E: нет; mock MainButton только заглушки | Hook **не вызывается** из компонентов, integration отсутствует (D04); нет lifecycle/disabled/theme/click action → T10. |
| TG-05 initData signature contract | `tests/e2e/initdata.contract.spec.ts:4`; `src/types/telegram.ts:65` | E-initData `:28`, `:37` условные | Это test-only HMAC, не runtime authentication. Не считать production security coverage; нет missing/malformed/hash-length cases → T10. |
| I18N-01 Русский UI, language/runtime locale | `src/app/layout.tsx:26`; `src/lib/qrTypesRuntime.mjs:7`; строки в `src/components/GeneratorNew.tsx:252`, `src/components/Scanner.tsx:264` | U: нет; E использует русские labels, E-scanQR `:126` — Unicode payload, не перевод | `lang="ru"` фиксирован; locale switch/catalog/provider отсутствуют (поиск src: i18n/locale/language/intl). Время результатов — браузерный toLocaleTimeString без выбранной locale. Новые языки **не требуются** текущими REQUIREMENTS/DESIGN → T13 только аудит/русский контракт, без придумывания локализации. |
| UX-01 a11y labels/keyboard/focus/alerts/tap≥44/disabled/loading | `src/components/generator/ContentPanel.tsx:61`; `src/components/generator/ColorSwatch.tsx:19`; `src/components/Generator.module.css:825`; `src/styles/telegram-theme.css:86` | E-smoke role locators/controls; U-css — не a11y | Нет keyboard-only/tap/computed focus и полного набора состояний DESIGN §4; D03 → T11. |
| UX-02 Единственный CSS owner, tokens, reduced-motion, mobile light+dark | `src/styles/telegram-theme.css:1`; `src/app/globals.css:84`; `src/app/page.css:144`, `:235`; `src/components/Generator.module.css:1` | U-css/U-legacy; A-preview, без baseline | Batch/Scanner остаются global component selectors вопреки DESIGN §1; globals содержит reduced-motion !important сверх crop-исключения. Guard ловит только legacy preview, не все расхождения; нет browser theme/motion/state assertions → T11. |
| PERF-01 Debounce, main thread/export/batch worker, большие входы | `src/components/generator/useReadabilityCheck.ts:49`; `src/components/GeneratorNew.tsx:298`, `:324`; `src/workers/batchGenerator.worker.ts` | U-binary `:52` — большой массив; E-batch-worker — 1000 строк PNG, main thread не блокируется | Preview update не debounced, single export на main thread. Batch worker: responsiveness на 1000 строк покрыта (T09); осталось 10k benchmark, cancel (нет в UI), oversize handling → T05/T06. |
| CI-01 Unit/types/lint/build/e2e и Pages base paths | `package.json:5`; `playwright.config.ts:3`, `:45`; `scripts/run-e2e.mjs:22`; `.github/workflows/tests.yml:1`; `.github/workflows/static.yml:1`; `next.config.mjs:2` | Существующие suites выше | В tests.yml нет lint step. Linux по умолчанию без WebKit; при WebKit есть skips Android smoke/6 screenshot cases. /qr и /qr/test asset/worker/SDK flows не проверены E2E; A-preview не visual gate → T14. |

## 7. Выполненные проверки и ограничения

Статический аудит охватывает production-модули и все test/spec-файлы из таблиц:
**73 точки**, 10 типов, 14 следующих задач, 5 дефектов/несоответствий.

| Команда / проверка | Результат 2026-12-04 |
|---|---|
| `pp-heavy npm ci --no-audit --no-fund` | PASS, exit 0; 485 packages, 17s после ожидания host lock. |
| `npm test` | PASS, exit 0; TypeScript + 45/45 unit, fail=0, skip=0; node:test 4352.963157ms. |
| `pp-heavy npm run build` | PASS, exit 0; Next16.0.1/Turbopack, compilation 13.5s, static pages 3/3. |
| `npm run lint` | PASS, exit 0; предупреждение зависимости baseline-browser-mapping об устаревших данных, без изменения зависимостей. Такое же предупреждение есть в build. |
| `npm run typecheck:e2e` | PASS, exit 0. Это проверка типов, не запуск браузерных сценариев. |
| Изолированные Node harnesses для D02/D05 | PASS: actual validate принимает invalid email; actual worker handler с browser qrcode даёт failed PNG ZIP / успешный SVG ZIP. Это не браузерный e2e. (D05 затем исправлен в Q-T09, см. §9.) |
| Аудит ссылок/каталога | 177 полных path:line ссылок существуют и в пределах файлов; 73 уникальных ID; 45 unit / 22 E2E случая сверены с исходниками; `git diff --check` PASS. |

Среда: Node v22.23.5 / npm10.9.9 (CI настроен на Node20). Локальные браузеры
Playwright в стандартных cache locations не обнаружены; E2E не запускались,
браузеры не устанавливались. Наличие E/A в таблицах означает существующий тест,
не локальный PASS. Сборка проверена с default basePath; `/qr` и `/qr/test` остаются
пробелом. Полные логи и команды harnesses — во внешнем incremental report
`/home/user/codex-out/ppq-qr-q-002-2/report.md`; это локальный артефакт очереди,
не переносимая часть репозитория.

## 8. Следующие задачи — по одной на модуль

Это backlog, **ничего из него в Q-002 не реализовано**. Приоритет P1 — отсутствие
проверок результата/обнаруженный дефект, P2 — неполный контракт/поддерживаемость.
У задач одна область владения; упоминание интеграционного сценария не создаёт
дублирующей задачи на тот же модуль. Общие зависимости: T02 → T08/T12,
T03/T04 → T05/T06, T08 → T09, T14 собирает уже добавленные suites.

| ID / приоритет / модуль | Область и критерии приёмки будущей задачи |
|---|---|
| T01 / P2 / Navigation (`page`, generator tabs, Skeleton) | Три режима, три вкладки, initial/active/hidden/remount, keyboard/focus/aria и lazy-loading/error states; E2E включает Пакет. |
| T02 / P1 / Content registry + validation + ContentPanel | D01/D02; table-driven encoder/валидатор по **всем 10** типам/полям, escaping/UTF-8 2953/2954, registry↔picker, inline error/a11y; E2E каждая форма → exact payload, счётчик без обнуления. |
| T03 / P1 / Style mapping/editor (`StylePanel`, ColorSwatch, GradientControl, colorUtils, buildQrOptions) | Все solid/presets/6 dots/3 outer/2 inner/2 shapes/EC, gradient on/off/type/rotation/stops и precedence; U actual helpers и E видимый effect каждого поля, не только markup inequality. A11y D03 координировать с T11. |
| T04 / P1 / Logo + SVG extension | Upload/replace/remove/error/EC cap L15/M20/Q25/H30; оба hide-dots; spacing clamp/DOM/idempotence/all shapes и размеров, circle clip; U+E, readability и export parity. |
| T05 / P1 / Preview/readability hooks | Lifecycle/import/update/races/invalid inputs, debounce preview по REQUIREMENTS, exact-payload probe states/error/stale/unmount, причины предупреждений/неблокирующий save; payload-overcapacity handling. |
| T06 / P1 / Export + AdvancedPanel + Toast | Реальные PNG/SVG artifacts: format/MIME/extension/dimensions/margin/payload; share success/unsupported/cancel/error fallback и object-URL cleanup; toast+notification оба success paths/repeat/таймер; preview независим от exportSize, loading/error recovery/main-thread cost. |
| T07 / P1 / Draft storage/migration | Реальный IndexedDB reload/remount/keys, parser/corrupt/legacy/current values/defaults/clone, load/save/reset/quota failures и async races без потери правок; U migration + browser persistence. |
| T08 / P1 / Batch import/UI/orchestration | CSV/XLSX/XLS parsing/empty/malformed, mapping/all types/valid-invalid/first20/slug, все batch options/границы, file A→B races, stale responses/download URL lifecycle; E2E import→rows→job. |
| T09 / P1 / Batch worker/ZIP — **выполнено (Q-T09)** | D05 исправлен. Покрыто: actual onmessage с browser entry qrcode (30 unit, `batchGenerator.worker.runtime.test.mjs`), реальный Chromium Worker PNG/SVG → скачанный ZIP → jsQR (4 e2e, `batch-worker.spec.ts`), progress/chunk, failed/errors.txt, per-row isolation, fatal errors, responsiveness на 1000 строк. Осталось: job 10k строк; поведение в WebKit/без OffscreenCanvas проверено только unit-заглушкой; stale-job/cancel — T08. |
| T10 / P1 / Telegram bridge (provider/theme/MainButton/haptics/initData contract) | D04; ready/expand/themeChanged/unsubscribe/fallback/dark/late SDK, MainButton integration и click/disabled cleanup, haptic spies/cancel/no SDK. Test-only initData не представлять runtime-защитой. |
| T11 / P2 / UI/CSS/a11y/design system | D03; mobile light+dark/scroll/quiet-zone zero/circle/no crop; keyboard/labels/tap-target/focus/disabled/loading/reduced-motion; CSS owner/tokens guard по DESIGN, baseline visual assertions вместо одних screenshot artifacts. |
| T12 / P1 / Scanner + shared decoder | Generator exported PNG/SVG → upload/decode exact payload; real decoder fixtures URL/Blob/canvas/errors/revoke; fake desktop camera permissions/start/stop/unmount/races, mobile capture cancel cleanup, last20/source/time/dedupe. |
| T13 / P2 / i18n surface (сейчас только ru) | Зафиксировать отсутствие переключателя/каталогов, русский lang/labels/errors/status и отображение Unicode/time. Не добавлять языки или selector без отдельного продуктового решения владельца. |
| T14 / P2 / Test infrastructure/CI/static paths | Обеспечить REQUIREMENTS gates lint/types/unit/build/e2e, контролируемые browser projects/skips/secrets, быстрые точные selectors вместо 30s fallback, static /qr и /qr/test incl. worker URLs; каталог fixtures/artifacts и воспроизводимые visual assertions. |

## 9. Найденные дефекты/несоответствия — не исправлены

Здесь отдельно указана степень подтверждения: статическое доказательство или
исполнение изолированного модуля; браузерные шаги ниже — сценарии воспроизведения,
не утверждение о выполненном Playwright-прогоне.

### D01 — Type picker не генерируется из registry (REQUIREMENTS §3)

- Доказательство: `src/components/generator/ContentPanel.tsx:34` обходит QR_TEMPLATES из `src/components/generator/constants.ts:58`, а не QR_TYPES; поля (`src/components/generator/ContentPanel.tsx:61`) действительно registry-driven. U-types `:111` проверяет только runtime список и не ловит drift picker.
- Воспроизведение для будущего regression-теста: в изолированной fixture добавить один registry type без правки генератора → открыть Контент → новый type отсутствует. Для текущих 10 типов списки совпадают; **не** заявляется, что какой-то из этих 10 сейчас скрыт.
- Ожидается: registry — источник и полей, и доступных типов. Задача T02; код в этом аудите не менялся.

### D02 — Email `address` не проверяется общим валидатором

- Доказательство: `src/lib/qrTypesRuntime.mjs:108` задаёт required и `type: email`, но не validate/pattern; `src/components/generator/validate.ts:24` проверяет только required/custom/pattern. В UI нет form submit/reportValidity; download — button с `onClick` (`src/components/GeneratorNew.tsx:471`).
- Шаги: Контент → Email → address=`not-an-email` → Скачать QR. Нативный input.type сам по себе не блокирует этот handler.
- Фактический результат pure validation: valid=true, payload начинается `mailto:not-an-email`; ожидается inline ошибка и отказ save некорректного адреса. Подтверждение чистого модуля/команда — в отчёте. Задача T02.

### D03 — У color input нет accessible name (REQUIREMENTS §6 / DESIGN §4)

- Доказательство: `src/components/generator/ColorSwatch.tsx:21` выводит label отдельно от input (`:36`), без htmlFor/id/aria-label; compact-вариант выводит span. Gradient type select (`src/components/generator/GradientControl.tsx:50`) тоже имеет только соседний span.
- Шаги: Стиль → проверить accessible name у конкретных `input[type=color]` (не считать их textbox); включить gradient → проверить accessible name type select. Предпочтительный regression assertion: `toHaveAccessibleName`.
- Результат по DOM-разметке: labels не связаны, имена отсутствуют. Ожидаются доступные имена для foreground/background/обоих stops и gradient type. Задачи T03/T11.

### D04 — Telegram MainButton hook есть, но интеграция не подключена

- Доказательство: `rg -n 'useMainButton' src` находит только определение `src/hooks/useMainButton.ts:15`; GeneratorNew не импортирует/не вызывает hook. Требование REQUIREMENTS §6 — main-button integration intact.
- Шаги: открыть generator с Telegram mock, который логирует MainButton.setParams/onClick; заполнить валидный URL. Не будет регистрации native main action. Визуальная HTML-кнопка save при этом существует и это не дефект standalone-download.
- Ожидается: действующая native MainButton integration по требованию. Подтверждено статически, не на реальном Telegram клиенте. Задача T10.

### D05 — PNG batch использует DOM canvas внутри Web Worker — ИСПРАВЛЕН (Q-T09)

- Исправление: воркер рисует PNG через `OffscreenCanvas` (`QRCode.toCanvas` + `convertToBlob`); без `OffscreenCanvas` PNG — fatal error с понятным текстом (вместо ZIP только с errors.txt); сообщения об ошибках читаются не только из `instanceof Error` (ошибки другого realm больше не «неизвестная ошибка»). Красный тест до фикса: `tests/e2e/batch-worker.spec.ts` (реальный Chromium) — 3 failed из 4; зелёный после: 4 passed. Описание ниже — историческое, до исправления.

- Статический call path: `src/workers/batchGenerator.worker.ts:64` вызывает `qrcode.toDataURL(payload, options)` без canvas. Установленный qrcode 1.5.4 перенаправляет browser entry в `node_modules/qrcode/lib/browser.js:71`; renderer требует `document.createElement('canvas')` (`node_modules/qrcode/lib/renderer/canvas.js:13`). В worker нет document. Текущие U-worker `:57` используют Node-реализацию, потому этого не ловят.
- Шаги: Пакет → загрузить CSV `type,text,slug` с одной строкой `text,Hello,hello` → оставить default PNG → Сформировать ZIP → скачать и распаковать.
- Ожидается: один PNG. В изолированном исполнении **actual worker onmessage** с browser entry qrcode без document: PNG → failed=1, ZIP содержит только errors.txt; SVG → failed=0 и 0001_text_hello.svg. Прямой вызов browser API показывает `You need to specify a canvas element`; VM handler сообщает «неизвестная ошибка» (Error другого realm). Логи/команда — в отчёте; end-to-end browser воспроизведение отдельно не выполнялось. Задача T09; не исправлялось.
