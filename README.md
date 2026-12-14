# KD — personal, voice-first life OS

KD is a private, single-user app for one Android phone. Its main interface is your voice, in Egyptian Arabic, English, or a mix. It manages tasks, gym training, money, habits, goals and a calendar. Everything is stored **on the phone** (IndexedDB), and it works offline as an installed PWA.

```
mic → speech-to-text → intent + extraction (offline parser; optional cloud fallback)
    → validated Action → executor (the only DB writer) → IndexedDB → reply from DB result → speech
```

## Contents

- [Run it](#run-it)
- [Put it on your phone (Android PWA)](#put-it-on-your-phone-android-pwa)
- [Speech recognition: what really happens](#speech-recognition-what-really-happens)
- [Things to say](#things-to-say)
- [Features](#features)
- [Backup and restore](#backup-and-restore)
- [Optional cloud AI](#optional-cloud-ai)
- [Project layout](#project-layout)
- [Known limitations](#known-limitations)

## Run it

You need Node 20 or later.

```bash
npm install
npm run dev        # http://localhost:5173  (the mic works on localhost)
npm test           # 41 tests: parser + end-to-end conversations against a real IndexedDB
npm run build      # type-check + production build into dist/ (with service worker)
npm run preview    # serve dist/ locally
```

## Put it on your phone (Android PWA)

A PWA and the microphone both need **HTTPS**, so host the `dist/` folder somewhere with HTTPS.

**GitHub Pages (free, included):**

1. Push this folder to a GitHub repo.
2. In the repo, go to **Settings → Pages → Source** and choose **GitHub Actions**.
3. `.github/workflows/deploy.yml` tests, builds with the right base path and publishes to `https://<you>.github.io/<repo>/`.
4. Your data does **not** go to GitHub. Pages only serves the app's code; the data stays in the phone's browser storage.

**Any static host also works:** Netlify, Cloudflare Pages, your own nginx. If KD is served from a sub-path, build with `BASE=/sub-path/ npm run build`.

**Install on the phone:**

1. Open the URL in **Chrome** on Android.
2. Tap **⋮ → Add to Home screen / Install app**. The Settings screen has an install button too when Chrome offers it.
3. Open KD from the home-screen icon. It runs full screen and works offline after the first load.
4. Tap the mic once and allow **microphone** access. Long-pressing the icon gives a "Talk to KD" shortcut that opens straight into listening.
5. In **Settings**, also do the following:
   - allow **notifications** for reminders
   - turn on **Persistent storage**, so Android doesn't evict your data
   - under **Voice**, tap **Test** to check the microphone and **Test voice** to hear a spoken reply

**Updates:** when you deploy a new version, KD shows a "new version" toast. Your data isn't touched, and database changes go through versioned Dexie migrations.

## Speech recognition: what really happens

KD uses the browser's Web Speech API with language `ar-EG` by default. You can change it in Settings.

- **On-device recognition (private, offline).** Newer Chrome versions can recognise speech on the device. Settings shows whether an on-device Arabic pack is *available*, *downloadable* or *unavailable* on your phone, and can trigger the download. When it's available, KD uses it, and no audio leaves the phone.
- **Otherwise Chrome uses Google's online speech service.** In that case Chrome sends your audio to Google while you're recording. KD **asks your permission before the first time this happens**, explains it, and you can revoke it in Settings. If you say no, you can still type everything.
- KD itself never records, stores or uploads audio.
- **Typing always works**, offline included: tap the keyboard button in the assistant.
- **Spoken replies** use the phone's text-to-speech. Install an Arabic voice via **Android Settings → Text-to-speech → Google → Install voice data → Arabic**, then pick it in KD's Settings.

> ⚠️ **Not verified on a real phone yet.** I built and tested KD in a Linux container, where there's no microphone and no Android device. The parser has been tested on typed Egyptian Arabic, and the full app has been driven in a headless browser at phone size, including offline reload. But **actual Arabic speech recognition on your Android phone has not been tested by me.** Please run the checklist in *Known limitations* on your phone first.

## Things to say

These are examples; mixed Arabic and English works too.

| | |
|---|---|
| Money | «صرفت 350 جنيه بنزين و200 غدا» · «قبضت المرتب 20 ألف» · «دفعت قسط العربية» · «صرفت كام الشهر ده؟» · «فاضل كام في الميزانية؟» |
| Tasks | «فكرني بكرة الساعة 5 أكلم ماما» · «ضيف مهمة أدفع فاتورة الكهرباء يوم الخميس» · «خلصت المهمة دي» · «أجلها لبعد بكرة» · «إيه مهام النهارده؟» |
| Gym | «بدأت التمرين» · «بنش 80 كيلو 8 عدات» · «3 مجموعات 10 عدات على 60» · «زود الوزن 85» · «آخر مرة عملت سكوات كام؟» · «خلصت التمرين» |
| Body | «وزني 82.5» · «وسطي 88 سم» |
| Habits & goals | «شربت ميه» · «صليت الفجر» · «حطيت 2000 في هدف العربية» |
| General | «امسح آخر حاجة» · «لا كانت 400 مش 350» · «تقرير الأسبوع» · «إيه النظام النهارده؟» |

KD **asks instead of guessing** when something is missing, for example «صرفت على أكل» with no amount. It **confirms before deleting**, and it **warns about likely duplicates**: same amount, category and day within 3 minutes. Every change can be undone, by voice («امسح آخر حاجة») or from **More → History**.

## Features

- **Home:** greeting, a big mic, today's spending and tasks, budget status, today's workout or program day, habit chips, upcoming items, a backup reminder.
- **Tasks:**
  - priority, category, due date and time, reminders, subtasks, notes
  - daily/weekly/monthly recurrence (finishing one creates the next)
  - today/week/month/all/done views, overdue highlighting, history
  - `.ics` export for reliable phone-calendar alarms
- **Fitness:**
  - a library of 32 exercises plus your own
  - programs/splits tied to weekdays
  - a live workout with timer and rest timer (vibration)
  - sets with reps, weight, rest and notes; previous performance shown while you train; PR detection; estimated 1RM
  - per-exercise progress charts, weekly frequency and volume
  - body weight and measurements, hands-free gym mode by voice
- **Finance:**
  - EGP by default, with other currencies kept separate (never silently converted)
  - expenses, income, transfers between accounts
  - recurring payments and installments with progress
  - cash/bank/credit accounts with balances
  - category budgets plus an overall budget, with 80% and over-budget warnings
  - savings target, monthly overview, daily and 6-month charts
- **Habits:** daily targets, streaks and best streak, weekly %, a monthly heatmap calendar, and voice keywords («شربت ميه» → water).
- **Goals:** target, unit, deadline, progress by voice or by hand.
- **Calendar:** month, week and day views. Tasks, events, workouts, program days and recurring payments all appear in one place.
- **Reports:** weekly and monthly reports on screen, plus a spoken summary («اقرا التقرير»).
- **Settings:**
  - theme: dark, light or auto
  - Arabic or English UI, speech language, on-device speech status and install, consent revocation, mic test
  - voice and speed, currency, notifications
  - optional cloud AI, backup/restore/CSV, persistent storage, erase all data (requires typing a confirmation)

## Backup and restore

All data lives only on this phone, so **back up regularly**. KD reminds you every 7 days; you can change that in Settings.

- **Back up:** go to Settings → **Data & backup** → **JSON**. On Android this opens the share sheet, so you can save to Drive or Files, or send it to yourself.
- **Restore:** go to Settings → **Data & backup** → **Restore backup** and pick a `kd-backup-*.json` file. KD validates it, then replaces *all* current data in one transaction. It's all or nothing.
- **CSV export** (transactions, tasks, sets…) is for Excel or Sheets. It can't be restored.
- **Moving to a new phone:** export on the old phone, install KD on the new one, then restore.

The file format is described in [docs/DATABASE.md](docs/DATABASE.md).

## Optional cloud AI

The offline parser handles the commands above without internet. For unusual phrasing you can *optionally* connect Claude (Anthropic) through **your own tiny proxy server**, so the API key never sits in the web app.

- It's **off by default**, and you have to agree to a consent text that lists exactly what gets sent.
- It sends the sentence, the date, the last 6 conversation lines with numbers in KD's replies masked, and names of your exercises, habits, goals, payments and open tasks.
- It never sends audio, stored transactions, balances, budgets or body measurements.
- Every action Claude returns is validated again on the phone before KD runs it locally.

Setup instructions are in [server/README.md](server/README.md). In short:

```bash
cd server
npm install
ant auth login        # or: export ANTHROPIC_API_KEY=...
KD_PROXY_TOKEN=$(openssl rand -hex 24) ALLOWED_ORIGIN=https://<you>.github.io npm start
```

Then enter the proxy URL and token in KD's Settings. The proxy enables Anthropic's server-side refusal fallbacks by default; see the server README.

## Project layout

```
src/
  nlu/        normalize.ts (Arabic folding, Egyptian number words), when.ts (dates/times), parser.ts (text → actions)
  engine/     actions.ts (Action types + validation), executor.ts (only DB writer), assistant.ts (conversation,
              confirmations, clarifications, undo log), reports.ts, cloud.ts (optional)
  voice/      stt.ts (Web Speech, on-device detection), tts.ts, VoiceProvider.tsx, AssistantSheet.tsx
  db/         Dexie schema, types, exercise library
  lib/        dates, formatting, categories, settings, stats, backup, reminders, .ics export
  screens/    Home, Tasks, Fitness, Finance, Habits, Goals, Calendar, Reports, History, Settings, More
  ui/         design kit, charts, hooks, icons
server/       optional Claude proxy (Node, holds the API key)
tests/        parser + end-to-end assistant tests
docs/         DATABASE.md
```

## Known limitations

These are listed honestly.

1. **Arabic speech on your phone isn't verified by me.** I couldn't test a microphone or an Android device here. Please check on the installed PWA:
   - **Settings → Voice:** which on-device status do you see? Install the pack if it's offered.
   - Tap the mic on Home and say «صرفت 50 جنيه قهوة». It should transcribe and record the expense.
   - Turn on airplane mode and repeat. This works only if on-device recognition is available; otherwise KD tells you to type.
   - Tap **Test voice** for spoken replies. If they don't sound Arabic, install an Arabic TTS voice.
2. **Recognition quality depends on Chrome and Google**, not on KD. Egyptian dialect, numbers and mixed English are usually OK but not perfect. If a transcript is wrong, correct it by voice («لا كانت 400») or by typing.
3. **Offline speech only works with an on-device pack.** Without one, voice needs internet and your consent. Typing and the rest of the app always work offline.
4. **Reminders fire only while KD is open or recently in the background.** A PWA can't schedule alarms while it's fully closed. For must-not-miss reminders, use the **.ics export** in the task editor, which adds a phone-calendar alarm.
5. **There's no sync.** KD is single-device by design. Back up, because clearing Chrome's site data or uninstalling deletes the data. Persistent storage helps, but backups are the real safety net.
6. **The offline parser is rule-based.** It covers the phrasings above and many variants, but not every possible sentence. Unknown sentences get «مش فاهم», or go to cloud AI if you enabled it.
7. **Other currencies aren't converted.** Spending in USD and other currencies is tracked separately and isn't added into EGP totals.
8. **On-device detection uses a new Chrome API** (`SpeechRecognition.available`). In my headless test browser that call crashed the page, because that build has no speech service. Android Chrome ships it properly, but if KD ever closes when you tap the mic, turn off **On-device recognition (private)** under Settings → Voice and tell me.
