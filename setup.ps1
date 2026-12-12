$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js 22 is required"
}

if (-not (Test-Path .env)) {
  Copy-Item .env.example .env
  function New-Secret { node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" }
  $envText = Get-Content .env -Raw
  $envText = $envText -replace '(?m)^JWT_ACCESS_SECRET=.*$', "JWT_ACCESS_SECRET=$(New-Secret)"
  $envText = $envText -replace '(?m)^JWT_REFRESH_SECRET=.*$', "JWT_REFRESH_SECRET=$(New-Secret)"
  $envText = $envText -replace '(?m)^CSRF_SECRET=.*$', "CSRF_SECRET=$(New-Secret)"
  $envText = $envText -replace '(?m)^KEY_ENCRYPTION_SECRET=.*$', "KEY_ENCRYPTION_SECRET=$(New-Secret)"
  Set-Content .env $envText -NoNewline
}

if (Get-Command docker -ErrorAction SilentlyContinue) {
  docker compose up -d --wait
} else {
  Write-Host "Docker is not installed. Start PostgreSQL 16 yourself and set DATABASE_URL in .env."
}

npm install
npx prisma generate
npx prisma migrate deploy
Write-Host "Ready. Run npm run dev"
