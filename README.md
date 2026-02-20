<p align="center">
  <img src="https://img.shields.io/badge/Node.js-22_LTS-339933?logo=node.js&logoColor=white" alt="Node.js 22 LTS" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white" alt="TypeScript 5.x" />
  <img src="https://img.shields.io/badge/pnpm-10-F69220?logo=pnpm&logoColor=white" alt="pnpm 10" />
  <img src="https://img.shields.io/badge/Turborepo-monorepo-000?logo=turborepo&logoColor=white" alt="Turborepo" />
  <img src="https://img.shields.io/badge/License-Proprietary-blue" alt="License" />
  <img src="https://img.shields.io/badge/Build-33%2F33_passing-brightgreen" alt="Build" />
</p>

<h1 align="center">🦞 ClawOS</h1>
<h3 align="center">AI Agent Operating System — Local-first, Secure, Multi-channel</h3>

<p align="center">
  <strong>Personal AI asistanınızı güvenli bir işletim sistemi gibi çalıştırın.</strong><br/>
  Sandbox izolasyonu · İnsan onayı · 10 kanal · Kurumsal RBAC · Tam gözlemlenebilirlik
</p>

---

## 📑 İçindekiler

- [Nedir?](#-nedir)
- [Mimari](#-mimari)
- [Hızlı Başlangıç](#-hızlı-başlangıç)
- [Monorepo Yapısı](#-monorepo-yapısı)
- [Geliştirme](#-geliştirme)
- [Test & Kalite](#-test--kalite)
- [Yapılandırma (Environment)](#-yapılandırma-environment)
- [API Referansı](#-api-referansı)
- [Veritabanı](#-veritabanı)
- [Docker ile Çalıştırma](#-docker-ile-çalıştırma)
- [Kubernetes (Helm)](#-kubernetes-helm)
- [Güvenlik](#-güvenlik)
- [Kanal Adaptörleri](#-kanal-adaptörleri)
- [Marketplace & Ecosystem](#-marketplace--ecosystem)
- [Katkıda Bulunma](#-katkıda-bulunma)
- [Dokümantasyon](#-dokümantasyon)
- [Lisans](#-lisans)

---

## 🦞 Nedir?

**ClawOS**, AI ajanlarınız için tam donanımlı bir "işletim sistemi"dir. OpenClaw projesinden yola çıkarak, kişisel kullanımdan kurumsal dağıtıma kadar ölçeklenebilir, güvenli ve gözlemlenebilir bir altyapı sunar.

### Temel Özellikler

| Özellik | Açıklama |
|---|---|
| 🔒 **Sandbox İzolasyonu** | Her araç çağrısı process/container/WASM sandbox'ında çalışır |
| ✅ **İnsan Onayı** | Kritik eylemler otomatik onay kuyruğuna düşer (TTL + auto-expire) |
| 🧠 **Akıllı Bellek** | Oturum belleği + semantik RAG (pgvector-ready) |
| 🛡️ **5 Katmanlı Güvenlik** | Prompt injection, CSRF, SSRF, rate limiting, DLP |
| 📡 **10 Kanal** | WebChat, Slack, WhatsApp, Telegram, Discord, Teams, Signal, iMessage, Lark, Feishu |
| 📊 **Tam Gözlemlenebilirlik** | Audit log, maliyet takibi, SIEM/OTel entegrasyonu |
| 🏢 **Kurumsal Hazır** | RBAC, SAML SSO, SCIM, LDAP, MFA, workspace izolasyonu |
| 🔐 **Vault** | AES-256-GCM şifreleme, OS Keychain / DPAPI / HashiCorp desteği |

---

## 🏗 Mimari

ClawOS **dört düzlem mimarisi** kullanır:

```
┌───────────────────────────────────────────────────────────────────┐
│                        CONTROL PLANE                              │
│  Gateway (Fastify) · Auth · Rate Limiter · Session Manager        │
├───────────────┬──────────────────────┬────────────────────────────┤
│  POLICY PLANE │   EXECUTION PLANE    │     OBSERVABILITY PLANE    │
│               │                      │                            │
│  Policy Engine│  Agent Runtime       │  Audit Logger              │
│  Approval     │  Sandbox Runner      │  Cost Manager              │
│  Prompt Guard │  Worker Pool         │  SIEM + OTel               │
│  DLP Rules    │  Vault Service       │  Recovery (WAL + DLQ)      │
│  RBAC + SAML  │  Memory Manager      │  Watchdog                  │
└───────────────┴──────────────────────┴────────────────────────────┘
                              │
              ┌───────────────┼───────────────┐
              │               │               │
          Channels        Web Panel       Marketplace
     (10 adaptör)      (Next.js 16)    (Skill Ekosistemi)
```

### Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Runtime | Node.js 22 LTS |
| Dil | TypeScript 5.x (strict mode) |
| API Server | Fastify v5 |
| ORM | Drizzle ORM |
| Veritabanı | SQLite (personal) / PostgreSQL (team/enterprise) |
| Web Panel | Next.js 16 (App Router) |
| Build | Turborepo + pnpm workspaces |
| Test | Vitest + Playwright |
| Container | Docker Compose / Helm / gVisor (sandbox) |

---

## 🚀 Hızlı Başlangıç

### Gereksinimler

- **Node.js** ≥ 20 (22 LTS önerilir)
- **pnpm** ≥ 10
- **Git**

### Kurulum

```bash
# 1. Repoyu klonlayın
git clone https://github.com/your-org/clawos.git
cd clawos

# 2. Bağımlılıkları yükleyin
pnpm install

# 3. Projeyi derleyin
pnpm build

# 4. Geliştirme modunda başlatın
pnpm dev
```

Gateway varsayılan olarak `http://localhost:18789` adresinde, web panel `http://localhost:3000` adresinde çalışır.

### İlk Sağlık Kontrolü

```bash
curl http://localhost:18789/api/v1/health
# ✅ {"status":"ok","uptimeMs":...}
```

---

## 📁 Monorepo Yapısı

```
clawos/
├── packages/
│   ├── core/                    # Çekirdek paketler
│   │   ├── gateway/             # Ana API sunucusu (Fastify)
│   │   ├── agent/               # Ajan runtime & planlayıcı
│   │   ├── audit/               # Audit loglama
│   │   ├── memory/              # Oturum belleği + semantik bellek
│   │   ├── policy-engine/       # Politika motoru & onay akışı
│   │   ├── recovery/            # WAL + checkpoint + dead-letter queue
│   │   ├── sandbox/             # Process/Container/WASM izolasyonu
│   │   ├── security/            # Prompt guard, CSRF, SSRF, WS origin
│   │   ├── shared-types/        # Ortak TypeScript tipleri
│   │   └── vault/               # Ajan-kör sır yönetimi
│   ├── channels/                # Kanal adaptörleri
│   │   ├── webchat/             # WebChat (yerleşik)
│   │   ├── slack/               # Slack Bot
│   │   ├── whatsapp/            # WhatsApp (Baileys)
│   │   ├── telegram/            # Telegram Bot
│   │   ├── discord/             # Discord Bot
│   │   ├── teams/               # Microsoft Teams
│   │   ├── signal/              # Signal Protocol
│   │   ├── imessage/            # iMessage (BlueBubbles)
│   │   ├── lark/                # Lark
│   │   ├── feishu/              # Feishu
│   │   └── shared/              # Ortak kanal altyapısı
│   └── web/                     # Admin paneli (Next.js 16)
├── charts/                      # Helm chart (Kubernetes)
├── configs/                     # Docker Compose dosyaları
│   ├── docker-compose.yml       # Geliştirme ortamı
│   ├── docker-compose.prod.yml  # Production
│   ├── .env.example             # Örnek ortam değişkenleri
│   └── onprem/                  # Air-gapped kurulum
├── docs/                        # Ek dokümantasyon
├── reports/                     # Otomatik rapor çıktıları
├── scripts/                     # Yardımcı scriptler
├── turbo.json                   # Turborepo yapılandırması
├── tsconfig.base.json           # Ortak TypeScript ayarları
└── package.json                 # Workspace root
```

---

## 💻 Geliştirme

### Tüm servisleri başlat

```bash
pnpm dev                         # Gateway + Web Panel + tüm izleyiciler
```

### Tek bir paket ile çalış

```bash
pnpm --filter @clawos/gateway dev    # Sadece gateway
pnpm --filter @clawos/web dev        # Sadece web panel
pnpm --filter @clawos/memory dev     # Sadece memory paketi
```

### Kod biçimlendirme

```bash
pnpm format                      # Prettier ile biçimlendir
pnpm format:check                # Biçimlendirme kontrolü (CI)
```

### Sürüm yönetimi

```bash
pnpm changeset                   # Değişiklik seti oluştur
pnpm version-packages            # Sürüm numaralarını güncelle
pnpm release                     # npm'e yayınla
```

---

## 🧪 Test & Kalite

### Tüm testleri çalıştır

```bash
pnpm test                         # 33 turbo task (unit + integration + e2e + security)
pnpm build                        # 23 turbo task (TypeScript derleme)
pnpm lint                         # ESLint
pnpm typecheck                    # TypeScript tip kontrolü
```

### Kategorik test hedefleri

```bash
pnpm test:unit                    # Birim testleri
pnpm test:integration             # Entegrasyon testleri (SQLite/PG)
pnpm test:e2e                     # Uçtan uca testler
pnpm test:security                # Güvenlik testleri
```

### Gateway Playwright E2E

Playwright testleri ayrı çalışır (kendi `webServer` sürecini başlatır):

```bash
pnpm --filter @clawos/gateway test:e2e:playwright
```

### Doğrulama raporları

```bash
pnpm acceptance:mvp               # MVP kabul kontrolleri
pnpm security:audit                # npm güvenlik denetimi
pnpm security:pentest              # Penetrasyon test senaryoları
pnpm load:k6                      # Yük testi (k6 veya fallback)
pnpm helm:validate                 # Helm chart yapısal kontrol
```

Rapor çıktıları `reports/` dizinine JSON formatında yazılır.

---

## ⚙ Yapılandırma (Environment)

Tüm yapılandırma ortam değişkenleriyle yapılır. Varsayılan değerler geliştirme ortamına uygundur; production'da **`JWT_SECRET`**, **`CSRF_SECRET`** ve **`VAULT_MASTER_KEY`** zorunludur.

Örnek `.env` dosyası: [`configs/.env.example`](configs/.env.example)

### Temel Ayarlar

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PORT` | `18789` | Gateway portu |
| `LOG_LEVEL` | `info` | Log seviyesi (`silent`, `error`, `warn`, `info`, `debug`) |
| `NODE_ENV` | `development` | Ortam (`development`, `production`, `test`) |
| `PUBLIC_URL` | `http://localhost:18789` | Gateway public URL |

### Güvenlik

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `JWT_SECRET` | ✅ prod | JWT imzalama anahtarı |
| `CSRF_SECRET` | ✅ prod | CSRF token anahtarı |
| `VAULT_MASTER_KEY` | ✅ prod | Vault şifreleme anahtarı |
| `ENFORCE_NON_ROOT` | `true` (prod) | Root user engeli |
| `RATE_LIMIT_PER_MINUTE` | `60` | Dakika başına istek limiti |
| `WS_ALLOWED_ORIGINS` | `*` | WebSocket izin verilen origin'ler |

### Prompt Guard

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PROMPT_GUARD_DENY_THRESHOLD` | `0.85` | Reddetme eşiği |
| `PROMPT_GUARD_APPROVAL_THRESHOLD` | `0.6` | Onay gerektirme eşiği |
| `PROMPT_GUARD_HYBRID_ENABLED` | `true` | Hibrit analiz (pattern + lexical + structural) |

### Sandbox

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `SANDBOX_ISOLATION_MODE` | `process` | İzolasyon modu (`process`, `container`, `wasm`) |
| `SANDBOX_CONTAINER_RUNTIME` | `runc` | Container runtime (`runc`, `runsc`) |
| `SANDBOX_CONTAINER_IMAGE` | `node:22-slim` | Container imajı |
| `SANDBOX_WASM_FALLBACK_TO_PROCESS` | `true` | WASM başarısızlığında process fallback |

### Vault

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `VAULT_STORE_MODE` | `file` | Depolama modu (`file`, `keychain`, `dpapi`, `hashicorp`) |
| `VAULT_DATA_FILE` | `./data/vault.enc.json` | Dosya tabanlı vault yolu |
| `VAULT_HASHICORP_ADDR` | — | HashiCorp Vault adresi |
| `VAULT_HASHICORP_TOKEN` | — | HashiCorp erişim tokeni |

### LLM Sağlayıcılar

| Değişken | Açıklama |
|---|---|
| `OPENAI_API_KEY` | OpenAI API anahtarı |
| `OPENAI_BASE_URL` | OpenAI base URL (varsayılan: `https://api.openai.com`) |
| `ANTHROPIC_API_KEY` | Anthropic API anahtarı |
| `ANTHROPIC_BASE_URL` | Anthropic base URL |
| `OLLAMA_BASE_URL` | Yerel Ollama URL (varsayılan: `http://127.0.0.1:11434`) |

### Bellek

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `MEMORY_DATA_DIR` | `./data/memory` | Dosya tabanlı bellek dizini |
| `MEMORY_MAX_ENTRIES` | `40` | Oturum başına maksimum giriş |
| `MEMORY_MAX_CHARS` | `8000` | Oturum başına karakter limiti |
| `MEMORY_MAX_SUMMARY_CHARS` | `2000` | Özet karakter limiti |

### Worker Pool

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `WORKER_POOL_INITIAL_WORKERS` | `2` | Başlangıç worker sayısı |
| `WORKER_POOL_MIN_WORKERS` | `1` | Minimum worker |
| `WORKER_POOL_MAX_WORKERS` | `8` | Maksimum worker |
| `WORKER_POOL_AUTOSCALING_ENABLED` | `true` | Otomatik ölçeklendirme |

### Veritabanı

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `DB_DIALECT` | `sqlite` | Veritabanı motoru (`sqlite`, `postgresql`) |
| `SQLITE_FILE` | `./data/clawos.db` | SQLite dosya yolu |
| `DATABASE_URL` | — | PostgreSQL bağlantı URL'si |

---

## 📡 API Referansı

### Sağlık Kontrolü

```http
GET /api/v1/health
```

### Mesaj Gönderme

```http
POST /api/v1/messages
Authorization: Bearer <jwt>
X-CSRF-Token: <csrf-secret>
Content-Type: application/json

{
  "channel": "webchat",
  "content": "Organize invoices"
}
```

**Yanıt** (`202 Accepted`):

```json
{
  "traceId": "abc-123",
  "sessionId": "sess-456",
  "status": "processing"
}
```

Kritik eylemler için `status: "pending_approval"` ve `approvalId` döner.

### Gerçek Zamanlı Akış (WebSocket)

```
ws://localhost:18789/api/v1/messages/stream?traceId=<traceId>
```

### Bellek Yönetimi

```http
GET  /api/v1/memory?channel=webchat                          # Bellek listesi
DELETE /api/v1/memory?channel=webchat&sessionId=<sessionId>   # Bellek silme
```

### Onay Yönetimi

```http
GET  /api/v1/approvals?status=pending&limit=100              # Onay listesi
POST /api/v1/approvals/:id                                    # Onay kararı
```

```json
{ "decision": "approved" }    // veya "rejected"
```

### Vault (Sır Yönetimi)

```http
POST   /api/v1/vault/secrets        # Sır ekle
GET    /api/v1/vault/secrets        # Sır listesi (referans)
DELETE /api/v1/vault/secrets        # Sır sil
```

> ⚠️ Vault, sırları asla düz metin olarak döndürmez. Ajanlar yalnızca referanslarla çalışır.

### Audit Log

```http
GET /api/v1/audit?traceId=<traceId>&limit=20                 # Trace bazlı log
```

### Webhook'lar

```http
POST /hooks/bluebubbles              # X-BlueBubbles-Secret
POST /hooks/whatsapp                 # X-WhatsApp-Secret
POST /hooks/slack                    # X-Slack-Secret
POST /hooks/telegram                 # X-Telegram-Secret
POST /hooks/agent                    # X-Agent-Webhook-Secret (+ X-Webhook-Id idempotency)
```

### Marketplace

```http
GET /api/v1/marketplace/skills?status=published&trustScoreMin=3
```

### Metrikler (Internal)

```http
GET /api/v1/metrics                  # X-Internal-Token header gerekli
```

---

## 🗄 Veritabanı

### SQLite (Varsayılan — Personal Tier)

```bash
# Migrasyon dosyaları oluştur
pnpm --filter @clawos/gateway db:generate

# Migrasyonları uygula
pnpm --filter @clawos/gateway db:migrate
```

Veritabanı dosyası varsayılan olarak `./data/clawos.db` konumundadır.

> 💡 `better-sqlite3` native binding sorunlarında: `pnpm approve-builds`

### PostgreSQL (Team/Enterprise Tier)

```bash
# .env dosyasında ayarla:
DB_DIALECT=postgresql
DATABASE_URL=postgres://clawos:password@localhost:5432/clawos

# Entegrasyon testleri:
TEST_DATABASE_URL=postgres://clawos:clawos@localhost:5432/clawos \
  pnpm --filter @clawos/gateway test:integration
```

---

## 🐳 Docker ile Çalıştırma

### Geliştirme Ortamı

```bash
docker compose -f configs/docker-compose.yml up -d
```

### PostgreSQL Profili

```bash
docker compose -f configs/docker-compose.yml --profile postgres up -d
```

### Production

```bash
cp configs/.env.example .env
# .env dosyasında JWT_SECRET, CSRF_SECRET, VAULT_MASTER_KEY ayarla

docker compose --env-file .env \
  -f configs/docker-compose.prod.yml up -d --build
```

### Air-gapped (On-prem) Kurulum

```bash
pnpm onprem:bundle

docker compose \
  --env-file configs/onprem/.env.airgap.example \
  -f configs/onprem/docker-compose.airgap.yml up -d
```

---

## ☸ Kubernetes (Helm)

### Chart Kurulumu

```bash
helm upgrade --install clawos ./charts/clawos \
  --namespace clawos \
  --create-namespace \
  --set config.jwtSecret=<secret> \
  --set config.csrfSecret=<secret> \
  --set config.vaultMasterKey=<secret>
```

### Chart Doğrulama

```bash
helm template clawos ./charts/clawos     # Şablon render
helm lint ./charts/clawos                 # Linting
pnpm helm:validate                        # Yapısal kontrol (12 check)
```

---

## 🔒 Güvenlik

ClawOS, güvenliği birinci sınıf bir endişe olarak ele alır. Aşağıdaki katmanlar her isteği korur:

### Güvenlik Katmanları

```
İstek → Rate Limiter → JWT Auth → CSRF Check → Prompt Guard → Policy Engine
                                                    │
                                              ┌─────┼─────┐
                                              │     │     │
                                          Pattern Lexical Structural
                                          Match  Analysis Analysis
                                              │     │     │
                                              └──┬──┘     │
                                                 │  Canary │
                                                 │  Token  │
                                                 └────┬────┘
                                                      │
                                               Blended Score
                                                      │
                                           ┌──────────┼──────────┐
                                           │          │          │
                                        ALLOW    APPROVAL     DENY
                                                  Queue
```

### 5 Katmanlı Prompt Guard

| # | Katman | Açıklama |
|---|---|---|
| 1 | **Pattern Match** | Bilinen injection kalıplarını regex ile tarar |
| 2 | **Lexical Analysis** | Tehlikeli anahtar kelimeleri (`ignore`, `reveal`, `override`) algılar |
| 3 | **Structural Analysis** | Kod blokları, zincirleme direktifler, unicode manipülasyonunu tespit eder |
| 4 | **Canary Token** | Gizli token'ların sızıp sızmadığını kontrol eder |
| 5 | **Output Firewall** | Ajan çıktısında hassas veri sızıntısını engeller |

### Ek Güvenlik Özellikleri

- **Sandbox İzolasyonu**: Her araç çağrısı izole ortamda çalışır (process → container → WASM fallback)
- **Agent-blind Vault**: Ajanlar sırlara asla doğrudan erişemez, yalnızca referanslarla çalışır
- **RBAC**: `owner` → `admin` → `operator` → `viewer` rol hiyerarşisi
- **SAML SSO / SCIM / LDAP / MFA**: Kurumsal kimlik entegrasyonu
- **DLP Rules**: Veri sızıntı önleme kuralları
- **SSRF Koruması**: Loopback IP filtreleme
- **WebSocket Origin Validation**: İzin verilen origin kontrolü
- **Production enforcements**: Root user engeli, güçlü secret zorunluluğu

### Güvenlik Denetimi

```bash
pnpm security:audit         # npm dependency denetimi
pnpm security:pentest       # Otomatik pentest senaryoları
pnpm test:security          # Güvenlik birim testleri
```

Güvenlik açığı raporlama prosedürü için: [`SECURITY.md`](SECURITY.md)

---

## 📡 Kanal Adaptörleri

ClawOS, ajanları birden fazla mesajlaşma platformunda aynı anda çalıştırabilir.

| Kanal | Paket | Durum | Webhook |
|---|---|---|---|
| 💬 WebChat | `@clawos/channel-webchat` | ✅ Aktif | Yerleşik |
| 📱 WhatsApp | `@clawos/channel-whatsapp` | ✅ Aktif | `/hooks/whatsapp` |
| 💬 Slack | `@clawos/channel-slack` | ✅ Aktif | `/hooks/slack` |
| ✈️ Telegram | `@clawos/channel-telegram` | ✅ Aktif | `/hooks/telegram` |
| 🎮 Discord | `@clawos/channel-discord` | ✅ Aktif | — |
| 👥 Teams | `@clawos/channel-teams` | ✅ Aktif | — |
| 🔒 Signal | `@clawos/channel-signal` | ✅ Aktif | — |
| 🍎 iMessage | `@clawos/channel-imessage` | ✅ Aktif | `/hooks/bluebubbles` |
| 🐦 Lark | `@clawos/channel-lark` | 🔧 Stub | — |
| 🐦 Feishu | `@clawos/channel-feishu` | 🔧 Stub | — |

Her kanal adaptörü ortak `@clawos/channel-shared` altyapısını kullanır.

---

## 🏪 Marketplace & Ecosystem

ClawOS, güvenli bir skill marketplace'i sunar:

- **Publisher KYC**: Yayıncılar kimlik doğrulamasından geçer
- **Trust Score**: Her skill 1-5 arası güven puanı alır
- **Manifest Spec**: Araçlar standartlaştırılmış manifest ile yayınlanır
- **Güvenlik Taraması**: Yayınlanan skill'ler otomatik güvenlik kontrolünden geçer

Detaylar:
- [`docs/publisher-program.md`](docs/publisher-program.md)
- [`docs/skill-manifest-spec.md`](docs/skill-manifest-spec.md)
- [`docs/marketplace-security.md`](docs/marketplace-security.md)

---

## 🤝 Katkıda Bulunma

### Hızlı Başlangıç

```bash
# 1. Fork & clone
git clone https://github.com/your-fork/clawos.git
cd clawos

# 2. Bağımlılıkları kur
pnpm install --frozen-lockfile

# 3. Geliştirme modunda başlat
pnpm dev
```

### PR Öncesi Kontroller

```bash
pnpm lint              # ESLint kontrolü
pnpm typecheck         # TypeScript tip kontrolü
pnpm test              # Tüm test suite (33 task)
pnpm test:security     # Güvenlik testleri
```

### Kurallar

- Commit'leri odaklı ve küçük tutun
- Davranış değişikliklerinde test ekleyin/güncelleyin
- API/operasyonel değişikliklerde dokümanları güncelleyin
- Güvenlik etkisini değerlendirin

Detaylı katkıda bulunma kılavuzu: [`CONTRIBUTING.md`](CONTRIBUTING.md)

---

## 📚 Dokümantasyon

| Dosya | Açıklama |
|---|---|
| [`idea.md`](idea.md) | Ürün fikri ve vizyon dokümanı (v2.0) |
| [`prd.md`](prd.md) | Ürün Gereksinimleri Dokümanı (24 bölüm) |
| [`implementation-plan.md`](implementation-plan.md) | Detaylı uygulama yol haritası |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Katkıda bulunma kılavuzu |
| [`SECURITY.md`](SECURITY.md) | Güvenlik politikası ve açık raporlama |
| [`docs/publisher-program.md`](docs/publisher-program.md) | Marketplace yayıncı programı |
| [`docs/skill-manifest-spec.md`](docs/skill-manifest-spec.md) | Skill manifest spesifikasyonu |
| [`docs/marketplace-security.md`](docs/marketplace-security.md) | Marketplace güvenlik dokümanı |
| [`docs/imessage-bluebubbles-ops.md`](docs/imessage-bluebubbles-ops.md) | iMessage operasyon kılavuzu |

---

## 📄 Lisans

Bu proje özel lisanslıdır. Kullanım koşulları için proje yöneticisiyle iletişime geçin.

---

<p align="center">
  <sub>ClawOS ile yapıldı — 🦞 AI ajanlarınız güvende.</sub>
</p>
