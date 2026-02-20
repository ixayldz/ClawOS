# ClawOS — Product Requirements Document (PRD)

> **Versiyon:** 2.0  
> **Tarih:** 2026-02-19  
> **Durum:** Product-ready doğrulandı (2026-02-20)  
> **Sahip:** ClawOS Core Team

---

## İçindekiler

1. [Yönetici Özeti](#1-yönetici-özeti)
2. [Problem Tanımı](#2-problem-tanımı)
3. [Ürün Vizyonu ve Hedefler](#3-ürün-vizyonu-ve-hedefler)
4. [Kullanıcı Personaları ve Senaryolar](#4-kullanıcı-personaları-ve-senaryolar)
5. [Ürün Kapsamı ve Katmanlar](#5-ürün-kapsamı-ve-katmanlar)
6. [İşlevsel Gereksinimler](#6-i̇şlevsel-gereksinimler)
7. [İşlevsel Olmayan Gereksinimler](#7-i̇şlevsel-olmayan-gereksinimler)
8. [Sistem Mimarisi](#8-sistem-mimarisi)
9. [Güvenlik Mimarisi](#9-güvenlik-mimarisi)
10. [Gizlilik ve Uyumluluk](#10-gizlilik-ve-uyumluluk)
11. [Performans ve Maliyet Yönetimi](#11-performans-ve-maliyet-yönetimi)
12. [API ve Entegrasyon Spesifikasyonları](#12-api-ve-entegrasyon-spesifikasyonları)
13. [Kullanıcı Arayüzü Gereksinimleri](#13-kullanıcı-arayüzü-gereksinimleri)
14. [Test Stratejisi](#14-test-stratejisi)
15. [Dağıtım ve DevOps](#15-dağıtım-ve-devops)
16. [Dayanıklılık ve Felaket Kurtarma](#16-dayanıklılık-ve-felaket-kurtarma)
17. [Marketplace ve Ekosistem](#17-marketplace-ve-ekosistem)
18. [Geçiş Stratejisi](#18-geçiş-stratejisi)
19. [Topluluk ve Yönetişim](#19-topluluk-ve-yönetişim)
20. [Fiyatlandırma ve Paketleme](#20-fiyatlandırma-ve-paketleme)
21. [Yol Haritası](#21-yol-haritası)
22. [Riskler ve Azaltma Planları](#22-riskler-ve-azaltma-planları)
23. [Başarı Metrikleri ve KPI'lar](#23-başarı-metrikleri-ve-kpılar)
24. [Ekler](#24-ekler)

---

## 1. Yönetici Özeti

**ClawOS**, yapay zeka ajanlarının WhatsApp, Telegram, Slack, Discord, Teams ve Web gibi kanallardan gelen görevleri güvenli, kontrollü ve gözlemlenebilir şekilde icra etmesini sağlayan bir **AI Agent Operating System**'dir.

Mevcut ajan platformlarının en büyük sorunu güvenlik, yetkilendirme ve gözlemlenebilirlik eksikliğidir. OpenClaw araştırmalarında ortaya çıkan CVE'ler (CVE-2026-25253, CVE-2026-25593 vb.), prompt injection saldırıları ve supply-chain riskleri, kontrolsüz ajan sistemlerinin üretim ortamında kullanılamayacağını kanıtlamıştır.

ClawOS bu sorunu **dört düzlemli bir mimari** ile çözer:

| Düzlem | Rol |
|---|---|
| **Control Plane (Gateway)** | Kanal yönetimi, routing, session, rate limiting |
| **Policy Plane** | ABAC/RBAC, onay akışları, prompt injection savunması |
| **Execution Plane (Sandbox)** | İzole tool icrası, izin manifest enforcement |
| **Observability Plane** | Trace, metrik, audit log, maliyet takibi |

**Hedef:** Personal → Team → Enterprise ölçeğinde, kurulumdan 10 dakika içinde ilk değer üreten, her aksiyonu denetlenebilir ve kurtarılabilir bir ajan platformu.

---

## 2. Problem Tanımı

### 2.1 Sektörel Sorunlar

| # | Problem | Etki | Kaynak |
|---|---|---|---|
| P1 | Güvenlik ve yetkilendirme eksikliği | Ajan root yetkisiyle çalışır, her şeye erişir | research2.md — "Ölümcül Üçlü" |
| P2 | Prompt injection savunmasızlığı | Kötü niyetli girdi ajan davranışını ele geçirir | CVE-2026-25253, CVE-2026-25593 |
| P3 | Onay akışları yok | Kritik aksiyonlar (ödeme, dosya silme) kontrolsüz | OpenClaw varsayılan davranışı |
| P4 | Gözlemlenebilirlik yetersiz | "Neden bunu yaptı?" sorusuna yanıt yok | Üretim ortamı debug zorluğu |
| P5 | Secrets plaintext saklanıyor | API anahtarları, tokenlar sızma riski | CVE-2026-25253 etki analizi |
| P6 | Supply-chain saldırıları | Kötü eklentiler tüm sistemi tehlikeye atar | auto-updater-43c6i vakası |
| P7 | Hafıza yönetimi yok | Ajan oturumlar arası bağlam kaybeder | OpenClaw mimari eksikliği |
| P8 | Operasyon zorluğu | Token yönetimi, güncellemeler, kanal entegrasyonları | Kullanıcı geri bildirimleri |

### 2.2 Hedef Çözüm

ClawOS, yukarıdaki sorunların **tamamını** adresleyen, güvenlik-birincil (security-first) bir ajan platformu olarak tasarlanmıştır. Temel fark: "her şeye izin ver, kullanıcı dikkat etsin" yerine **"varsayılan kapalı, açıkça izin ver"** yaklaşımı.

---

## 3. Ürün Vizyonu ve Hedefler

### 3.1 Vizyon

> Yapay zeka ajanlarının güvenle çalıştığı, her aksiyonun denetlendiği ve kullanıcının tam kontrolde olduğu açık kaynaklı ajan işletim sistemi.

### 3.2 Birincil Hedefler

| # | Hedef | Ölçüt |
|---|---|---|
| H1 | Güvenle kullanılabilirlik | Sıfır kontrolsüz kritik aksiyon |
| H2 | Hızlı değer üretimi | TTFV < 10 dakika |
| H3 | Tam denetlenebilirlik | Her aksiyonda receipt + audit izi |
| H4 | Ölçeklenebilirlik | Personal → Team → Enterprise geçişi |
| H5 | Güvenli ekosistem | İmzalı + taranmış skill marketplace |
| H6 | Dayanıklılık | 60 sn altında otomatik kurtarma |

---

## 4. Kullanıcı Personaları ve Senaryolar

### 4.1 Persona A — Bireysel Güç Kullanıcı (Personal)

| Özellik | Detay |
|---|---|
| **Profil** | Teknoloji meraklısı birey, freelancer veya küçük işletme sahibi |
| **İhtiyaç** | Tek yerden işlerini yönetmek, tekrarlayan görevleri otomatize etmek |
| **Kanal** | WhatsApp + WebChat |
| **Gizlilik** | Maksimum — veriler cihazda kalmalı |

**Senaryo A1:** "Faturaları mail'den indir, klasörle, aylık rapor oluştur, bana WhatsApp'tan özet gönder."  
**Senaryo A2:** "Her pazartesi saat 9'da haftalık takvimimi özetle ve Telegram'dan gönder."  
**Senaryo A3:** "Bu PDF'deki tabloyu Excel'e çevir ve Drive'a yükle." (onay gerekli)

### 4.2 Persona B — Operasyon Ekibi (Team)

| Özellik | Detay |
|---|---|
| **Profil** | 5-50 kişilik ekip, operasyon/destek departmanı |
| **İhtiyaç** | Ticket, müşteri mesajı, CRM güncellemelerinin otomatik akması |
| **Kanal** | Slack + Teams + WebChat |
| **Gizlilik** | Orta — müşteri verileri korunmalı |

**Senaryo B1:** "Slack'teki müşteri şikayetini Zendesk'e ticket aç, mail şablonu hazırla, yöneticiye onaya sun."  
**Senaryo B2:** "CRM'deki yeni lead'leri haftalık rapor olarak Slack kanalına gönder."  
**Senaryo B3:** "Gelen destek maillerini kategorize et, acil olanları anında Slack'e bildir."

### 4.3 Persona C — IT/Compliance (Enterprise)

| Özellik | Detay |
|---|---|
| **Profil** | 50+ kişilik kuruluş, IT ve uyum departmanı |
| **İhtiyaç** | Tam denetim, kim ne yaptı kaydı, regülasyon uyumu |
| **Kanal** | Teams + Slack + WebChat |
| **Gizlilik** | Maksimum — SSO, DLP, air-gapped opsiyon |

**Senaryo C1:** "Tüm tool çağrıları auditlensin, SIEM'e aktarılsın, SSO zorunlu olsun."  
**Senaryo C2:** "Hassas veri içeren isteklerde yerel model kullanılsın, bulut modeline gönderilmesin."  
**Senaryo C3:** "Mesai saatleri dışında yıkıcı tool'lar için çift onay zorunlu olsun."

---

## 5. Ürün Kapsamı ve Katmanlar

### 5.1 Ürün Modları

```mermaid
graph LR
    subgraph "ClawOS Katmanları"
        P["🟢 Personal<br/>Local-first<br/>SQLite + BullMQ"]
        T["🔵 Team<br/>Workspace<br/>PostgreSQL + Redis"]
        E["🟣 Enterprise<br/>On-prem/Cloud<br/>PostgreSQL + Kafka + K8s"]
    end
    P --> T --> E
```

| Mod | Altyapı | Veritabanı | Event Bus | Hedef |
|---|---|---|---|---|
| **Personal** | Tek cihaz / Docker | SQLite (encrypted) | In-process (BullMQ) | Bireysel kullanıcı |
| **Team** | Docker Compose / VPS | PostgreSQL | Redis Streams | 5-50 kişilik ekip |
| **Enterprise** | Kubernetes | PostgreSQL (HA) | NATS / Kafka | 50+ kurumsal |

### 5.2 Kanal Desteği

| Kanal | Entegrasyon Yöntemi | MVP | Platform Riski |
|---|---|---|---|
| **Slack** | Resmi Bolt SDK | ✅ | Düşük |
| **WebChat** | Native WebSocket/SSE | ✅ | Yok |
| **WhatsApp** | Baileys (ters mühendislik) | ✅ | Yüksek — protokol değişimleri |
| **Telegram** | grammY (resmi Bot API) | Faz 2 | Düşük |
| **Discord** | discord.js (Components v2) | Faz 2 | Orta |
| **Teams** | Microsoft Bot Framework | Faz 2 | Düşük |
| **Signal** | signal-cli (Java) | Faz 3 | Orta — konfigürasyon karmaşık |
| **iMessage** | BlueBubbles / imsg RPC | Faz 3 | Yüksek — Apple kısıtlamaları |

### 5.3 Çapraz Kanal Senkronizasyonu

- **Unified Identity:** Kullanıcı kimliği kanal bağımsız — aynı kişi farklı kanallardan aynı bağlama devam edebilir
- **Session Model:** Tek beyin, çoklu kanal adaptörü
- **İzolasyon Opsiyonu:** Kanal bazlı oturum ayrımı (iş Slack'i ≠ kişisel WhatsApp)

### 5.4 Bilinçli Kapsam Dışı (Non-Goals)

- "Tam otonom, sınırsız yetkili agent" yaklaşımı yok
- Public internet'e direkt açık yönetim paneli yok (varsayılan)
- Gizli veri toplama / takip yok
- Moltbook tarzı ajan-ajan sosyal ağ desteği yok

---

## 6. İşlevsel Gereksinimler

### FR-100: Agent Runtime

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-101 | Çoklu model desteği (OpenAI, Anthropic, Ollama, HuggingFace) | P0 | 1 |
| FR-102 | Model Router: görev zorluk skoru → model seçimi | P1 | 1 |
| FR-103 | Model failover: başarısız model → otomatik alternatif | P0 | 1 |
| FR-104 | Streaming yanıt (SSE/WebSocket) | P0 | 1 |
| FR-105 | Plan → Execute ayrımı (agent planı kullanıcıya gösterir) | P0 | 1 |
| FR-106 | Tool çağrısı orkestrasyonu (sıralı + paralel) | P0 | 1 |
| FR-107 | Context compression (uzun bağlam özetleme) | P2 | 2 |

### FR-200: Policy Engine

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-201 | RBAC: Owner, Admin, Operator, Viewer rolleri | P0 | 1 |
| FR-202 | ABAC: kanal tipi, cihaz güveni, zaman, veri sınıfı | P1 | 1 |
| FR-203 | Policy → Sandbox enforcement (pre-execution gate) | P0 | 1 |
| FR-204 | 10 hazır policy kuralı (varsayılan güvenli set) | P0 | 1 |
| FR-205 | Özel kural tanımlama (policy editor UI) | P1 | 2 |
| FR-206 | Risk skoru hesaplama (aksiyon tehlike seviyesi) | P2 | 2 |

### FR-300: Human-in-the-Loop Onay Akışları

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-301 | Kritik aksiyonlarda taslak üret → onaya sun → uygula | P0 | 1 |
| FR-302 | Web panel üzerinden Approve/Reject | P0 | 1 |
| FR-303 | Kanal içi onay butonları (Slack/Teams/WhatsApp) | P1 | 2 |
| FR-304 | Mobil push bildirim ile onay | P2 | 3 |
| FR-305 | Zaman aşımı politikası (onay X dk gelmezse iptal) | P1 | 1 |

### FR-400: Sandbox Execution

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-401 | İzole process'te tool çalıştırma | P0 | 1 |
| FR-402 | İzin manifest'i (fs.read, fs.write, net.http, browser vb.) | P0 | 1 |
| FR-403 | CPU/mem/timeout kaynak limitleri | P0 | 1 |
| FR-404 | Ağ allowlist/denylist | P1 | 1 |
| FR-405 | Container sandbox (gVisor/Firecracker) | P2 | 3 |
| FR-406 | WASM runtime (skill izolasyonu) | P3 | 4 |

### FR-500: Secrets Vault

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-501 | Şifreli secret depolama (asla plaintext) | P0 | 1 |
| FR-502 | Agent-blind architecture (ajan ham anahtara erişemez) | P0 | 1 |
| FR-503 | OS keychain entegrasyonu (Personal) | P0 | 1 |
| FR-504 | HashiCorp Vault entegrasyonu (Enterprise) | P1 | 3 |
| FR-505 | Secret rotasyonu + kısa ömürlü token | P2 | 3 |

### FR-600: Observability ve Audit

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-601 | Her çalıştırma: trace_id, tool_calls, tokens, cost, latency | P0 | 1 |
| FR-602 | PII redaction/masking (varsayılan açık) | P0 | 1 |
| FR-603 | Immutable audit log (append-only) | P0 | 1 |
| FR-604 | Audit explorer UI (filtreleme, arama, 30 gün) | P0 | 1 |
| FR-605 | JSONL export | P1 | 1 |
| FR-606 | SIEM entegrasyonu (Splunk, ELK) | P2 | 3 |
| FR-607 | OTel traces/metrics entegrasyonu | P2 | 2 |

### FR-700: Hafıza Yönetimi

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-701 | Oturum içi bellek (context window yönetimi) | P0 | 1 |
| FR-702 | Context overflow stratejisi (sliding window + özetleme) | P0 | 1 |
| FR-703 | Cross-session memory (Markdown/JSONL dosya tabanlı) | P1 | 1 |
| FR-704 | Bellek izolasyonu (kanal/oturum bazlı) | P1 | 2 |
| FR-705 | Semantik bellek (vector store + RAG pipeline) | P2 | 2 |
| FR-706 | Graph-based memory (ilişkisel bilgi grafı) | P3 | 5 |
| FR-707 | Bellek silme (kullanıcı talebiyle, GDPR uyumlu) | P0 | 1 |

### FR-800: Workflow Mode

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-801 | Workflow DSL (YAML/JSON) — versiyonlanır, test edilir | P1 | 2 |
| FR-802 | Chat → workflow dönüştürücü | P2 | 2 |
| FR-803 | Dry-run modu (simülasyon) | P2 | 4 |
| FR-804 | Step-by-step execution + breakpoint | P3 | 4 |
| FR-805 | Workflow visualizer (web panelde) | P2 | 4 |

### FR-900: Multi-Agent Orkestrasyon

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-901 | Alt-ajan (subagent) spawn | P1 | 2 |
| FR-902 | Paralel görev delegasyonu | P1 | 2 |
| FR-903 | Derinlik limiti (varsayılan: 2 seviye) | P0 | 2 |
| FR-904 | Sonsuz döngü koruması | P0 | 2 |
| FR-905 | Worker pool (sıcak ajan havuzu) | P2 | 3 |
| FR-906 | Otomatik ölçekleme (kuyruk derinliğine göre) | P2 | 3 |

### FR-1000: Prompt Injection Savunması

| ID | Gereksinim | Öncelik | Faz |
|---|---|---|---|
| FR-1001 | Input sanitization (bilinen injection kalıpları) | P0 | 1 |
| FR-1002 | Output firewall / guardrails (LLM çıktı kontrolü) | P0 | 1 |
| FR-1003 | Canary token detection (indirect injection) | P1 | 1 |
| FR-1004 | Multi-stage validation (plan → validate → execute) | P0 | 1 |
| FR-1005 | Injection test suite (otomatik regression) | P0 | 1 |

---

## 7. İşlevsel Olmayan Gereksinimler

### NFR-100: Performans

| ID | Gereksinim | Hedef |
|---|---|---|
| NFR-101 | Mesaj işleme P95 latency | < 1.5 sn (streaming ile algılanan) |
| NFR-102 | Gateway throughput | > 1000 msg/sn (Enterprise) |
| NFR-103 | Tool çağrısı overhead | < 200 ms (sandbox başlatma dahil) |
| NFR-104 | Audit log yazma | < 10 ms (asenkron) |

### NFR-200: Güvenilirlik

| ID | Gereksinim | Hedef |
|---|---|---|
| NFR-201 | Action success rate | %98+ |
| NFR-202 | Crash recovery süresi | < 60 sn |
| NFR-203 | Uptime (Enterprise) | %99.9 |
| NFR-204 | Veri kaybı | Sıfır (WAL + checkpoint) |

### NFR-300: Güvenlik

| ID | Gereksinim | Hedef |
|---|---|---|
| NFR-301 | Critical-action approval rate | %100 |
| NFR-302 | Prompt injection block rate | %99+ (bilinen vektörler) |
| NFR-303 | Secrets exposure | Sıfır plaintext |
| NFR-304 | Penetration test | Yılda 2 kez (Faz 3+) |

### NFR-400: Ölçeklenebilirlik

| ID | Gereksinim | Hedef |
|---|---|---|
| NFR-401 | Eşzamanlı ajan sayısı (Personal) | 1-5 |
| NFR-402 | Eşzamanlı ajan sayısı (Team) | 10-50 |
| NFR-403 | Eşzamanlı ajan sayısı (Enterprise) | 200+ |

---

## 8. Sistem Mimarisi

### 8.1 Üst Düzey Mimari

```mermaid
graph TB
    subgraph "Kullanıcı Kanalları"
        WA["📱 WhatsApp<br/>(Baileys)"]
        SL["💬 Slack<br/>(Bolt SDK)"]
        TG["✈️ Telegram<br/>(grammY)"]
        DC["🎮 Discord<br/>(discord.js)"]
        WC["🌐 WebChat<br/>(Native WS)"]
        TM["👔 Teams<br/>(Bot Framework)"]
    end

    subgraph "Control Plane"
        GW["🚪 Gateway<br/>Fastify / Go"]
        RL["⚡ Rate Limiter"]
        SS["🔗 Session Manager"]
    end

    subgraph "Policy Plane"
        PE["🛡️ Policy Engine<br/>RBAC + ABAC"]
        PIS["🔍 Prompt Injection<br/>Scanner"]
        AA["✅ Approval<br/>Manager"]
    end

    subgraph "Execution Plane"
        SR["📦 Sandbox Runner"]
        AP["🤖 Agent Pool"]
        TR["🔧 Tool Registry"]
    end

    subgraph "Data Plane"
        DB[("💾 Database<br/>SQLite / PostgreSQL")]
        VS[("🔮 Vector Store<br/>(opsiyonel)")]
        SV["🔐 Secrets Vault"]
        MM["🧠 Memory Manager"]
    end

    subgraph "Observability Plane"
        OT["📊 OTel Collector"]
        AL["📋 Audit Logger"]
        CD["💰 Cost Dashboard"]
    end

    subgraph "Model Providers"
        LLM["🤖 LLM API<br/>OpenAI / Anthropic /<br/>Ollama (local)"]
    end

    WA & SL & TG & DC & WC & TM --> GW
    GW --> RL --> SS
    SS --> PE
    PE --> PIS
    PE --> AA
    PE --> SR
    SR --> AP
    AP --> TR
    AP --> LLM
    AP --> MM
    MM --> DB & VS
    SR --> SV
    GW & SR & AP --> OT & AL
    OT --> CD
```

### 8.2 Mesaj Akış Diyagramı

```mermaid
sequenceDiagram
    participant U as Kullanıcı
    participant CH as Kanal (WhatsApp/Slack/...)
    participant GW as Gateway
    participant RL as Rate Limiter
    participant PI as Prompt Injection Scanner
    participant PE as Policy Engine
    participant AG as Agent
    participant OF as Output Firewall
    participant AM as Approval Manager
    participant SB as Sandbox Runner
    participant AL as Audit Logger

    U->>CH: Mesaj gönderir
    CH->>GW: Event iletir
    GW->>RL: Rate limit kontrolü
    RL-->>GW: ✅ İzin / ❌ Throttle
    GW->>PI: Input sanitization + canary check
    PI-->>GW: ✅ Temiz / ❌ Injection tespit
    GW->>PE: Policy değerlendirmesi
    PE-->>GW: ✅ Allow / 🔒 Conditional / ❌ Deny
    GW->>AG: İstek + hafıza bağlamı
    AG->>AG: Plan üretir
    AG->>OF: Plan → güvenlik kontrolü
    OF-->>AG: ✅ Güvenli / ❌ Zararlı talimat
    
    alt Kritik Aksiyon
        AG->>AM: Onay talebi
        AM->>U: Approve/Reject (kanal üzerinden)
        U->>AM: Onay
    end

    AG->>SB: Tool çağrısı + izin manifest
    SB->>SB: Manifest kontrolü → izole çalıştırma
    SB-->>AG: Sonuç
    AG-->>CH: Yanıt (streaming)
    CH-->>U: Sonuç görüntülenir
    SB->>AL: Receipt + audit kaydı
```

### 8.3 Teknoloji Yığını

| Katman | Personal | Team | Enterprise |
|---|---|---|---|
| **Runtime** | Node.js 22+ (Fastify) | Node.js (Fastify/Nest) | Fastify/Nest veya Go |
| **Event Bus** | BullMQ (in-process) | Redis Streams | NATS / Kafka |
| **Database** | SQLite (encrypted) | PostgreSQL | PostgreSQL (HA cluster) |
| **Object Store** | Yerel dosya sistemi | MinIO / S3 | S3 uyumlu |
| **Vector Store** | — | pgvector (opsiyonel) | Ayrı servis (opsiyonel) |
| **Secrets** | OS keychain / encrypted file | Encrypted store | HashiCorp Vault |
| **Sandbox** | Ayrı process | Ayrı process + container | gVisor / Firecracker |
| **Frontend** | React/Next.js (SPA) | React/Next.js | React/Next.js |
| **CI/CD** | — | GitHub Actions | GitHub Actions / GitLab CI |
| **Orkestrasyon** | Docker Compose | Docker Compose | Kubernetes (Helm) |
| **Gözlemlenebilirlik** | Yerel log dosyaları | Grafana + Loki | Prometheus + Grafana + ELK |

---

## 9. Güvenlik Mimarisi

### 9.1 Tehdit Modeli

```mermaid
graph TD
    subgraph "Saldırı Vektörleri"
        T1["🔴 Prompt Injection<br/>(Direct + Indirect)"]
        T2["🔴 Secrets Sızıntısı<br/>(Plaintext / Log Exposure)"]
        T3["🔴 Tool Abuse<br/>(Dosya silme / Data exfil)"]
        T4["🟡 Supply-Chain<br/>(Kötü skill paketi)"]
        T5["🟡 WebSocket Hijacking<br/>(CVE-2026-25253)"]
        T6["🟡 mDNS Spoofing<br/>(Sahte gateway)"]
        T7["🟡 Agent Manipülasyon<br/>(Multi-agent senaryolar)"]
        T8["🟠 Admin Panel Exposure"]
    end

    subgraph "Savunma Katmanları"
        D1["Input Sanitization"]
        D2["Canary Token Detection"]
        D3["Output Firewall"]
        D4["Policy Engine"]
        D5["Sandbox İzolasyonu"]
        D6["Agent-Blind Vault"]
        D7["Signed Plugins"]
        D8["Rate Limiting"]
    end

    T1 --> D1 & D2 & D3
    T2 --> D6
    T3 --> D4 & D5
    T4 --> D7
    T5 --> D8
    T6 --> D8
    T7 --> D4
    T8 --> D8
```

### 9.2 Prompt Injection Savunması (5 Katman)

| Katman | Mekanizma | Açıklama |
|---|---|---|
| **L1** | Input Sanitization | Gelen mesajda bilinen injection kalıplarını tespit ve filtrele |
| **L2** | Canary Token Detection | Gizli marker'lar ile dolaylı (indirect) injection tespiti |
| **L3** | Output Firewall | LLM çıktısı tool çağrısına dönüşmeden önce zararlı talimat kontrolü |
| **L4** | Multi-Stage Validation | Plan üret → planı doğrula → onaylanırsa çalıştır |
| **L5** | Model Hardening | System prompt koruması, instruction hierarchy |

### 9.3 Güvenli Varsayılanlar

- İlk kurulumda tehlikeli tool'lar **kapalı**
- Admin panel **local-only** (loopback)
- PII redaction **varsayılan açık**
- Audit log **immutable** (append-only, tamper-proof)
- Secrets **şifreli depolama**, log/DB'de asla plaintext yok
- Gateway **root olmayan** kullanıcıyla çalışır
- Marketplace skill'leri **sandbox'ta izole** çalışır
- **CSRF koruması** tüm durum değiştiren isteklerde aktif
- **WebSocket origin validation** zorunlu
- **SSRF deny policy** — beyaz listeye alınmayan dış iletişim engellenir

---

## 10. Gizlilik ve Uyumluluk

### 10.1 Veri Sınıflandırma

| Sınıf | Tanım | İşleme Kuralı |
|---|---|---|
| **Public** | Herkese açık veri | Kısıtlama yok |
| **Internal** | Şirket içi veri | Yetkili kullanıcılar |
| **Confidential** | Hassas iş verisi | Şifreli depolama, yerel model zorunlu (opsiyonel) |
| **PII** | Kişisel tanımlayıcı veri | Maskeleme, redaction, silme hakkı |

### 10.2 KVKK / GDPR Uyumu

| Gereksinim | Uygulama |
|---|---|
| Unutulma hakkı | Kullanıcı talebiyle tüm veri (bellek dahil) silinir |
| Veri taşınabilirliği | JSONL export |
| Onay yönetimi | Opt-in telemetri, açık izin |
| Veri miniması | Yalnızca gerekli veri toplanır |
| Anonimleştirme | PII, modele gönderilmeden maskelenir |
| Retention policy | Workspace bazında özelleştirilebilir süreler |

### 10.3 Model Sağlayıcı Kontrolü

- Confidential veri → yerel model / on-prem model opsiyonu
- PII → anonimleştirme katmanı + redaction
- Telemetri → tamamen opt-in, anonimleştirilmiş

---

## 11. Performans ve Maliyet Yönetimi

### 11.1 Token Bütçe Sistemi

```
Kullanıcı/Agent/Kanal bazında günlük bütçe:

%80 kullanım → 📢 Bildirim (uyarı mesajı)
%100 kullanım → ⚠️ Degrade (ucuz modele geçiş, opsiyonel tool'lar kapalı)
%120 kullanım → 🛑 Durdur (agent yanıt vermez, kullanıcıya bilgi)
```

### 11.2 Model Router

| Görev Zorluğu | Model Seçimi | Tahmini Maliyet |
|---|---|---|
| Basit (sınıflandırma, özet) | Haiku / GPT-4o-mini / Yerel | $0.001-0.01/istek |
| Orta (analiz, planlama) | Sonnet / GPT-4o | $0.01-0.05/istek |
| Karmaşık (kod, çok adımlı) | Opus / GPT-4.5 | $0.05-0.20/istek |
| Failover | Bir üst/alt seviye model | Otomatik |

### 11.3 Optimizasyon Stratejileri

- **Context compression:** Uzun bağlamlarda özetleme ile token tasarrufu
- **Embedding cache:** Semantik bellek sorguları için önbellek
- **Tool sonuç cache:** İdempotent tool çıktıları önbelleğe alınır
- **Maliyet dashboard'u:** Web panelde günlük/haftalık kullanım + tahmini fatura

---

## 12. API ve Entegrasyon Spesifikasyonları

### 12.1 Gateway API (REST + WebSocket)

| Endpoint | Metod | Açıklama | Auth |
|---|---|---|---|
| `/api/v1/messages` | POST | Mesaj gönder (kanal bağımsız) | Bearer JWT |
| `/api/v1/messages/stream` | WS | Streaming yanıt | Bearer JWT |
| `/api/v1/approvals` | GET/POST | Onay listesi, onay ver/reddet | Bearer JWT + RBAC |
| `/api/v1/agents` | GET/POST/DELETE | Agent yönetimi | Bearer JWT + Admin |
| `/api/v1/policies` | GET/POST/PUT | Policy CRUD | Bearer JWT + Admin |
| `/api/v1/audit` | GET | Audit log sorgulama | Bearer JWT + RBAC |
| `/api/v1/skills` | GET/POST/DELETE | Skill yönetimi | Bearer JWT + Admin |
| `/api/v1/vault/secrets` | POST/DELETE | Secret yönetimi (referans bazlı) | Bearer JWT + Owner |
| `/api/v1/memory` | GET/DELETE | Bellek görüntüleme/silme | Bearer JWT |
| `/api/v1/health` | GET | Sistem sağlık kontrolü | Public |
| `/api/v1/metrics` | GET | Prometheus metrikleri | Internal |

### 12.2 Webhook API (Kanal Entegrasyonları)

| Endpoint | Kaynak | Açıklama |
|---|---|---|
| `/hooks/whatsapp` | Baileys | WhatsApp mesaj webhook'u |
| `/hooks/slack` | Slack Bolt | Slack event webhook'u |
| `/hooks/telegram` | grammY | Telegram update webhook'u |
| `/hooks/bluebubbles` | BlueBubbles | iMessage webhook'u |
| `/hooks/agent` | Internal | Agent callback (güvenli, dış manipülasyon engelli) |

### 12.3 Skill API (Plugin Interface)

```typescript
interface ClawOSSkill {
  name: string;
  version: string;
  permissions: PermissionManifest;
  
  // Lifecycle
  onInstall(): Promise<void>;
  onUninstall(): Promise<void>;
  
  // Execution (sandbox içinde çalışır)
  execute(context: SkillContext): Promise<SkillResult>;
}

interface PermissionManifest {
  tools: ToolPermission[];   // fs.read, net.http, browser...
  domains?: string[];         // İzin verilen domainler
  paths?: string[];           // İzin verilen dosya yolları
  maxTimeout?: number;        // Maksimum çalışma süresi (ms)
}
```

---

## 13. Kullanıcı Arayüzü Gereksinimleri

### 13.1 Web Admin Panel Modülleri

| Modül | Açıklama | Faz |
|---|---|---|
| **Dashboard** | Özet: aktif ajanlar, son aksiyonlar, maliyet | 1 |
| **Agent Manager** | Ajan listesi, yapılandırma, model seçimi | 1 |
| **Approvals Inbox** | Bekleyen onaylar, approve/reject | 1 |
| **Audit Explorer** | Filtreli audit log görüntüleme (30 gün) | 1 |
| **Policy Editor** | RBAC/ABAC kural oluşturma ve düzenleme | 2 |
| **Cost Dashboard** | Token kullanımı, bütçe durumu, model bazlı maliyet | 2 |
| **Memory Explorer** | Ajan belleği görüntüleme, arama, silme | 2 |
| **Skill Manager** | Yüklü skill'ler, marketplace, güven skoru | 2 |
| **Workflow Editor** | DSL editörü + visualizer + dry-run | 4 |
| **Channel Health** | Kanal bağlantı durumları, hata logları | 2 |

### 13.2 Tasarım İlkeleri

- **Security-first UX:** Tehlikeli aksiyonlar görsel olarak belirgin (kırmızı/sarı uyarılar)
- **Responsive:** Mobil tarayıcıda kullanılabilir
- **Gerçek zamanlı:** WebSocket/SSE ile canlı güncelleme
- **Dark/Light mode:** Kullanıcı tercihi
- **Erişilebilirlik:** WCAG 2.1 AA uyumu

---

## 14. Test Stratejisi

### 14.1 Test Piramidi

| Katman | Araç | Kapsam Hedefi | Faz |
|---|---|---|---|
| **Unit** | Jest / Vitest | %80+ | 1 |
| **Integration** | Supertest + Testcontainers | %70+ | 1 |
| **E2E** | Playwright + custom harness | Kritik akışlar | 1 |
| **Security** | Custom injection suite + OWASP ZAP | Tüm vektörler | 1 |
| **Load** | k6 / Artillery | P95 < 1.5s | 2 |
| **Chaos** | Litmus / custom fault injection | Recovery < 60s | 2 |

### 14.2 Güvenlik Test Suite

| Test | Açıklama |
|---|---|
| Prompt injection regression | 500+ bilinen saldırı vektörü ile otomatik test |
| WebSocket hijacking | CVE-2026-25253 benzeri senaryolar |
| SSRF/CSRF | Tüm API endpoint'leri |
| Plugin permission fuzzing | Skill'lerin manifest dışı erişim denemeleri |
| Secret exposure scanning | Log, DB ve çıktılarda plaintext taraması |

### 14.3 CI Pipeline

```
Push → Lint → Unit Tests → Integration Tests → Security Tests → Build → E2E → Deploy (staging)
```

Başarısız test → merge engellenir.

---

## 15. Dağıtım ve DevOps

### 15.1 Dağıtım Senaryoları

| Senaryo | Yöntem | Hedef |
|---|---|---|
| Personal | `npx clawos init` veya Docker Compose | Tek cihaz |
| Team | Docker Compose + `.env` | VPS / küçük sunucu |
| Enterprise | Helm Chart + Terraform | Kubernetes cluster |

### 15.2 Doctor Aracı

```bash
clawos doctor
```

Otomatik kontrol listesi:
- ✅ Config dosyası geçerliliği
- ✅ Port erişilebilirliği
- ✅ Secret'ların şifreli depolandığı
- ✅ Kanal bağlantı sağlığı
- ✅ Model API erişimi
- ✅ Disk/memory yeterliliği

### 15.3 Güncelleme Stratejisi

- **Kanallar:** stable / beta
- **Semantik versiyonlama:** MAJOR.MINOR.PATCH
- **SBOM:** Her release ile birlikte
- **İmzalı release:** GPG signed Docker images + npm packages
- **Rollback:** `clawos rollback --to v2026.1.x`

---

## 16. Dayanıklılık ve Felaket Kurtarma

### 16.1 Kurtarma Mekanizmaları

| Mekanizma | Açıklama | RPO | RTO |
|---|---|---|---|
| **Checkpoint** | Agent durumu periyodik kaydedilir | < 5 dk | < 30 sn |
| **WAL** | Tüm tool çağrıları + sonuçları kayıt altında | 0 | < 60 sn |
| **Watchdog** | Gateway + agent süreçlerini izler, çökmede restart | — | < 15 sn |
| **Dead-letter queue** | Çözülemeyen görevler karantinaya alınır | — | — |
| **Idempotent replay** | Çökme sonrası son tutarlı durumdan devam | 0 | < 60 sn |

### 16.2 Offline Çalışma

| Durum | Davranış |
|---|---|
| İnternet kesildi + yerel model var | Yerel model ile çalışmaya devam (Ollama/llama.cpp) |
| İnternet kesildi + yerel model yok | İnternet gerektiren görevler kuyruğa alınır |
| İnternet geri geldi | Kuyruk otomatik işlenir, senkronizasyon yapılır |
| Kanal bağlantısı koptu | Otomatik yeniden bağlanma döngüsü (exponential backoff) |

---

## 17. Marketplace ve Ekosistem

### 17.1 Skill Yayınlama Gereksinimleri

| Gereksinim | Zorunlu? | Açıklama |
|---|---|---|
| npm'de yayınlanmış | ✅ | Node.js paket yöneticisinde erişilebilir |
| Açık kaynak GitHub reposu | ✅ | Kod incelenebilir |
| Permission manifest | ✅ | Hangi araçlara/domainlere eriştiği beyan edilmeli |
| SBOM | ✅ | Bağımlılık listesi |
| Otomatik güvenlik taraması | ✅ | CVE + malware taraması |
| Publisher identity doğrulaması | ✅ | KYC / GitHub verified |
| Detaylı belgeler | ✅ | README + API dokümantasyonu |
| Test coverage raporu | Önerilen | %60+ birim test kapsama |

### 17.2 Güven Skoru (1-5)

| Kriter | Ağırlık |
|---|---|
| Belgeleme kalitesi | %20 |
| Risk profili (izin sayısı, dış bağımlılık) | %30 |
| Sürdürülebilirlik (commit sıklığı, issue yanıt) | %20 |
| Topluluk oylaması | %15 |
| Otomatik tarama sonuçları | %15 |

Güven skoru < 3 → `require(Approval) for all tool calls`  
Güven skoru < 2 → marketplace'te "⚠️ Dikkatli olunmalı" etiketi

### 17.3 Otomatik Geri Çekme

Güvenlik açığı tespitinde:
1. Skill otomatik devre dışı bırakılır
2. Yüklü kullanıcılara bildirim gönderilir
3. Audit log'a kayıt eklenir
4. Publisher'a bilgi ve düzeltme süresi verilir

---

## 18. Geçiş Stratejisi

### 18.1 OpenClaw'dan Geçiş

| Adım | Araç | Açıklama |
|---|---|---|
| CLI uyumluluk katmanı | `clawos compat` | Eski OpenClaw CLI komutlarını destekler |
| Veri taşıma | `clawos migrate --from openclaw` | Config + DB + credential migration |
| Skill dönüştürme | `clawos skill convert` | Eski SKILL.md formatını yeni manifest'e çevirir |
| Rehber | Migration Guide (docs) | Adım adım geçiş dokümantasyonu |

### 18.2 Sıfırdan Kurulum

```bash
# Hızlı başlangıç (Personal)
npx clawos init

# Docker ile (Team)
docker compose up -d

# Kubernetes (Enterprise)
helm install clawos ./charts/clawos -f values.yaml
```

TTFV hedefi: 10 dakika içinde ilk otomasyon çalışır.

---

## 19. Topluluk ve Yönetişim

### 19.1 Katkı Süreci

| Belge | Amaç |
|---|---|
| `CONTRIBUTING.md` | PR açma süreci, kod stili, test gereksinimleri |
| `SECURITY.md` | Responsible disclosure süreci |
| `CODE_OF_CONDUCT.md` | Topluluk davranış kuralları |

### 19.2 Kod İnceleme

- Tüm PR'lar → en az **1 bağımsız geliştirici** onayı
- Güvenlik kritik kod (policy, sandbox, vault) → **2 onay** zorunlu
- Otomatik: lint + test + security scan başarılı olmalı

### 19.3 Yönetişim Modeli

| Aşama | Model |
|---|---|
| Faz 1-2 | Core Team (BDFL + 3-5 bakımcı) |
| Faz 3+ | Foundation (bağımsız yönetim kurulu) |

### 19.4 Lisans

MIT veya Apache 2.0 (stratejik karar — CLA opsiyonu ile).

---

## 20. Fiyatlandırma ve Paketleme

| Özellik | Free (OSS) | Pro | Team | Enterprise |
|---|---|---|---|---|
| Gateway | ✅ | ✅ | ✅ | ✅ |
| Kanallar | Slack + Web + WA | Tümü | Tümü | Tümü + özel |
| Skill sayısı | Sınırlı | Sınırsız | Sınırsız | Sınırsız |
| Vault | Local encrypted | ✅ | ✅ | HashiCorp |
| Policy editor | — | ✅ | ✅ | ✅ |
| Approvals UI | — | ✅ | ✅ | ✅ |
| Observability | Basic log | Dashboard | Dashboard | Dashboard + SIEM |
| Memory | Oturum içi | Cross-session | Paylaşımlı | Semantik + Graph |
| Multi-agent | — | — | Temel | Gelişmiş |
| RBAC/Workspace | — | — | ✅ | ✅ |
| SSO/SCIM | — | — | — | ✅ |
| Audit | Basic | 30 gün | 90 gün | Sınırsız + export |
| SLA/Destek | Topluluk | E-posta | Öncelikli | Dedicated |
| **Fiyat** | Ücretsiz | $19/ay | $49/ay/kullanıcı | Özel teklif |

---

## 21. Yol Haritası

### Faz 1 — Production Hardening (0 → 1) `[Q2 2026]`

- Policy Engine v1 (RBAC + enforcement)
- Prompt injection savunma katmanı v1 (5 katman)
- Approvals inbox v1
- Vault v1 (agent-blind architecture)
- Sandbox runner v1 (policy enforcement entegrasyonu)
- Audit log v1 (immutable, 30 gün)
- Admin panel v1 (dashboard, agent manager, approvals, audit)
- Rate limiting v1
- Disaster recovery v1 (checkpoint + watchdog)
- MVP kanalları: Slack + WebChat + WhatsApp
- Oturum içi + basit cross-session memory

### Faz 2 — Team Workspace + Memory `[Q3 2026]`

- Workspace + RBAC
- Shared agents + shared memory
- Connector governance
- Cross-session memory + semantik bellek (opsiyonel)
- Multi-agent orkestrasyon v1 (sub-agent spawn)
- Çapraz kanal bağlam senkronizasyonu
- Policy editor UI
- Cost dashboard
- Telegram + Discord kanalları
- Workflow DSL v1

### Faz 3 — Enterprise `[Q4 2026]`

- SSO/SCIM
- SIEM export
- DLP + retention
- On-prem install kit
- HashiCorp Vault entegrasyonu
- Container sandbox (gVisor)
- Gelişmiş multi-agent (hiyerarşik orkestrasyon)
- Voice pipeline (STT/TTS)
- Teams + Signal kanalları

### Faz 4 — Ecosystem `[Q1 2027]`

- Marketplace + signing + güven skoru
- Skill test harness
- Publisher program
- Runtime behavior analysis
- Workflow DSL test/debug araçları (dry-run, breakpoint, visualizer)
- iMessage kanalı

### Faz 5 — Genişleme `[Q2 2027+]`

- Edge/IoT desteği
- OTA güncellemeler
- Graph-based memory
- Gelişmiş ses/görsel etkileşim
- WASM runtime
- Uluslararası kanallar (Feishu/Lark)

---

## 22. Riskler ve Azaltma Planları

| # | Risk | Olasılık | Etki | Azaltma |
|---|---|---|---|---|
| R1 | WhatsApp protokol değişimi (Baileys kırılması) | Yüksek | Yüksek | Sürüm takibi, hızlı uyum, alternatif SDK araştırması |
| R2 | Prompt injection evrimi (yeni vektörler) | Yüksek | Kritik | Düzenli test suite güncellemesi, topluluk raporlama |
| R3 | Supply-chain saldırısı (kötü skill) | Orta | Yüksek | İmzalı paket + runtime analiz + otomatik geri çekme |
| R4 | Yüksek API maliyetleri | Orta | Orta | Model router + bütçe limitleri + context compression |
| R5 | Sandbox izolasyonu kompleksliği | Orta | Orta | Kademeli geçiş: process → container → WASM |
| R6 | Apple iMessage kısıtlamaları | Yüksek | Düşük | BlueBubbles desteği, Faz 3'e erteleme |
| R7 | Rekabet (ZeroClaw, NanoClaw, TrustClaw) | Orta | Orta | Güvenlik + UX farkı, topluluk bağlılığı |
| R8 | Yasal/regülasyon değişiklikleri | Düşük | Yüksek | GDPR/KVKK uyum altyapısı hazır |

---

## 23. Başarı Metrikleri ve KPI'lar

### 23.1 Ürün Metrikleri

| Metrik | Hedef | Ölçüm |
|---|---|---|
| TTFV (Time to First Value) | < 10 dk | Kurulumdan ilk başarılı aksiyona |
| DAU (Daily Active Users) | Faz 1: 500, Faz 2: 5K | Analytics |
| Action Success Rate | %98+ | Audit log |
| Crash Recovery Time | < 60 sn | Watchdog log |
| Prompt Injection Block Rate | %99+ | Security test suite |

### 23.2 Güvenlik Metrikleri

| Metrik | Hedef | Ölçüm |
|---|---|---|
| Critical-Action Approval Rate | %100 | Audit log |
| Secret Exposure Incidents | 0 | Security scan |
| Mean Time to Patch (CVE) | < 48 saat | Release log |
| Penetration Test Pass Rate | %100 (critical/high) | Yıllık pen-test |

### 23.3 İş Metrikleri

| Metrik | Hedef (12 ay) | Ölçüm |
|---|---|---|
| GitHub Stars | 10K+ | GitHub |
| Community Contributors | 50+ | Git log |
| Marketplace Skills | 100+ | ClawHub |
| Paid Subscribers | 500+ | Billing |

---

## 24. Ekler

### Ek A — Örnek Policy Kuralları (Pseudo)

```
RULE-001: channel.type == "DM" -> deny(tool.browser.form_submit)
RULE-010: tool.payment.* -> require(MFA) & require(Approval)
RULE-020: data.class == "PII" -> force(redaction.logs) & deny(external_model) unless allowlisted
RULE-030: workspace.role in ["Viewer"] -> deny(all_tools)
RULE-040: time.outside_business_hours -> require(Approval) for destructive tools
RULE-050: input.injection_score > 0.8 -> deny(execution) & alert(admin)
RULE-060: agent.budget_usage > 100% -> degrade(model.cheap) & notify(user)
RULE-070: skill.trust_score < 3 -> require(Approval) for all tool calls
RULE-080: request.rate > 30/min -> throttle & notify(user)
```

### Ek B — Core Tool Listesi (MVP)

| Tool | İzin | Onay Gerekli? |
|---|---|---|
| `http.get` | net.http | Hayır |
| `http.post` | net.http | Evet (domain'e göre) |
| `fs.read` | fs.read (scoped) | Hayır |
| `fs.write` | fs.write (scoped) | Evet |
| `fs.delete` | fs.write | Her zaman |
| `browser.screenshot` | browser (read-only) | Hayır |
| `browser.navigate` | browser (read-only) | Hayır |
| `browser.form_submit` | browser (write) | Her zaman |
| `calendar.read` | calendar (read-only) | Hayır |
| `docs.export` | fs.write | Evet |
| `webhook.send` | net.http | Evet |

### Ek C — Sözlük

| Terim | Tanım |
|---|---|
| **Agent** | Kullanıcı adına görev yürüten yapay zeka varlığı |
| **Tool** | Agent'ın kullanabileceği sistem yetkisi (fs, net, browser vb.) |
| **Skill** | Tool'ları nasıl kullanacağını öğreten kılavuz/eklenti |
| **Policy** | Tool kullanımını kısıtlayan güvenlik kuralı |
| **Sandbox** | Tool'ların izole çalıştırıldığı güvenli ortam |
| **Gateway** | Kanallardan gelen mesajları yöneten kontrol düzlemi |
| **Receipt** | Bir aksiyonun tamamlandığını kanıtlayan kayıt |
| **Manifest** | Bir skill'in ihtiyaç duyduğu izinlerin beyanı |
| **TTFV** | Time to First Value — kurulumdan ilk değere geçen süre |
| **WAL** | Write-Ahead Log — işlem öncesi kayıt mekanizması |

---

> **Belge Durumu:** Taslak — İç inceleme bekliyor  
> **Son Güncelleme:** 2026-02-19  
> **Sonraki Adım:** Ekip incelemesi → Faz 1 sprint planlaması
