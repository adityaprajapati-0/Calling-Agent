# 🛡️ Spamify AI

> Edge-first Android AI call screening. Intercepts unknown inbound calls, runs local STT (Vosk) + TFLite classification on-device, escalates only when confidence < 0.72 to Gemma via Google AI Studio. Zero raw audio to cloud.

---

## Architecture

```
Incoming Call
    ↓
SpamifyCallScreeningService (Android)
    ↓ unknown number
SpamifyForegroundService (AI Session)
    ├─ SpamifyTTSManager  → greeting (Android TTS)
    ├─ SpamifySpeechRecognizer → Vosk STT → partial transcript
    ├─ SpamifyIntentClassifier → TFLite DistilBERT (8-class)
    │       confidence ≥ 0.72 → local decision
    │       confidence < 0.72 → CloudAiClient → backend /ai/classify → Gemma
    └─ Decision: block | forward | notify_user | continue_ai
           ↓
    CallEventBroadcaster → React Native UI
```

## Project Structure

```
d:\Spamify Ai\
├── mobile/                     # React Native 0.74 + TypeScript
│   ├── android/
│   │   ├── app/
│   │   │   ├── src/main/java/com/spamifyai/   ← All Kotlin
│   │   │   ├── src/main/res/                  ← Resources
│   │   │   ├── build.gradle
│   │   │   └── google-services.json           ← Add yours (gitignored)
│   │   ├── build.gradle
│   │   ├── settings.gradle
│   │   └── gradle.properties
│   └── src/
│       ├── screens/            ← UI (RN, dark futuristic)
│       ├── hooks/              ← useCallScreening, useBilling, etc.
│       ├── services/api.ts     ← Axios + JWT interceptors
│       └── store/index.ts      ← Zustand global state
├── backend/                    # Node.js 20 + Express
│   ├── src/routes/             ← auth, calls, spam, users, ai, devices, subscriptions
│   └── migrations/             ← 001_initial_schema.sql, 002_add_subscriptions.sql
├── ai-worker/                  # Python 3.11 + FastAPI
│   └── app/                    ← Gemma 3n-e4b-it classification
├── infra/                      # Prometheus + Grafana
└── docker-compose.yml
```

---

## Quick Start (Local Dev)

### Prerequisites

- Node.js 20+
- Python 3.11+
- Docker + Docker Compose
- Android Studio Iguana+
- JDK 17+
- React Native CLI (`npm i -g @react-native-community/cli`)

### 1 — Start backend services

```bash
# Copy and fill env files
cp backend/.env.example backend/.env
cp ai-worker/.env.example ai-worker/.env

# Start PostgreSQL, Redis, backend, AI worker
docker compose up -d
```

### 2 — Run database migrations

```bash
docker exec -it spamify-postgres psql -U spamify -d spamify \
  -f /migrations/001_initial_schema.sql \
  -f /migrations/002_add_subscriptions.sql
```

### 3 — Install mobile dependencies

```bash
cd mobile
npm install
```

### 4 — Place AI model assets

Download and copy into `mobile/android/app/src/main/assets/`:
- **Vosk model**: `vosk-model-small-en-us-0.15/` (folder)
  - Download: https://alphacephei.com/vosk/models
- **TFLite model**: `intent_classifier.tflite`
- **Vocab file**: `vocab.txt` (BERT wordpiece vocabulary)

### 5 — Firebase setup

1. Create project at https://console.firebase.google.com
2. Add Android app: package `com.spamifyai`
3. Download `google-services.json`
4. Place at `mobile/android/app/google-services.json`

### 6 — Configure Android SDK path

```bash
# Copy and edit
cp mobile/android/local.properties.example mobile/android/local.properties
# Set sdk.dir to your Android SDK path
```

### 7 — Run the app

```bash
# Start Metro bundler
cd mobile && npx react-native start

# In another terminal — build and install on emulator/device
npx react-native run-android
```

---

## Kotlin Modules

| Module | Role |
|---|---|
| `SpamifyCallScreeningService` | Android entry point for all calls |
| `SpamifyForegroundService` | AI session orchestrator (TTS→STT→classify→decide) |
| `SpamifyTTSManager` | Android TTS singleton, voice profiles (EN/HI × M/F × pro/friendly) |
| `SpamifySpeechRecognizer` | Vosk streaming STT with 3s silence detection |
| `SpamifyIntentClassifier` | TFLite DistilBERT int8, 8-class, keyword fallback |
| `DeviceFingerprintManager` | SHA256 device fingerprint, free-tier counter, Play Integrity |
| `CloudAiClient` | HTTP → `/api/v1/ai/classify` (Gemma escalation) |
| `LocalCallStore` | SQLCipher encrypted SQLite call history |
| `SpamCacheManager` | Local spam number cache (10k capacity) |
| `BillingModule` | Google Play Billing 6.x |
| `SimInfoModule` | Dual SIM / eSIM info → RN |
| `PermissionsModule` | Step-by-step permission onboarding |
| `VoiceSettingsModule` | Voice profile persistence → TTS |

## React Native Screens

| Screen | Purpose |
|---|---|
| `OnboardingScreen` | 5-step permission + call screening role setup |
| `HomeScreen` | Dashboard: stats, free tier bar, recent calls |
| `LiveCallScreen` | Real-time AI call session (TTS/STT visualization) |
| `HistoryScreen` | Call history with filter/search |
| `SettingsScreen` | AI sensitivity, voice gender/language/style, SIM info |
| `PremiumScreen` | Paywall with 3 subscription plans via Play Billing |

---

## Subscription Plans

| Plan | Price | Product ID |
|---|---|---|
| Smart Protect | ₹99/month | `spamify_smart_monthly` |
| AI Pro | ₹249/month | `spamify_pro_monthly` |
| Family Shield | ₹499/month | `spamify_family_monthly` |

---

## Security

- **Local storage**: SQLCipher (key derived from device fingerprint)
- **Network**: HTTPS only, certificate pinning for `api.spamify.ai`
- **Auth**: Phone OTP → JWT RS256 (access 15m, refresh 7d)
- **No raw audio**: Only transcripts stored/sent
- **Device abuse**: SHA256 fingerprint + Google Play Integrity API

---

## Free Tier

- 20 AI-screened unknown calls per device
- Known contacts never counted
- Rejected/missed calls never counted
- After limit: history and manual spam tagging still work
- AI auto-answer disabled until subscription purchased

### 1. Start Infrastructure

```bash
docker-compose up -d
```

This starts: PostgreSQL 16, Redis 7, Prometheus, Grafana.

### 2. Backend

```bash
cd backend
cp .env.example .env        # fill in values
npm install
npm run migrate             # run DB migrations
npm run dev                 # starts on :3000
```

### 3. AI Worker

```bash
cd ai-worker
cp .env.example .env        # fill in values
python -m venv venv
source venv/bin/activate    # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### 4. Mobile App

```bash
cd mobile
cp .env.example .env
npm install
npx react-native run-android
```

---

## Environment Variables

| Service    | File                     |
|------------|--------------------------|
| Backend    | `backend/.env.example`   |
| AI Worker  | `ai-worker/.env.example` |
| Mobile     | `mobile/.env.example`    |

---

## API Overview

| Layer     | Port  | Description               |
|-----------|-------|---------------------------|
| Backend   | 3000  | REST API + WebSocket      |
| AI Worker | 8000  | FastAPI classify endpoint |
| PostgreSQL| 5432  | Primary database          |
| Redis     | 6379  | Cache + queue             |
| Grafana   | 3001  | Monitoring dashboard      |

---

## Tech Stack

| Layer      | Technology                                   |
|------------|----------------------------------------------|
| Mobile UI  | React Native 0.74 + TypeScript               |
| Native     | Kotlin (call handling, audio, TTS, STT)      |
| Local STT  | Vosk Android SDK v0.3.47                     |
| Local AI   | TensorFlow Lite (DistilBERT int8 quantized)  |
| Backend    | Node.js 20 + Express 4 + WS                  |
| AI Worker  | Python 3.11 + FastAPI + BullMQ               |
| Cloud AI   | Gemma 3n-e4b-it (Google AI Studio)           |
| Database   | PostgreSQL 16 + Redis 7                      |
| Hosting    | Railway + Hetzner VPS                        |
| CDN        | Cloudflare                                   |

---

## Implementation Phases

- **Phase 0** ✅ — Project scaffold, DB schema, CI/CD
- **Phase 1** — Core call interception (Kotlin native modules)
- **Phase 2** — Local AI (TFLite DistilBERT)
- **Phase 3** — Cloud AI + backend fully live
- **Phase 4** — Mobile UI polish
- **Phase 5** — Spam community database
- **Phase 6** — Beta → Play Store

---

## Permissions Required (Android)

```
ANSWER_PHONE_CALLS
READ_CALL_LOG
READ_CONTACTS
RECORD_AUDIO
POST_NOTIFICATIONS
FOREGROUND_SERVICE
FOREGROUND_SERVICE_MICROPHONE
```

---

## License

Proprietary — Spamify AI © 2026
