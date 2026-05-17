# setup.ps1 — Full Spamify AI local dev setup (Windows PowerShell)
# Run from the repo root:  .\scripts\setup.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent

function Log($msg) { Write-Host "  $msg" -ForegroundColor Cyan }
function Ok($msg)  { Write-Host "  [ok] $msg" -ForegroundColor Green }
function Warn($msg){ Write-Host "  [warn] $msg" -ForegroundColor Yellow }
function Err($msg) { Write-Host "  [error] $msg" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "================================================" -ForegroundColor Magenta
Write-Host "   Spamify AI — Dev Setup" -ForegroundColor Magenta
Write-Host "================================================" -ForegroundColor Magenta
Write-Host ""

# ─── 1. Python check ──────────────────────────────────────────────────────────
Log "Checking Python..."
try {
    $pyver = python --version 2>&1
    Ok $pyver
} catch {
    Err "Python not found. Install Python 3.11+ from https://python.org"
}

# ─── 2. Install Python deps for model scripts ─────────────────────────────────
Log "Installing Python model dependencies..."
python -m pip install -q -r "$Root\scripts\requirements.txt"
Ok "Python deps installed"

# ─── 3. Download AI models ────────────────────────────────────────────────────
Log "Downloading AI model assets..."
python "$Root\scripts\download_models.py"

# ─── 4. Node / mobile ─────────────────────────────────────────────────────────
Log "Installing mobile npm packages..."
Set-Location "$Root\mobile"
npm install --silent
Ok "npm install done"

# ─── 5. Backend npm ───────────────────────────────────────────────────────────
Log "Installing backend npm packages..."
Set-Location "$Root\backend"
npm install --silent
Ok "backend npm install done"

# ─── 6. Docker services ───────────────────────────────────────────────────────
Set-Location $Root
Log "Starting Docker services (Postgres, Redis, backend, ai-worker)..."
try {
    docker compose up -d
    Ok "Docker services started"
} catch {
    Warn "Docker not running or not installed — skip. Start manually with: docker compose up -d"
}

# ─── 7. Reminder: manual steps ────────────────────────────────────────────────
Write-Host ""
Write-Host "================================================" -ForegroundColor Magenta
Write-Host "   Setup complete. Manual steps remaining:" -ForegroundColor Magenta
Write-Host "================================================" -ForegroundColor Magenta
Write-Host ""
Write-Host "  1. Copy env files and fill API keys:" -ForegroundColor Yellow
Write-Host "       copy backend\.env.example backend\.env"
Write-Host "       copy ai-worker\.env.example ai-worker\.env"
Write-Host "       # Set GOOGLE_AI_API_KEY, JWT_SECRET in both"
Write-Host ""
Write-Host "  2. Add Firebase:" -ForegroundColor Yellow
Write-Host "       Place google-services.json at:"
Write-Host "       mobile\android\app\google-services.json"
Write-Host ""
Write-Host "  3. Set Android SDK path:" -ForegroundColor Yellow
Write-Host "       copy mobile\android\local.properties.example mobile\android\local.properties"
Write-Host "       # Edit sdk.dir to your Android SDK path"
Write-Host ""
Write-Host "  4. Run migrations:" -ForegroundColor Yellow
Write-Host "       docker exec -it spamify-postgres psql -U spamify -d spamify -f /migrations/001_initial_schema.sql"
Write-Host "       docker exec -it spamify-postgres psql -U spamify -d spamify -f /migrations/002_add_subscriptions.sql"
Write-Host ""
Write-Host "  5. Run the app:" -ForegroundColor Yellow
Write-Host "       cd mobile"
Write-Host "       npx react-native start"
Write-Host "       # In another terminal:"
Write-Host "       npx react-native run-android"
Write-Host ""
