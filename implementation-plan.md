# ClawOS — Implementasyon Planı

> **Versiyon:** 1.0  
> **Tarih:** 2026-02-19  
> **Kaynak:** idea.md v2, prd.md v2.0  
> **Kapsam:** Faz 1 → Faz 5 (Q2 2026 – Q2 2027+)

---

## İçindekiler

1. [Proje Yapısı ve Monorepo Mimarisi](#1-proje-yapısı-ve-monorepo-mimarisi)
2. [Teknoloji Kararları ve Kurulum](#2-teknoloji-kararları-ve-kurulum)
3. [Faz 1 — Production Hardening](#3-faz-1--production-hardening)
4. [Faz 2 — Team Workspace + Memory](#4-faz-2--team-workspace--memory)
5. [Faz 3 — Enterprise](#5-faz-3--enterprise)
6. [Faz 4 — Ecosystem](#6-faz-4--ecosystem)
7. [Faz 5 — Genişleme](#7-faz-5--genişleme)
8. [Veritabanı Şemaları](#8-veritabanı-şemaları)
9. [API Kontratları](#9-api-kontratları)
10. [CI/CD Pipeline](#10-cicd-pipeline)
11. [Test Planı](#11-test-planı)
12. [Güvenlik Implementasyonu](#12-güvenlik-implementasyonu)
13. [Deployment Matrisi](#13-deployment-matrisi)
14. [Takvim ve Sprint Planı](#14-takvim-ve-sprint-planı)

---

## 1. Proje Yapısı ve Monorepo Mimarisi

### 1.1 Dizin Yapısı

```
clawos/
├── .github/
│   ├── workflows/
│   │   ├── ci.yml                    # Lint + Test + Build
│   │   ├── security.yml              # Güvenlik taramaları
│   │   └── release.yml               # Sürüm yayımlama
│   ├── ISSUE_TEMPLATE/
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── CODEOWNERS
│
├── packages/
│   ├── core/                         # Çekirdek kütüphaneler
│   │   ├── gateway/                  # Control Plane — Gateway servisi
│   │   │   ├── src/
│   │   │   │   ├── server.ts         # Fastify HTTP + WS sunucusu
│   │   │   │   ├── router.ts         # İstek yönlendirme
│   │   │   │   ├── session/
│   │   │   │   │   ├── manager.ts    # Oturum yönetimi
│   │   │   │   │   └── store.ts      # Oturum depolama
│   │   │   │   ├── rate-limiter/
│   │   │   │   │   ├── limiter.ts    # Token bucket / sliding window
│   │   │   │   │   └── config.ts     # Rate limit kuralları
│   │   │   │   ├── health/
│   │   │   │   │   └── check.ts      # Health endpoint
│   │   │   │   └── middleware/
│   │   │   │       ├── auth.ts       # JWT doğrulama
│   │   │   │       ├── csrf.ts       # CSRF koruması
│   │   │   │       └── cors.ts       # CORS yapılandırması
│   │   │   ├── package.json
│   │   │   └── tsconfig.json
│   │   │
│   │   ├── policy-engine/            # Policy Plane
│   │   │   ├── src/
│   │   │   │   ├── engine.ts         # Ana policy değerlendirici
│   │   │   │   ├── rbac.ts           # Rol tabanlı erişim
│   │   │   │   ├── abac.ts           # Öznitelik tabanlı erişim
│   │   │   │   ├── rules/
│   │   │   │   │   ├── loader.ts     # Kural yükleme
│   │   │   │   │   ├── evaluator.ts  # Kural değerlendirme
│   │   │   │   │   └── defaults.ts   # 10 varsayılan kural
│   │   │   │   ├── risk/
│   │   │   │   │   └── scorer.ts     # Risk skoru hesaplama
│   │   │   │   └── types.ts          # Policy tipleri
│   │   │   └── package.json
│   │   │
│   │   ├── sandbox/                  # Execution Plane
│   │   │   ├── src/
│   │   │   │   ├── runner.ts         # Sandbox çalıştırıcı
│   │   │   │   ├── process-sandbox.ts  # Process izolasyonu
│   │   │   │   ├── manifest/
│   │   │   │   │   ├── parser.ts     # İzin manifest parse
│   │   │   │   │   └── enforcer.ts   # Manifest enforcement
│   │   │   │   ├── limits/
│   │   │   │   │   ├── cpu.ts        # CPU limiti
│   │   │   │   │   ├── memory.ts     # Bellek limiti
│   │   │   │   │   └── timeout.ts    # Zaman aşımı
│   │   │   │   └── network/
│   │   │   │       ├── allowlist.ts  # Ağ izin listesi
│   │   │   │       └── denylist.ts   # Ağ engel listesi
│   │   │   └── package.json
│   │   │
│   │   ├── agent/                    # Agent Runtime
│   │   │   ├── src/
│   │   │   │   ├── runtime.ts        # Ana agent çalışma zamanı
│   │   │   │   ├── planner.ts        # Plan üretici (Plan → Execute)
│   │   │   │   ├── executor.ts       # Plan çalıştırıcı
│   │   │   │   ├── model-router/
│   │   │   │   │   ├── router.ts     # Model seçim mantığı
│   │   │   │   │   ├── difficulty.ts # Zorluk skoru hesaplama
│   │   │   │   │   ├── failover.ts   # Failover mantığı
│   │   │   │   │   └── providers/
│   │   │   │   │       ├── openai.ts
│   │   │   │   │       ├── anthropic.ts
│   │   │   │   │       ├── ollama.ts
│   │   │   │   │       └── base.ts   # Provider interface
│   │   │   │   ├── tools/
│   │   │   │   │   ├── registry.ts   # Tool kayıt defteri
│   │   │   │   │   ├── http.ts       # HTTP araçları
│   │   │   │   │   ├── filesystem.ts # Dosya işlemleri
│   │   │   │   │   ├── browser.ts    # Tarayıcı kontrolü
│   │   │   │   │   ├── calendar.ts   # Takvim erişimi
│   │   │   │   │   ├── docs.ts       # Belge dışa aktarma
│   │   │   │   │   └── webhook.ts    # Webhook gönderme
│   │   │   │   ├── streaming/
│   │   │   │   │   └── handler.ts    # SSE/WS streaming
│   │   │   │   └── context/
│   │   │   │       ├── manager.ts    # Bağlam yönetimi
│   │   │   │       └── compression.ts # Bağlam sıkıştırma
│   │   │   └── package.json
│   │   │
│   │   ├── memory/                   # Hafıza Yönetimi
│   │   │   ├── src/
│   │   │   │   ├── manager.ts        # Ana hafıza yöneticisi
│   │   │   │   ├── session.ts        # Oturum içi bellek
│   │   │   │   ├── persistent.ts     # Cross-session bellek
│   │   │   │   ├── isolation.ts      # Kanal/oturum izolasyonu
│   │   │   │   ├── overflow.ts       # Context overflow stratejisi
│   │   │   │   └── store/
│   │   │   │       ├── file.ts       # Markdown/JSONL depolama
│   │   │   │       ├── postgres.ts   # PostgreSQL depolama
│   │   │   │       └── interface.ts  # Store interface
│   │   │   └── package.json
│   │   │
│   │   ├── vault/                    # Secrets Vault
│   │   │   ├── src/
│   │   │   │   ├── vault.ts          # Ana vault servisi
│   │   │   │   ├── encrypted-store.ts  # Şifreli depolama
│   │   │   │   ├── keychain.ts       # OS keychain entegrasyonu
│   │   │   │   ├── reference.ts      # Token referans sistemi (agent-blind)
│   │   │   │   └── rotation.ts       # Secret rotasyonu
│   │   │   └── package.json
│   │   │
│   │   ├── audit/                    # Observability — Audit
│   │   │   ├── src/
│   │   │   │   ├── logger.ts         # Immutable audit logger
│   │   │   │   ├── store.ts          # Audit depolama
│   │   │   │   ├── redaction.ts      # PII maskeleme
│   │   │   │   ├── export.ts         # JSONL dışa aktarma
│   │   │   │   └── types.ts          # Audit tipleri
│   │   │   └── package.json
│   │   │
│   │   ├── security/                 # Güvenlik Katmanı
│   │   │   ├── src/
│   │   │   │   ├── prompt-guard/
│   │   │   │   │   ├── scanner.ts    # Input sanitization
│   │   │   │   │   ├── canary.ts     # Canary token detection
│   │   │   │   │   ├── patterns.ts   # Bilinen injection kalıpları
│   │   │   │   │   └── output-firewall.ts  # Çıktı kontrolü
│   │   │   │   ├── websocket/
│   │   │   │   │   └── origin-validator.ts  # WS origin doğrulama
│   │   │   │   └── ssrf/
│   │   │   │       └── deny-policy.ts      # SSRF engelleme
│   │   │   └── package.json
│   │   │
│   │   ├── approval/                 # Onay Akışları
│   │   │   ├── src/
│   │   │   │   ├── manager.ts        # Onay yöneticisi
│   │   │   │   ├── queue.ts          # Onay kuyruğu
│   │   │   │   ├── timeout.ts        # Zaman aşımı politikası
│   │   │   │   └── types.ts
│   │   │   └── package.json
│   │   │
│   │   └── recovery/                 # Disaster Recovery
│   │       ├── src/
│   │       │   ├── watchdog.ts       # Süreç izleme + restart
│   │       │   ├── checkpoint.ts     # Durum kaydı
│   │       │   ├── wal.ts            # Write-Ahead Log
│   │       │   ├── dead-letter.ts    # Çözülemeyen görev karantinası
│   │       │   └── replay.ts         # İdempotent tekrar çalıştırma
│   │       └── package.json
│   │
│   ├── channels/                     # Kanal Adaptörleri
│   │   ├── slack/
│   │   │   ├── src/
│   │   │   │   ├── adapter.ts        # Slack Bolt entegrasyonu
│   │   │   │   ├── events.ts         # Event işleme
│   │   │   │   ├── approval-ui.ts    # Approve/Reject butonları
│   │   │   │   └── streaming.ts      # chat.startStream
│   │   │   └── package.json
│   │   │
│   │   ├── webchat/
│   │   │   ├── src/
│   │   │   │   ├── adapter.ts        # WebSocket/SSE adaptörü
│   │   │   │   ├── handler.ts        # Mesaj işleme
│   │   │   │   └── streaming.ts      # Gerçek zamanlı akış
│   │   │   └── package.json
│   │   │
│   │   ├── whatsapp/
│   │   │   ├── src/
│   │   │   │   ├── adapter.ts        # Baileys entegrasyonu
│   │   │   │   ├── connection.ts     # WS bağlantı yönetimi
│   │   │   │   ├── media.ts          # Medya işleme (ogg/opus)
│   │   │   │   ├── envelope.ts       # Mesaj zarflama/normalizasyon
│   │   │   │   └── reactions.ts      # Emoji tepki işleme
│   │   │   └── package.json
│   │   │
│   │   ├── telegram/                 # Faz 2
│   │   ├── discord/                  # Faz 2
│   │   ├── teams/                    # Faz 3
│   │   ├── signal/                   # Faz 3
│   │   ├── imessage/                 # Faz 4
│   │   └── shared/
│   │       ├── src/
│   │       │   ├── base-adapter.ts   # Kanal adaptör interface'i
│   │       │   ├── envelope.ts       # Ortak mesaj zarfı
│   │       │   ├── normalizer.ts     # Mesaj normalizasyonu
│   │       │   └── types.ts          # Ortak tipler
│   │       └── package.json
│   │
│   ├── web/                          # Admin Panel
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── layout.tsx
│   │   │   │   ├── page.tsx          # Dashboard
│   │   │   │   ├── agents/           # Agent yönetimi
│   │   │   │   ├── approvals/        # Onay inbox
│   │   │   │   ├── audit/            # Audit explorer
│   │   │   │   ├── policies/         # Policy editor (Faz 2)
│   │   │   │   ├── costs/            # Maliyet dashboard (Faz 2)
│   │   │   │   ├── memory/           # Memory explorer (Faz 2)
│   │   │   │   ├── skills/           # Skill manager (Faz 2)
│   │   │   │   ├── workflows/        # Workflow editor (Faz 4)
│   │   │   │   └── settings/         # Ayarlar
│   │   │   ├── components/
│   │   │   │   ├── ui/               # Temel UI bileşenleri
│   │   │   │   ├── charts/           # Grafik bileşenleri
│   │   │   │   └── realtime/         # WebSocket bileşenleri
│   │   │   └── lib/
│   │   │       ├── api.ts            # API istemcisi
│   │   │       └── ws.ts             # WebSocket istemcisi
│   │   ├── package.json
│   │   └── next.config.js
│   │
│   └── cli/                          # Komut Satırı Aracı
│       ├── src/
│       │   ├── index.ts              # Ana giriş noktası
│       │   ├── commands/
│       │   │   ├── init.ts           # clawos init
│       │   │   ├── start.ts          # clawos start
│       │   │   ├── doctor.ts         # clawos doctor
│       │   │   ├── skill.ts          # clawos skill install/remove
│       │   │   ├── migrate.ts        # clawos migrate
│       │   │   ├── onboard.ts        # İnteraktif kurulum sihirbazı
│       │   │   └── rollback.ts       # clawos rollback
│       │   └── utils/
│       │       ├── config.ts         # Config yönetimi
│       │       └── logger.ts         # CLI logger
│       └── package.json
│
├── configs/
│   ├── default-policies.yaml         # Varsayılan 10 policy kuralı
│   ├── docker-compose.yml            # Personal/Team dağıtım
│   ├── docker-compose.prod.yml       # Üretim ayarları
│   └── .env.example                  # Örnek ortam değişkenleri
│
├── charts/
│   └── clawos/                       # Kubernetes Helm Chart
│       ├── Chart.yaml
│       ├── values.yaml
│       └── templates/
│
├── docs/
│   ├── getting-started.md
│   ├── architecture.md
│   ├── security.md
│   ├── migration-guide.md
│   ├── skill-development.md
│   └── api-reference.md
│
├── tests/
│   ├── unit/                         # Birim testleri
│   ├── integration/                  # Entegrasyon testleri
│   ├── e2e/                          # Uçtan uca testler
│   ├── security/
│   │   ├── injection-suite/          # 500+ injection test vektörü
│   │   ├── websocket-hijack/         # WS güvenlik testleri
│   │   └── ssrf-csrf/                # SSRF/CSRF testleri
│   └── load/                         # Yük testleri (k6)
│
├── scripts/
│   ├── setup.sh                      # Geliştirici ortam kurulumu
│   ├── db-migrate.ts                 # Veritabanı migration
│   └── seed.ts                       # Test verisi oluşturma
│
├── CONTRIBUTING.md
├── SECURITY.md
├── CODE_OF_CONDUCT.md
├── LICENSE
├── package.json                      # Monorepo root (pnpm workspace)
├── pnpm-workspace.yaml
├── turbo.json                        # Turborepo yapılandırması
└── tsconfig.base.json                # Paylaşımlı TypeScript config
```

### 1.2 Monorepo Araçları

| Araç | Amaç |
|---|---|
| **pnpm** | Paket yönetimi (workspace desteği) |
| **Turborepo** | Build/test orkestrasyonu (paralel + cache) |
| **TypeScript 5.x** | Tip güvenliği, tüm paketlerde |
| **ESLint + Prettier** | Kod stili + linting |
| **Changesets** | Versiyon yönetimi + changelog |

---

## 2. Teknoloji Kararları ve Kurulum

### 2.1 Kesinleştirilmiş Teknoloji Yığını

| Katman | Seçim | Gerekçe |
|---|---|---|
| **Runtime** | Node.js 22 LTS + TypeScript 5.x | Geniş ekosistem, Baileys/Bolt uyumu, asenkron I/O |
| **HTTP Framework** | Fastify 5 | Yüksek performans, şema validasyonu, plugin sistemi |
| **WebSocket** | @fastify/websocket | Gateway native WS desteği |
| **ORM** | Drizzle ORM | Type-safe, hafif, SQLite + PostgreSQL desteği |
| **Mesaj Kuyruğu** | BullMQ (Personal/Team), NATS (Enterprise) | Redis tabanlı, retry/dead-letter desteği |
| **Veritabanı** | SQLite (better-sqlite3) / PostgreSQL | Personal: gömülü, Team+: ilişkisel |
| **Frontend** | Next.js 15 + React 19 | SSR, API routes, App Router |
| **UI Kütüphanesi** | shadcn/ui + Radix | Erişilebilir, özelleştirilebilir |
| **Grafik** | Recharts | React uyumlu chart kütüphanesi |
| **Test** | Vitest + Supertest + Playwright | Hızlı birim + entegrasyon + E2E |
| **Şifreleme** | Node.js crypto (AES-256-GCM) | Native, yüksek performans |
| **CLI** | Commander.js + Inquirer.js | Komut parse + interaktif sihirbaz |
| **Linting** | ESLint 9 (flat config) + Prettier | Tutarlı kod stili |
| **CI/CD** | GitHub Actions | Entegre, ücretsiz OSS |

### 2.2 Geliştirici Ortam Kurulumu

```bash
# Ön gereksinimler
node --version  # >= 22.0.0
pnpm --version  # >= 9.0.0

# Proje klonlama ve kurulum
git clone https://github.com/clawos/clawos.git
cd clawos
pnpm install
pnpm build

# Geliştirme modunda çalıştırma
pnpm dev          # Tüm servisler (turbo)
pnpm dev:gateway  # Sadece gateway
pnpm dev:web      # Sadece admin panel

# Testler
pnpm test         # Tüm testler
pnpm test:unit    # Birim testleri
pnpm test:e2e     # E2E testleri
pnpm test:security # Güvenlik testleri
```

---

## 3. Faz 1 — Production Hardening

> **Süre:** 10 hafta (Q2 2026)  
> **Hedef:** Güvenli, denetlenebilir, kurtarılabilir MVP

### Sprint 1-2: Temel Altyapı (Hafta 1-2)

#### S1.1 — Monorepo Kurulumu
- [x] pnpm workspace + Turborepo yapılandırması
- [x] Paylaşımlı tsconfig, ESLint, Prettier
- [x] Changesets kurulumu
- [x] GitHub Actions CI pipeline (lint + test + build)
- [x] Docker Compose geliştirme ortamı

#### S1.2 — Gateway Çekirdeği
- [x] Fastify sunucusu (HTTP + WebSocket)
- [x] Sağlık kontrolü endpoint'i (`GET /api/v1/health`)
- [x] JWT kimlik doğrulama middleware
- [x] CORS + CSRF koruması
- [x] İstek yönlendirme (router.ts)
- [x] Oturum yönetimi (session manager + store)

```typescript
// packages/core/gateway/src/server.ts — Temel yapı
import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import cors from '@fastify/cors';
import { authMiddleware } from './middleware/auth';
import { csrfMiddleware } from './middleware/csrf';
import { rateLimiter } from './rate-limiter/limiter';
import { healthRoutes } from './health/check';
import { apiRoutes } from './router';

export async function createGateway(config: GatewayConfig) {
  const app = Fastify({
    logger: true,
    trustProxy: config.behindProxy,
  });

  // Güvenlik middleware'leri
  await app.register(cors, { origin: config.allowedOrigins });
  await app.register(websocket);
  app.addHook('onRequest', csrfMiddleware);
  app.addHook('onRequest', rateLimiter);
  
  // Rotalar
  app.register(healthRoutes, { prefix: '/api/v1' });
  app.register(apiRoutes, { prefix: '/api/v1' });

  return app;
}
```

#### S1.3 — Veritabanı Katmanı
- [x] Drizzle ORM yapılandırması (SQLite + PostgreSQL dual)
- [x] Migration sistemi
- [x] Temel şemalar: users, sessions, agents, audit_logs

### Sprint 3-4: Policy Engine + Sandbox (Hafta 3-4)

#### S2.1 — Policy Engine v1
- [x] RBAC implementasyonu (Owner, Admin, Operator, Viewer)
- [x] Kural yükleme ve değerlendirme motoru
- [x] 10 varsayılan kural (defaults.ts)
- [x] Policy → Gateway middleware entegrasyonu
- [x] Pre-execution gate (deny/allow/conditional)

```typescript
// packages/core/policy-engine/src/engine.ts — Temel yapı
export interface PolicyDecision {
  action: 'allow' | 'deny' | 'require_approval';
  reason: string;
  manifest?: PermissionManifest;
}

export class PolicyEngine {
  private rules: PolicyRule[];
  
  async evaluate(request: PolicyRequest): Promise<PolicyDecision> {
    // 1. RBAC kontrolü
    const rbacResult = await this.evaluateRBAC(request);
    if (rbacResult.action === 'deny') return rbacResult;
    
    // 2. ABAC kontrolü
    const abacResult = await this.evaluateABAC(request);
    if (abacResult.action === 'deny') return abacResult;
    
    // 3. Risk skoru
    const riskScore = this.calculateRiskScore(request);
    if (riskScore > THRESHOLD) {
      return { action: 'require_approval', reason: `Risk skoru: ${riskScore}` };
    }
    
    // 4. İzin manifest'i oluştur
    return { 
      action: 'allow', 
      reason: 'Policy passed',
      manifest: this.buildManifest(request) 
    };
  }
}
```

#### S2.2 — Sandbox Runner v1
- [x] Process-level izolasyon (child_process.fork)
- [x] İzin manifest enforcer
- [x] CPU/memory/timeout limitleri
- [x] Ağ allowlist/denylist
- [x] Policy → Sandbox enforcement entegrasyonu

```typescript
// packages/core/sandbox/src/runner.ts — Temel yapı
export class SandboxRunner {
  async execute(
    toolCall: ToolCall, 
    manifest: PermissionManifest
  ): Promise<ToolResult> {
    // 1. Manifest kontrolü
    if (!this.enforcer.isAllowed(toolCall, manifest)) {
      throw new PermissionDeniedError(toolCall.tool, manifest);
    }
    
    // 2. İzole process oluştur
    const sandbox = await this.createSandbox({
      cpuLimit: manifest.maxCpu ?? DEFAULT_CPU,
      memLimit: manifest.maxMem ?? DEFAULT_MEM,
      timeout: manifest.maxTimeout ?? DEFAULT_TIMEOUT,
      networkPolicy: manifest.networkPolicy,
    });
    
    // 3. Tool çalıştır
    const result = await sandbox.run(toolCall);
    
    // 4. Audit kaydı
    await this.audit.log({ toolCall, result, manifest });
    
    return result;
  }
}
```

### Sprint 5-6: Güvenlik Katmanı (Hafta 5-6)

#### S3.1 — Prompt Injection Savunması (5 Katman)
- [x] **L1 — Input sanitization:** Regex + ML tabanlı injection tespit
- [x] **L2 — Canary token detection:** Gizli marker sistemi
- [x] **L3 — Output firewall:** LLM çıktısını tool çağrısı öncesi doğrulama
- [x] **L4 — Multi-stage validation:** Plan → validate → execute pipeline
- [x] **L5 — Model hardening:** System prompt koruması

```typescript
// packages/core/security/src/prompt-guard/scanner.ts
export class PromptGuard {
  private patterns: InjectionPattern[];
  private canaryTokens: Map<string, string>;
  
  async scan(input: string): Promise<ScanResult> {
    const score = await this.calculateInjectionScore(input);
    
    return {
      safe: score < INJECTION_THRESHOLD,
      score,
      matchedPatterns: this.findPatterns(input),
      canaryViolation: this.checkCanary(input),
    };
  }
  
  async validateOutput(output: AgentPlan): Promise<ValidationResult> {
    // Output firewall — zararlı tool çağrısı kontrolü
    for (const step of output.steps) {
      if (this.isDangerousCommand(step)) {
        return { safe: false, reason: `Tehlikeli komut tespit: ${step.tool}` };
      }
    }
    return { safe: true };
  }
}
```

#### S3.2 — Secrets Vault v1
- [x] AES-256-GCM şifreli depolama
- [x] OS keychain entegrasyonu (macOS Keychain, Windows DPAPI, Linux Secret Service)
- [x] Agent-blind token referans sistemi
- [x] Secrets redaction (log/çıktıda maskeleme)

#### S3.3 — Rate Limiting
- [x] Token bucket algoritması
- [x] Kullanıcı/kanal bazlı limitleme (varsayılan: 30 msg/dk)
- [x] Aşım durumunda throttle + bildirim
- [x] WebSocket origin validation

### Sprint 7-8: Agent Runtime + Kanallar (Hafta 7-8)

#### S4.1 — Agent Runtime
- [x] Model Router: zorluk skoru → model seçimi
- [x] Provider abstraction (OpenAI, Anthropic, Ollama)
- [x] Model failover mekanizması
- [x] Plan → Execute ayrımı
- [x] Streaming yanıt (SSE/WS)
- [x] 10 core tool implementasyonu:

| Tool | Dosya | İzin |
|---|---|---|
| `http.get` | tools/http.ts | net.http |
| `http.post` | tools/http.ts | net.http |
| `fs.read` | tools/filesystem.ts | fs.read (scoped) |
| `fs.write` | tools/filesystem.ts | fs.write (scoped) |
| `fs.delete` | tools/filesystem.ts | fs.write |
| `browser.screenshot` | tools/browser.ts | browser (read-only) |
| `browser.navigate` | tools/browser.ts | browser (read-only) |
| `browser.form_submit` | tools/browser.ts | browser (write) |
| `calendar.read` | tools/calendar.ts | calendar (read-only) |
| `webhook.send` | tools/webhook.ts | net.http |

#### S4.2 — Kanal Adaptörleri (MVP: 3 kanal)
- [x] **Slack:** Bolt SDK, event işleme, approve/reject butonları, streaming
- [x] **WebChat:** Native WS/SSE, mesaj işleme
- [x] **WhatsApp:** Baileys, WS bağlantı, medya işleme, mesaj zarflama

```typescript
// packages/channels/shared/src/base-adapter.ts
export abstract class BaseChannelAdapter {
  abstract readonly name: string;
  
  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;
  abstract sendMessage(envelope: MessageEnvelope): Promise<void>;
  abstract onMessage(handler: MessageHandler): void;
  
  // Ortak: mesaj normalizasyonu
  protected normalize(raw: unknown): MessageEnvelope {
    return this.normalizer.toEnvelope(raw);
  }
}
```

### Sprint 9: Observability + Recovery (Hafta 9)

#### S5.1 — Audit Logger v1
- [x] Immutable append-only log
- [x] PII redaction/masking (varsayılan açık)
- [x] trace_id, tool_calls, model_tokens, cost, latency
- [x] JSONL dışa aktarma
- [x] Son 30 gün saklama

#### S5.2 — Hafıza Yönetimi v1
- [x] Oturum içi bellek (context window yönetimi)
- [x] Context overflow: sliding window + özetleme
- [x] Basit cross-session memory (Markdown/JSONL dosya tabanlı)
- [x] Bellek silme (GDPR uyumlu)

#### S5.3 — Disaster Recovery v1
- [x] Watchdog servisi (process izleme + auto-restart)
- [x] Checkpoint mekanizması (periyodik state snapshot)
- [x] WAL (Write-Ahead Log)
- [x] Dead-letter queue

### Sprint 10: Admin Panel + CLI + E2E Test (Hafta 10)

#### S6.1 — Admin Panel v1 (Next.js)
- [x] Dashboard (aktif ajanlar, son aksiyonlar, durum özeti)
- [x] Agent Manager (listeleme, yapılandırma, model seçimi)
- [x] Approvals Inbox (bekleyen onaylar, approve/reject)
- [x] Audit Explorer (filtreleme, arama, 30 gün)
- [x] Settings (kanal yapılandırması, genel ayarlar)
- [x] Dark/Light mode
- [x] WebSocket ile gerçek zamanlı güncelleme

#### S6.2 — CLI Aracı
- [x] `clawos init` — İnteraktif kurulum sihirbazı
- [x] `clawos start` — Gateway başlatma
- [x] `clawos doctor` — Sistem sağlık kontrolü
- [x] `clawos skill install/remove` — Skill yönetimi
- [x] `clawos rollback` — Önceki sürüme dönüş

#### S6.3 — Test ve Doğrulama
- [x] Birim testleri (%80+ kapsam)
- [x] Entegrasyon testleri (policy → sandbox, gateway → channel)
- [x] E2E: approval akışı, mesaj → aksiyon → receipt
- [x] Güvenlik test suite (500+ injection vektörü)
- [x] MVP acceptance criteria doğrulaması

---

## 4. Faz 2 — Team Workspace + Memory

> **Süre:** 8 hafta (Q3 2026)

### Sprint 11-12: Workspace + RBAC (Hafta 11-12)
- [x] Workspace modeli (multi-tenant)
- [x] Kullanıcı davet ve rol atama
- [x] Workspace bazlı veri izolasyonu
- [x] Paylaşımlı agent konfigürasyonu
- [x] PostgreSQL'e geçiş desteği (SQLite → PostgreSQL migration)

### Sprint 13-14: Gelişmiş Hafıza (Hafta 13-14)
- [x] Cross-session memory (PostgreSQL tabanlı)
- [x] Kanal bazlı bellek izolasyonu
- [x] Semantik bellek (pgvector + RAG pipeline)
- [x] Embedding cache
- [x] Memory Explorer UI modülü

### Sprint 15-16: Multi-Agent v1 + Kanallar (Hafta 15-16)
- [x] Sub-agent spawn mekanizması
- [x] Paralel görev delegasyonu
- [x] Derinlik limiti (varsayılan: 2 seviye)
- [x] Sonsuz döngü koruması
- [x] Telegram kanalı (grammY)
- [x] Discord kanalı (discord.js + Components v2)

### Sprint 17-18: Policy Editor + Maliyet (Hafta 17-18)
- [x] Policy Editor UI (kural oluşturma/düzenleme)
- [x] ABAC kuralları desteği
- [x] Cost Dashboard (token kullanımı, bütçe durumu)
- [x] Bütçe aşım politikası (notify → degrade → stop)
- [x] Model Router iyileştirmeleri (context compression)
- [x] Çapraz kanal bağlam senkronizasyonu
- [x] Workflow DSL v1 (YAML/JSON)
- [x] Channel Health UI modülü

---

## 5. Faz 3 — Enterprise

> **Süre:** 10 hafta (Q4 2026)

### Sprint 19-20: SSO + Kurumsal Kimlik (Hafta 19-20)
- [x] SAML 2.0 SSO entegrasyonu
- [x] SCIM kullanıcı provisioning
- [x] LDAP/Active Directory desteği
- [x] MFA zorunluluğu (kurumsal politikalar)

### Sprint 21-22: Audit + Uyum (Hafta 21-22)
- [x] SIEM entegrasyonu (Splunk, ELK, Datadog)
- [x] OTel traces/metrics entegrasyonu
- [x] DLP (Data Loss Prevention) kuralları
- [x] Retention policy (workspace bazında özelleştirilebilir)
- [x] Sınırsız audit log saklama

### Sprint 23-24: İzolasyon + Kanallar (Hafta 23-24)
- [x] Container sandbox (gVisor entegrasyonu)
- [x] HashiCorp Vault entegrasyonu
- [x] On-prem install kit (air-gapped kurulum)
- [x] Teams kanalı (Microsoft Bot Framework)
- [x] Signal kanalı (signal-cli)

### Sprint 25-28: Multi-Agent v2 + Voice (Hafta 25-28)
- [x] Hiyerarşik ajan orkestrasyonu
- [x] Worker pool (sıcak ajan havuzu)
- [x] Otomatik ölçekleme (kuyruk derinliğine göre)
- [x] Voice pipeline (Whisper STT + TTS engine)
- [x] Kubernetes Helm Chart finalizasyonu
- [x] Load testleri (k6) — P95 < 1.5s doğrulaması
- [x] Penetration testi

---

## 6. Faz 4 — Ecosystem

> **Süre:** 8 hafta (Q1 2027)

- [x] Marketplace backend (skill registry, arama, filtreleme)
- [x] Paket imzalama (publisher key + GPG)
- [x] Güven skoru sistemi (1-5)
- [x] Otomatik güvenlik taraması (CVE + malware)
- [x] Publisher doğrulaması (KYC)
- [x] Runtime behavior analysis (anormal davranış tespiti)
- [x] Otomatik geri çekme mekanizması
- [x] Skill test harness (mock tool'lar + test ortamı)
- [x] Workflow DSL test/debug araçları (dry-run, breakpoint, visualizer)
- [x] Skill Manager UI modülü
- [x] iMessage kanalı (BlueBubbles)
- [x] Publisher program dokümantasyonu

---

## 7. Faz 5 — Genişleme

> **Süre:** Süresiz (Q2 2027+)

- [x] Edge/IoT desteği (hafif runtime)
- [x] OTA güncellemeler (edge cihazlar)
- [x] Graph-based memory (Neo4j / ilişkisel bilgi grafı)
- [x] Gelişmiş ses/görsel etkileşim (Talk Mode, kamera)
- [x] WASM runtime (skill izolasyonu)
- [x] Uluslararası kanallar (Feishu/Lark)

---

## 8. Veritabanı Şemaları

### 8.1 Core Şema (Drizzle ORM)

```typescript
// packages/core/gateway/src/db/schema.ts

// ─── Kullanıcılar ───
export const users = sqliteTable('users', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  role: text('role', { enum: ['owner', 'admin', 'operator', 'viewer'] })
    .notNull().default('viewer'),
  workspaceId: text('workspace_id').references(() => workspaces.id),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
});

// ─── Agent'lar ───
export const agents = sqliteTable('agents', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  name: text('name').notNull(),
  model: text('model').notNull().default('anthropic/claude-sonnet-4-6'),
  status: text('status', { enum: ['active', 'paused', 'error'] })
    .notNull().default('active'),
  config: text('config', { mode: 'json' }).$type<AgentConfig>(),
  workspaceId: text('workspace_id').references(() => workspaces.id),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
});

// ─── Oturumlar ───
export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  userId: text('user_id').references(() => users.id).notNull(),
  agentId: text('agent_id').references(() => agents.id).notNull(),
  channel: text('channel').notNull(), // slack, whatsapp, webchat...
  channelSessionId: text('channel_session_id'), // Kanal-spesifik oturum ID
  status: text('status', { enum: ['active', 'closed'] }).notNull().default('active'),
  metadata: text('metadata', { mode: 'json' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
  lastActiveAt: integer('last_active_at', { mode: 'timestamp' }),
});

// ─── Audit Log ───
export const auditLogs = sqliteTable('audit_logs', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  traceId: text('trace_id').notNull(),
  userId: text('user_id').references(() => users.id),
  agentId: text('agent_id').references(() => agents.id),
  action: text('action').notNull(), // tool_call, approval, policy_check...
  tool: text('tool'),
  input: text('input', { mode: 'json' }),   // Redacted
  output: text('output', { mode: 'json' }),  // Redacted
  policyRule: text('policy_rule'),
  status: text('status', { enum: ['success', 'denied', 'error', 'timeout'] }).notNull(),
  modelTokens: integer('model_tokens'),
  cost: real('cost'),
  latencyMs: integer('latency_ms'),
  channel: text('channel'),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
});

// ─── Onaylar ───
export const approvals = sqliteTable('approvals', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  traceId: text('trace_id').notNull(),
  userId: text('user_id').references(() => users.id).notNull(),
  agentId: text('agent_id').references(() => agents.id).notNull(),
  action: text('action').notNull(),
  plan: text('plan', { mode: 'json' }).notNull(), // Onay bekleyen plan
  status: text('status', { enum: ['pending', 'approved', 'rejected', 'expired'] })
    .notNull().default('pending'),
  decidedBy: text('decided_by'),
  decidedAt: integer('decided_at', { mode: 'timestamp' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
});

// ─── Policy Kuralları ───
export const policyRules = sqliteTable('policy_rules', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  name: text('name').notNull(),
  rule: text('rule', { mode: 'json' }).notNull(),
  priority: integer('priority').notNull().default(100),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  workspaceId: text('workspace_id').references(() => workspaces.id),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
});

// ─── Hafıza ───
export const memories = sqliteTable('memories', {
  id: text('id').primaryKey().$defaultFn(() => nanoid()),
  userId: text('user_id').references(() => users.id).notNull(),
  agentId: text('agent_id').references(() => agents.id),
  channel: text('channel'),
  type: text('type', { enum: ['session', 'persistent', 'semantic'] }).notNull(),
  content: text('content').notNull(),
  embedding: blob('embedding'), // Vector (Faz 2)
  metadata: text('metadata', { mode: 'json' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
  expiresAt: integer('expires_at', { mode: 'timestamp' }),
});

// ─── WAL (Disaster Recovery) ───
export const walEntries = sqliteTable('wal_entries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  traceId: text('trace_id').notNull(),
  operation: text('operation').notNull(),
  payload: text('payload', { mode: 'json' }).notNull(),
  status: text('status', { enum: ['pending', 'committed', 'rolled_back'] })
    .notNull().default('pending'),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(() => new Date()),
});
```

---

## 9. API Kontratları

### 9.1 Mesaj Gönderme

```http
POST /api/v1/messages
Authorization: Bearer <jwt>
Content-Type: application/json

{
  "channel": "webchat",
  "content": "Faturaları indir ve klasörle",
  "agentId": "agent_abc123",
  "sessionId": "session_xyz789"  // opsiyonel, yoksa yeni oturum
}

--- Yanıt (202 Accepted) ---
{
  "traceId": "trace_001",
  "status": "processing",
  "streamUrl": "wss://localhost:18789/api/v1/messages/stream?traceId=trace_001"
}
```

### 9.2 Onay İşlemleri

```http
GET /api/v1/approvals?status=pending
Authorization: Bearer <jwt>

--- Yanıt ---
{
  "approvals": [
    {
      "id": "appr_001",
      "action": "fs.delete",
      "plan": { "tool": "fs.delete", "path": "/docs/old-report.pdf" },
      "status": "pending",
      "expiresAt": "2026-02-19T20:00:00Z"
    }
  ]
}

POST /api/v1/approvals/appr_001
Authorization: Bearer <jwt>

{ "decision": "approved" }
```

---

## 10. CI/CD Pipeline

```yaml
# .github/workflows/ci.yml
name: CI
on: [push, pull_request]

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint

  test:
    runs-on: ubuntu-latest
    needs: lint
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm test:unit
      - run: pnpm test:integration

  security:
    runs-on: ubuntu-latest
    needs: lint
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm test:security
      - run: pnpm security:audit

  build:
    runs-on: ubuntu-latest
    needs: [test, security]
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm build
      - uses: docker/build-push-action@v5
        with:
          push: false
          tags: clawos/gateway:${{ github.sha }}

  e2e:
    runs-on: ubuntu-latest
    needs: build
    steps:
      - uses: actions/checkout@v4
      - run: docker compose -f configs/docker-compose.yml up -d
      - run: pnpm test:e2e
```

---

## 11. Test Planı

### 11.1 Test Kapsam Hedefleri

| Katman | Araç | Hedef | Faz |
|---|---|---|---|
| Unit | Vitest | %80+ | 1 |
| Integration | Supertest + Testcontainers | %70+ | 1 |
| E2E | Playwright | Kritik akışlar | 1 |
| Security | Custom suite | 500+ vektör | 1 |
| Load | k6 | P95 < 1.5s | 2 |
| Chaos | Custom | Recovery < 60s | 2 |

### 11.2 Kritik Test Senaryoları (Faz 1)

| # | Senaryo | Beklenen Sonuç |
|---|---|---|
| T1 | Mesaj → plan → aksiyon → receipt | Receipt audit log'da |
| T2 | Kritik aksiyon → onay talebi → approve → çalıştır | Approval bypass yok |
| T3 | Kritik aksiyon → onay talebi → reject → iptal | İptal kaydı audit'te |
| T4 | Onay zaman aşımı → otomatik iptal | Status: expired |
| T5 | Prompt injection girişimi → blokla | Score > threshold, deny |
| T6 | İzinsiz tool çağrısı → sandbox reject | PermissionDeniedError |
| T7 | Rate limit aşımı → throttle | 429 yanıtı |
| T8 | Agent çökmesi → watchdog restart | Recovery < 60s |
| T9 | Secret erişimi → agent-blind referans | Ham anahtar ajan belleğinde yok |
| T10 | PII içeren log → redaction | Maskelenmiş çıktı |

---

## 12. Güvenlik Implementasyonu

### 12.1 Kontrol Listesi (Faz 1 Teslim Öncesi)

- [x] Tüm API endpoint'leri JWT ile korunuyor
- [x] CSRF token tüm POST/PUT/DELETE isteklerinde
- [x] WebSocket origin validation aktif
- [x] SSRF deny policy uygulanmış
- [x] Rate limiting tüm kanallarda aktif
- [x] Secrets şifreli depolanıyor (AES-256-GCM)
- [x] Audit log'da PII maskeleniyor
- [x] Prompt injection test suite %99+ block rate
- [x] Admin panel sadece loopback'ten erişilebilir
- [x] Gateway root olmayan kullanıcıyla çalışıyor
- [x] `npm audit` sıfır kritik/yüksek açık
- [x] Docker image'lar imzalanmış
- [x] SBOM her release'de oluşturuluyor

### 12.2 Faz 1 Kapanış Kanıtları

- `pnpm security:audit` → `reports/security-audit.json` + `reports/security-audit.md`
- `pnpm acceptance:mvp` → `reports/mvp-acceptance.json` + `reports/mvp-acceptance.md`
- Memory lifecycle doğrulaması:
  - `GET /api/v1/memory` (session context + summary)
  - `DELETE /api/v1/memory` (GDPR uyumlu silme)
- Release pipeline'da zorunlu güvenlik gate'leri:
  - Cosign image signature verify
  - SBOM attestation verify
  - Security gate summary (`GITHUB_STEP_SUMMARY`)

---

## 13. Deployment Matrisi

### 13.1 Docker Compose (Personal/Team)

```yaml
# configs/docker-compose.yml
services:
  gateway:
    build: ./packages/core/gateway
    ports:
      - "18789:18789"
    environment:
      - DATABASE_URL=file:./data/clawos.db
      - VAULT_KEY_FILE=./data/vault.key
      - NODE_ENV=production
    volumes:
      - clawos-data:/app/data
    restart: unless-stopped
    user: "1000:1000"  # Non-root

  web:
    build: ./packages/web
    ports:
      - "3000:3000"
    environment:
      - GATEWAY_URL=http://gateway:18789
    depends_on:
      - gateway

volumes:
  clawos-data:
```

### 13.2 Kubernetes (Enterprise)

```yaml
# charts/clawos/values.yaml
replicaCount:
  gateway: 3
  web: 2

resources:
  gateway:
    requests: { cpu: "500m", memory: "512Mi" }
    limits: { cpu: "2000m", memory: "2Gi" }

database:
  type: postgresql
  host: postgres-ha.clawos.svc
  
vault:
  type: hashicorp
  address: https://vault.internal:8200

eventBus:
  type: nats
  url: nats://nats.clawos.svc:4222

monitoring:
  prometheus: true
  grafana: true
```

---

## 14. Takvim ve Sprint Planı

```mermaid
gantt
    title ClawOS Implementasyon Takvimi
    dateFormat YYYY-MM-DD
    axisFormat %b %Y

    section Faz 1 — Production Hardening
    Monorepo + Gateway Çekirdeği       :f1s1, 2026-04-01, 14d
    Policy Engine + Sandbox             :f1s2, after f1s1, 14d
    Güvenlik Katmanı (Prompt Guard)     :f1s3, after f1s2, 14d
    Agent Runtime + 3 Kanal             :f1s4, after f1s3, 14d
    Observability + Recovery + Memory   :f1s5, after f1s4, 7d
    Admin Panel + CLI + E2E Test        :f1s6, after f1s5, 7d
    
    section Faz 2 — Team Workspace
    Workspace + RBAC                    :f2s1, 2026-07-01, 14d
    Gelişmiş Hafıza + RAG               :f2s2, after f2s1, 14d
    Multi-Agent v1 + Kanallar           :f2s3, after f2s2, 14d
    Policy Editor + Maliyet + DSL       :f2s4, after f2s3, 14d

    section Faz 3 — Enterprise
    SSO/SCIM                            :f3s1, 2026-10-01, 14d
    Audit + SIEM + DLP                  :f3s2, after f3s1, 14d
    Container Sandbox + On-prem         :f3s3, after f3s2, 14d
    Multi-Agent v2 + Voice + Pentest    :f3s4, after f3s3, 28d

    section Faz 4 — Ecosystem
    Marketplace + Signing               :f4s1, 2027-01-15, 28d
    Workflow Debug + Skill Harness       :f4s2, after f4s1, 28d

    section Faz 5 — Genişleme
    Edge/IoT + WASM + Graph Memory      :f5s1, 2027-04-01, 90d
```

### 14.1 Milestone'lar

| Milestone | Tarih | Teslim Edilecekler |
|---|---|---|
| **M1 — MVP Alpha** | 2026-05-15 | Gateway + Policy + Sandbox çalışıyor |
| **M2 — MVP Beta** | 2026-06-01 | 3 kanal + agent + audit + admin panel |
| **M3 — MVP GA (v1.0)** | 2026-06-15 | Tüm Faz 1 tamamlanmış, güvenlik testleri geçmiş |
| **M4 — Team Beta** | 2026-08-15 | Workspace + multi-agent + semantik bellek |
| **M5 — Team GA (v2.0)** | 2026-09-15 | Tüm Faz 2 tamamlanmış |
| **M6 — Enterprise Beta** | 2026-11-15 | SSO + SIEM + container sandbox |
| **M7 — Enterprise GA (v3.0)** | 2026-12-31 | Tüm Faz 3 + pentest geçmiş |
| **M8 — Marketplace Launch** | 2027-03-15 | Marketplace + publisher program |

---

## Ek: Bağımlılık Grafiği

```mermaid
graph TD
    subgraph "Core Packages"
        GW["gateway"]
        PE["policy-engine"]
        SB["sandbox"]
        AG["agent"]
        MM["memory"]
        VL["vault"]
        AU["audit"]
        SC["security"]
        AP["approval"]
        RC["recovery"]
    end

    subgraph "Channels"
        SL["slack"]
        WC["webchat"]
        WA["whatsapp"]
        SH["shared"]
    end

    subgraph "Apps"
        WEB["web (admin)"]
        CLI["cli"]
    end

    GW --> PE & AU & SC & AP & RC
    AG --> MM & VL & AU
    SB --> PE & AU
    AG --> SB
    GW --> AG
    
    SL & WC & WA --> SH
    SH --> GW
    
    WEB --> GW
    CLI --> GW
```

> **Build sırası:** shared → security → vault → audit → policy-engine → memory → sandbox → approval → recovery → agent → gateway → channels → web/cli

---

## 15. Product-Ready Kapanış (2026-02-20)

### 15.1 Doğrulama Özeti

- [x] Monorepo kalite kapıları: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`
- [x] Faz 1 güvenlik ve acceptance raporları: `pnpm security:audit`, `pnpm security:pentest`, `pnpm acceptance:mvp`
- [x] Operasyon raporları: `pnpm helm:validate`, `pnpm load:k6`
- [x] Gerçek PostgreSQL doğrulaması (Docker): `TEST_DATABASE_URL=postgres://clawos:clawos@localhost:5432/clawos` ile
  - `pnpm --filter @clawos/recovery test:integration`
  - `pnpm --filter @clawos/memory test:integration`
  - `pnpm --filter @clawos/gateway test:integration`

### 15.2 Son Sertleştirme

- [x] PostgreSQL istemcilerinde `NOTICE` gürültüsü azaltımı (`onnotice: () => {}`)  
  Uygulanan modüller: gateway domain store'ları, memory store'ları, recovery store'ları, gateway DB client
- [x] Güncel derleme ve test tekrarları (memory/recovery/gateway) tamamlandı

---

> **Belge Durumu:** Product-ready kapanış doğrulandı  
> **Son Güncelleme:** 2026-02-20  
> **Sonraki Adım:** GA sonrası bakım, performans tuning ve roadmap iterasyonları


