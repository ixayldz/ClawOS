# idea.md — ClawOS (OpenClaw Pro) | Ürün Fikri + Teknik Tasarım Taslağı (v2)

> Amaç: OpenClaw konseptini (gateway + çoklu kanal + skills/agent runtime) temel alarak **gerçek hayatta güvenle kullanılabilen**, modern, ölçeklenebilir ve profesyonel bir "Agent Operating System" tasarlamak.

> **v2 Değişiklik Notu:** Bu sürüm, OpenClaw araştırma raporlarındaki (research.md, research2.md) bulgular doğrultusunda 18 kritik iyileştirme içerir — prompt injection savunması, hafıza yönetimi, multi-agent orkestrasyon, disaster recovery ve daha fazlası.

---

## 1) Kısa Tanım (Elevator Pitch)

**ClawOS**, kullanıcıların ve ekiplerin WhatsApp/Telegram/Slack/Discord/Teams/Web gibi kanallardan gelen işleri tek bir "agent çalışma zamanı" üzerinden **anlamlandırıp**, **planlayıp**, **güvenli şekilde icra ettirdiği** bir AI işletim sistemidir.

ClawOS bir "chatbot" değil; **control-plane (Gateway)** + **policy-plane** + **execution-plane (sandbox runner)** + **observability-plane** birleşimiyle, agent'ların gerçek dünya aksiyonlarını (dosya, tarayıcı, entegrasyon, otomasyon) kontrollü biçimde yapmasını sağlar.

---

## 2) Problem Tanımı

Mevcut "agent/bot" yaklaşımları üretimde şu sorunlara takılır:

- **Güvenlik ve yetkilendirme eksikliği:** "Kim hangi tool'u kullanabilir?" belirsiz.
- **Prompt injection açığı:** Dış kaynaklardan gelen kötü niyetli talimatlar agent'ı ele geçirebilir.
- **Onay akışları yokluğu:** Kritik aksiyonlar (mail gönderme, ödeme, form doldurma) kontrolsüz.
- **Gözlemlenebilirlik yetersiz:** Hata ayıklama/audit zor; "neden bunu yaptı?" yanıtı yok.
- **Kurulum ve operasyon zorluğu:** Token/secret yönetimi, güncellemeler, kanal entegrasyonları yorucu.
- **Hafıza yönetimi zayıf:** Agent'lar oturumlar arası bağlam kaybeder, kullanıcı tercihlerini hatırlayamaz.
- **Sürdürülebilir ürünleşme eksikliği:** Marketplace, versiyonlama, test harness, SLA yok.
- **Supply-chain riskleri:** Kötü niyetli eklentiler tüm sistemi tehlikeye atabilir (ör. auto-updater-43c6i vakası).

---

## 3) Ürün Hedefleri

### 3.1 Birincil hedefler
1. **Gerçek hayatta güvenle kullanılabilirlik**
2. **Kurulum ve ilk değer süresi < 10 dakika**
3. **Aksiyonlarda kanıt (receipt) + audit izi**
4. **Scale: Personal → Team → Enterprise geçişi**
5. **Ecosystem: Güvenli skill/plugin mimarisi**
6. **Resilience: Çökmeden kurtarma + durum yönetimi**

### 3.2 Başarı metrikleri (KPI)
- **TTFV (time-to-first-value):** 10 dk altında
- **P95 latency:** mesaj işleme < 1.5s (streaming yanıtla algılanan hız)
- **Action success rate:** %98+
- **Critical-action approval rate:** %100 (politikaya göre)
- **Crash recovery:** 60 sn altında otomatik toparlanma (checkpoint + watchdog ile)
- **Token/Cost control:** kullanıcı başına günlük bütçe limitleri, aşımda kademeli degrade (notify → degrade → stop)
- **Prompt injection block rate:** %99+ (bilinen saldırı vektörlerinde)

---

## 4) Ürün Kapsamı

### 4.1 Modlar / Paketler
- **Personal (Local-first):** tek kullanıcı, cihazda çalışma, maksimum gizlilik
  - Teknoloji: SQLite + in-process event queue (BullMQ veya basit queue)
  - Offline modu destekler (local model fallback)
- **Team (Workspace):** rol tabanlı erişim, ortak agent'lar, ortak hafıza
  - Teknoloji: PostgreSQL + Redis Streams
- **Enterprise (On-prem/Private Cloud):** SSO/SCIM, tam audit, DLP, air-gapped opsiyon
  - Teknoloji: PostgreSQL + NATS/Kafka + Kubernetes

### 4.2 Kanallar (Channels)
- Mesajlaşma: WhatsApp, Telegram, Slack, Discord, Teams, Signal, iMessage (platform izinlerine göre)
- Web: WebChat + yönetim paneli
- Ses: macOS/iOS/Android "voice node" (STT/TTS pipeline ile)
  - Voice-to-text: Whisper veya yerel STT
  - Text-to-voice: TTS engine (opsiyonel)
  - Talk Mode: arka plan dinleme + sesli direktif (roadmap Faz 3)

### 4.3 Çapraz Kanal Bağlam Senkronizasyonu
- Kullanıcı kimliği → kanal eşleştirme (unified identity)
- Aynı kullanıcı farklı kanallardan aynı bağlama devam edebilir
- Kanal bazlı oturum izolasyonu opsiyonu (örn. iş Slack'i ≠ kişisel WhatsApp)
- Unified session modeli: tek beyin, çoklu kanal adaptörü

---

## 5) Kullanıcı Personaları ve Senaryolar

### Persona A — Bireysel Güç Kullanıcı (Personal)
- "Tek yerden işlerimi yönetmek istiyorum."
- Senaryo: "Faturaları indir, klasörle, aylık rapor oluştur, bana özet gönder."

### Persona B — Operasyon Ekibi (Team)
- "Ticket'lar, müşteri mesajları, CRM güncellemeleri otomatik aksın."
- Senaryo: "Slack'teki şikayeti Zendesk'e aç, müşteri mail şablonunu hazırla, onaya sun."

### Persona C — IT/Compliance (Enterprise)
- "Risk istemiyorum; kim ne yaptı kayıtlı olsun."
- Senaryo: "Tüm tool çağrıları auditlensin, secrets vault'ta dursun, SSO zorunlu olsun."

---

## 6) Temel Özellikler (Feature Set)

### 6.1 Agent Runtime
- Çoklu model desteği (provider abstraction)
- **Model Router** (birleşik failover + maliyet optimizasyonu):
  - Görev zorluk skoru → uygun model seçimi (cheap-fast → expensive-smart)
  - Model çökmesi → otomatik failover alternatif modele
  - Karar akışı: `İstek → [Zorluk Skoru] → Model Seçimi → [Başarısız?] → Failover`
- Tool çağrısı orkestrasyonu
- Streaming yanıt
- "Plan → Execute" ayrımı (şeffaflık)

### 6.2 Policy Engine (Yetkilendirme / ABAC-RBAC)
- Rol tabanlı (RBAC): Owner, Admin, Operator, Viewer
- Öznitelik tabanlı (ABAC): kanal tipi, cihaz güven seviyesi, zaman, veri sınıfı
- **Enforcement mekanizması:**
  - Policy kararları Gateway middleware'inde değerlendirilir
  - Deny kararı → Sandbox'a istek iletilmez (pre-execution gate)
  - Conditional kararı → Approval akışına yönlendirilir
  - Allow → Execution Plane'e izin manifest'i ile birlikte iletilir
- Kural örnekleri:
  - "DM'den gelen istek, browser automation çalıştıramaz."
  - "Ödeme aracı sadece Owner + MFA + onay ile."
  - "Kişisel veriye erişim sadece belirli agent + masked log."

### 6.3 Human-in-the-loop Onay Akışları
- Kritik aksiyonlar için:
  - **Taslak üret → onaya sun → onaylanırsa uygula**
- Onay kanalları:
  - Web panel
  - Mobil push (opsiyon)
  - Slack/Teams/WhatsApp "Approve/Reject" butonu (kanala göre)

### 6.4 Sandbox Execution Plane
- İzole çalışma:
  - Ayrı process / container / WASM runner (seçenek)
- **Policy enforcement entegrasyonu:**
  - Her tool çağrısı öncesi izin manifest'i kontrol edilir
  - Manifest dışı erişim → otomatik reject + audit log
- İzin manifest'i:
  - fs.read/fs.write, net.http, clipboard, browser, mail, calendar, payments
- Kaynak limitleri:
  - CPU/mem/timeouts
- Ağ kısıtları:
  - allowlist / denylist

### 6.5 Secrets Vault
- Secrets hiçbir zaman plaintext config'de kalmaz
- Rotasyon, kısa ömürlü token (mümkünse)
- **Agent-blind architecture:** Agent ham API anahtarlarına erişemez, sadece token referansı kullanır; şifreli veri Gateway üzerinden hedefe iletilir
- Local: OS keychain / encrypted store
- Team/Enterprise: Vault entegrasyonu (HashiCorp vb.)

### 6.6 Observability + Audit
- Her çalıştırma için:
  - trace_id, tool_calls, model_tokens, cost, latency
  - redaction/masking (PII)
- Audit log:
  - kim, ne zaman, hangi policy ile, hangi tool'u kullandı
  - **Immutable (append-only), tamper-proof**
- Export:
  - JSONL / SIEM entegrasyonu

### 6.7 Workflow Mode (Deterministic)
- "Agent" ile "workflow" ayrımı
- Workflow DSL (YAML/JSON):
  - versiyonlanır, test edilir, diff alınır
- "Chat → workflow önerisi" dönüştürücü:
  - agent, çalışan otomasyonu DSL'e çevirir; kullanıcı kabul eder.
- **Test ve debug araçları:**
  - Dry-run modu: gerçek aksiyon almadan simülasyon
  - Step-by-step execution: adım adım ilerleme
  - Breakpoint desteği (belirli adımda dur, kullanıcı onayı bekle)
  - Workflow visualizer: akış diyagramı render (web panelde)
  - Mock tool'lar: test ortamında gerçek araçlar yerine sahte yanıtlar

### 6.8 Marketplace (Güvenli Ekosistem)
- Paket imzalama (publisher key ile)
- SBOM + güvenlik taraması (otomatik CVE kontrolü)
- Publisher doğrulaması (KYC/identity verification)
- Permission transparency:
  - "Bu skill şunlara erişir: net.http (2 domain), fs.write (1 path)"
- **Gelişmiş supply-chain güvenliği:**
  - Skill sandbox'ta çalıştırma: her skill kendi izole ortamında çalışır
  - Runtime davranış analizi: anormal ağ çağrısı, beklenmeyen dosya erişimi tespiti
  - Topluluk güven skoru: 1-5 arası puanlama (belgeleme, risk profili, sürdürülebilirlik, açıklık)
  - Otomatik geri çekme: güvenlik açığı tespitinde skill otomatik devre dışı bırakılır
  - Dış bağımlılık denetimi: güvenilmeyen kaynaklardan dış bağımlılık çeken skill'ler "dikkatli olunmalı" olarak işaretlenir

### 6.9 Hafıza Yönetimi (Memory Management) *(YENİ)*
- **Oturum içi bellek (Session Memory):**
  - Aktif konuşma bağlamı, LLM context window'unda tutulur
  - Context window overflow stratejisi: sliding window + özetleme (summarization)
- **Oturumlar arası bellek (Cross-Session Memory):**
  - Kullanıcı tercihleri, devam eden görevler, öğrenilen kalıplar
  - Markdown/JSONL dosya tabanlı depolama (Personal mod)
  - PostgreSQL + structured storage (Team/Enterprise)
- **Semantik bellek (opsiyonel, Faz 2):**
  - Vector store (pgvector veya ayrı servis) ile ilişkisel arama
  - RAG pipeline: belge indeksleme → embedding → semantic retrieval
  - Graph-based memory (opsiyonel): varlık ilişkileri, bilgi grafı
- **Bellek izolasyonu:**
  - Kanal/oturum bazlı izolasyon (iş verisi ↔ kişisel sohbet karışmaz)
  - Bellek silme: kullanıcı talebiyle tüm bellek temizlenebilir (GDPR uyumlu)

### 6.10 Multi-Agent Orkestrasyon *(YENİ)*
- **Alt-ajan (Subagent) oluşturma:**
  - Ana ajan, paralel görevler için alt-ajan spawn edebilir
  - Örnek: 5 farklı kaynaktan veri toplama → 5 alt-ajan paralel çalışır
- **Görev delegasyonu:**
  - Ana ajan plan üretir, alt görevleri alt-ajanlara atar
  - Her alt-ajan sonucunu ana ajana raporlar
- **Derinlik limiti:**
  - Maksimum alt-ajan derinliği yapılandırılabilir (varsayılan: 2 seviye)
  - Sonsuz döngü koruması: döngü tespitinde otomatik durdurma
- **Kaynak yönetimi:**
  - Alt-ajan havuzu (worker pool): sıcak tutulan ajan sayısı
  - Otomatik ölçekleme: kuyruk derinliğine göre ajan sayısı artır/azalt
- **Roadmap:** Faz 2'de temel, Faz 3'te gelişmiş orkestrasyon

---

## 7) Bilinçli Kapsam Dışı (Non-Goals)
- "Tam otonom, sınırsız yetkili agent" yaklaşımı yok.
- Public internet'e direkt açık yönetim paneli yok (varsayılan).
- Gizli şekilde veri toplayan/takip yapan özellikler yok.
- Moltbook tarzı ajan-ajan sosyal ağ desteği yok (güvenlik riski yüksek).

---

## 8) Üst Düzey Mimari (C4 Özeti)

### 8.1 Logical Planes
1. **Control Plane (Gateway)**
   - Kanallardan event alır, routing yapar, session yönetir.
   - Rate limiting ve abuse koruması uygular.
2. **Policy Plane**
   - ABAC/RBAC kararları, onay akışları, risk skoru.
   - **Prompt injection savunma katmanı** (input firewall).
3. **Execution Plane (Sandbox Runner)**
   - Tool icrası, izolasyon, izin enforcement.
   - Policy Plane'den gelen izin manifest'ine göre çalışır.
4. **Data Plane**
   - Postgres/SQLite + Object store + (opsiyonel) vector store.
   - Hafıza yönetimi (session + cross-session + semantik).
5. **Observability Plane**
   - OTel traces/metrics/logs + audit store.

### 8.2 Örnek akış (mesaj → aksiyon)
1. Kanal mesajı gelir → Gateway event oluşturur
2. **Rate limiting kontrolü** (flood/abuse engelleme)
3. **Prompt injection taraması** (input sanitization + canary token kontrolü)
4. Policy Plane: "bu istek bu kullanıcı için allowed mı?" karar verir
5. Agent plan üretir (plan-only) + hafıza bağlamı yüklenir
6. **Output firewall:** Agent'ın ürettiği plan, zararlı talimat içeriyor mu? (guardrails)
7. Kritik aksiyon ise "approval required" → onay bekler
8. Onay → **Policy izin manifest'i oluşturulur** → Execution Plane'e iletilir
9. Execution Plane: tool çağrılarını sandbox'ta, **manifest sınırları içinde** çalıştırır
10. Receipt + audit kaydı yazılır → kullanıcıya sonuç döner

---

## 9) Teknik Bileşenler (Öneri)

> Not: Teknoloji seçimi "ekip yetkinliği"ne göre değişebilir. Aşağıdaki, modern ve üretim odaklı bir varsayılan set. **Mod bazlı teknoloji haritası** sunulmuştur.

### 9.1 Backend

| Bileşen | Personal (Local) | Team | Enterprise |
|---|---|---|---|
| Gateway + API | Node.js (Fastify) | Fastify/Nest | Fastify/Nest veya Go |
| Event bus | In-process queue (BullMQ) | Redis Streams | NATS / Kafka |
| Worker | Basit queue runner | Temporal (opsiyon) | Temporal + K8s Jobs |
| DB | SQLite (encrypted) | PostgreSQL | PostgreSQL (HA) |

### 9.2 Data
- Local-first: SQLite + encrypted blobs
- Team/Enterprise: Postgres
- Object store: S3 uyumlu (MinIO/on-prem opsiyon)
- Vector store: opsiyonel (pgvector veya ayrı servis)
  - Kullanım: semantik bellek, RAG pipeline, belge arama

### 9.3 Frontend (Admin + Console)
- Web: React/Next.js
- Realtime: WebSocket/SSE
- UI modülleri:
  - Agent listesi, policy editor, approvals inbox, audit explorer, cost dashboard
  - **Workflow visualizer** (DSL akış diyagramı)
  - **Memory explorer** (ajan belleği görüntüleme/yönetme)
  - **Maliyet özet paneli** (günlük/haftalık token kullanımı + bütçe durumu)

### 9.4 Sandbox
- Basit başlangıç: ayrı process + strict permission layer
- İleri seviye: container sandbox (gVisor/Firecracker opsiyonları roadmap)
- WASM runtime (skill izolasyonu) opsiyon
- **Skill sandbox:** Marketplace skill'leri kendi izole ortamında çalışır

---

## 10) Güvenlik Tasarımı (Threat Model Özeti)

### 10.1 Tehditler
- Secrets sızıntısı (infostealer, config dump, plaintext API key)
- **Prompt injection** (kanaldan gelen kötü niyetli içerik, indirect injection via web/email)
- Tool abuse (dosya silme, form doldurma, data exfiltration)
- Supply-chain (kötü skill paketi, tedarik zinciri saldırısı)
- Yönetim panelinin internete açılması
- **WebSocket hijacking** (CVE-2026-25253 benzeri)
- **mDNS spoofing** (yerel ağda sahte gateway yayını)
- **Agent-agent manipülasyon** (multi-agent senaryolarda)
- **Ajan kalıcılık riski** (ajanın kendini kopyalama/yayılma girişimi)

### 10.2 Mitigasyonlar

#### Prompt Injection Savunması (Katmanlı)
1. **Input sanitization:** Gelen mesajlarda bilinen injection kalıplarının tespiti ve filtrelenmesi
2. **Canary token detection:** Gizli marker'lar ile dolaylı (indirect) injection tespiti
3. **Output firewall / guardrails:** LLM çıktısı tool çağrısına dönüşmeden önce zararlı talimat kontrolü
4. **Multi-stage validation:** Plan üret → plan'ı doğrula → onaylanırsa çalıştır
5. **Model-specific hardening:** System prompt injection koruması, instruction hierarchy

#### Genel Güvenlik
- Vault zorunluluğu + secrets redaction + agent-blind credential architecture
- Policy gating + risk-based approvals
- Tool allowlist + domain allowlist
- Sandbox izolasyonu + timeouts + resource limits
- Signed plugins + scanning + publisher trust + runtime behavior analysis
- Varsayılan: loopback-only admin; zero-trust remote erişim (VPN/tailnet)
- **Rate limiting:** Kanal/kullanıcı bazlı istek limiti (varsayılan: 30 msg/dk)
- **WebSocket origin validation:** Katı kaynak doğrulama (hijacking koruması)
- **mDNS authentication:** Yerel ağ keşfinde kimlik doğrulama zorunluluğu
- **SSRF deny policy:** Beyaz listeye alınmayan dış sunucu iletişimleri engellenir
- **CSRF koruması:** Durum değiştiren tüm API isteklerinde aktif

### 10.3 Güvenlik Varsayılanları (Safe Defaults)
- İlk kurulumda "dangerous tools" kapalı
- Admin panel local-only
- PII redaction default-on
- Audit log immutable (append-only)
- **Secrets: şifreli depolama, log/DB'de asla plaintext yok**
- **Gateway: root olmayan, en az ayrıcalıklı kullanıcıyla çalışır**
- **Marketplace skill'leri: sandbox'ta izole çalışır**

---

## 11) Gizlilik / KVKK / GDPR (Hazırlık)
- Veri sınıflandırma: public / internal / confidential / PII
- Retention policy: workspace bazında, özelleştirilebilir süreler
- Export & delete: kullanıcı verisi dışa aktar + silme (yasal uyum)
  - **Hafıza verisi dahil:** Bellek silme talebi tüm session/cross-session verileri kapsar
- Model sağlayıcılarına gönderilen payload kontrolü:
  - "confidential" veri için local model / on-prem model opsiyonu
  - **Anonimleştirme katmanı:** PII veri modele gönderilmeden maskelenir

---

## 12) Performans ve Maliyet Yönetimi
- **Token bütçesi:** kullanıcı/agent/kanal bazında limit
  - Bütçe aşım politikası (kademeli):
    1. **%80 → Bildirim:** Kullanıcıya uyarı
    2. **%100 → Degrade:** Ucuz modele geçiş, opsiyonel tool'lar devre dışı
    3. **%120 → Durdur:** Agent yanıt vermeyi durdurur, kullanıcıya bilgi
- **Model Router** (bkz. §6.1):
  - Görev zorluğuna göre model seçimi
  - Failover entegrasyonu
- **Cache:**
  - Embedding cache (semantik bellek için)
  - Tool sonuç cache (idempotent tool'larda)
  - **Context compression:** Uzun bağlamları özetleyerek token tasarrufu (QMD benzeri)
- **Maliyet dashboard'u:** Web panelde günlük/haftalık token kullanımı + tahmini maliyet

---

## 13) Test Stratejisi
- Unit tests: policy eval, tool contracts, model router logic
- Integration tests: channel adapters, sandbox runner, **policy → sandbox enforcement**
- E2E: "approval flow", "workflow DSL execution", **"cross-channel session continuity"**
- **Security tests:**
  - **Prompt injection test suite:** Bilinen saldırı vektörleriyle otomatik test
  - Plugin permission fuzzing
  - **WebSocket hijacking testleri**
  - **SSRF ve CSRF testleri**
- Load tests: message burst + concurrent tool execution
- **Chaos tests:** Ajan çökmesi, ağ kopması, DB erişim kaybı durumlarında kurtarma testi

---

## 14) Dağıtım / DevOps
- Docker Compose: Personal + küçük ekipler için
- Kubernetes Helm Chart: Team/Enterprise
- Güncelleme kanalları:
  - stable / beta
- SBOM ve imzalı release:
  - supply-chain güvenliği
- "Doctor" aracı:
  - config sanity, port check, secrets check, channel health check

### 14.1 Disaster Recovery *(YENİ)*
- **Checkpoint mekanizması:** Agent durumu periyodik olarak kaydedilir (state snapshot)
- **WAL (Write-Ahead Log):** Tüm tool çağrıları ve sonuçları kayıt altında, yarım kalan işlem kurtarılabilir
- **Watchdog servisi:** Gateway ve agent süreçlerini izler, çökmede otomatik yeniden başlatma
- **Dead-letter queue:** Çözülemeyen veya döngüye giren görevler karantinaya alınır
- **Tutarlı durum yönetimi:** Çökme sonrası son tutarlı durumdan devam (idempotent replay)

### 14.2 Offline Çalışma Desteği *(YENİ)*
- **Local model fallback:** İnternet kesildiğinde Ollama/llama.cpp üzerinden yerel model kullanımı
- **Görev kuyruğu:** İnternet gerektiren görevler kuyruğa alınır, bağlantı gelince çalıştırılır
- **Graceful degradation:** Hangi özellikler offline çalışabilir, hangilerinin internet gerektirdiği kullanıcıya bildirilir
- **Durum senkronizasyonu:** Online'a dönüldüğünde offline yapılan değişiklikler senkronize edilir

---

## 15) Ürünleşme: Fiyatlandırma ve Paketleme (Öneri)

### Free (OSS)
- Local gateway
- Temel kanallar (Slack + WebChat + WhatsApp)
- Sınırlı skill set
- Basic logs
- Oturum içi bellek

### Pro (Subscription)
- Vault entegrasyonu
- Policy editor + approvals UI
- Observability dashboard + maliyet paneli
- Backup/sync
- Premium connectors
- Cross-session memory

### Team
- Workspace + RBAC
- Paylaşımlı agent/memory
- Audit-lite
- Multi-agent orkestrasyon (temel)

### Enterprise
- SSO/SCIM
- Full audit + SIEM export
- DLP, retention, on-prem destek
- SLA + destek
- Gelişmiş multi-agent + semantik bellek

---

## 16) Roadmap (Aşamalar)

### Faz 1 — Production Hardening (0 → 1)
- Policy engine v1 (RBAC + enforcement)
- Approvals inbox v1
- Vault v1 (agent-blind architecture)
- Sandbox runner v1 (policy enforcement entegrasyonu)
- Audit log v1 (immutable)
- Admin panel v1
- **Prompt injection savunma katmanı v1**
- **Disaster recovery v1 (checkpoint + watchdog)**
- **Rate limiting v1**

### Faz 2 — Team Workspace + Memory
- Workspace + RBAC
- Shared agents + shared memory
- Connector governance
- **Cross-session memory + semantik bellek (opsiyonel)**
- **Multi-agent orkestrasyon v1 (sub-agent spawn)**
- **Çapraz kanal bağlam senkronizasyonu**

### Faz 3 — Enterprise
- SSO/SCIM
- SIEM export
- DLP + retention
- On-prem install kit
- **Gelişmiş multi-agent (hiyerarşik orkestrasyon)**
- **Voice pipeline (STT/TTS)**

### Faz 4 — Ecosystem
- Marketplace + signing
- Skill test harness
- Publisher program
- **Runtime behavior analysis (skill güvenliği)**
- **Workflow DSL test/debug araçları**

### Faz 5 — Genişleme *(YENİ)*
- **Edge/IoT desteği** (IoT hub, akıllı hoparlör entegrasyonu)
- **OTA güncellemeler** (edge cihazlar için)
- **Graph-based memory** (ilişkisel bilgi grafı)
- **Gelişmiş ses/görsel etkileşim** (akıllı gözlük, kamera entegrasyonu)

---

## 17) MVP Tanımı (Net ve Çıkabilir)

**MVP = "Güvenli aksiyon alan agent"**
- **3 kanal: Slack + WebChat + WhatsApp** *(WhatsApp eklendi — ürün pitch'iyle uyum)*
- 10 core tool: http, files(read/write scoped), browser(read-only + screenshot), calendar(read-only), docs export, webhook
- Policy: RBAC + 10 hazır kural + **prompt injection input filter**
- Approvals: "Send email / browser form submit / file delete" always-approve-required
- Audit explorer: son 30 gün, filtreleme
- Vault: local encrypted store (agent-blind)
- **Hafıza:** Oturum içi bellek + basit cross-session (Markdown dosya tabanlı)
- **Disaster recovery:** Checkpoint + watchdog + otomatik restart

**MVP Acceptance Criteria**
- Public exposure yok (default)
- Approval bypass yok
- Her aksiyonun receipt'i var
- Kurulumdan 10 dk içinde ilk otomasyon çalışır
- **Prompt injection test suite geçer (%99+ block rate)**
- **Rate limiting aktif (varsayılan: 30 msg/dk/kullanıcı)**
- **Çökme sonrası 60 sn içinde kurtarma**

---

## 18) Riskler ve Açık Sorular

### Riskler
- Kanal API'larının stabil olmaması (özellikle WhatsApp/iMessage gibi)
  - *Mitigasyon: Baileys sürüm takibi, WhatsApp protokol değişimlerine hızlı uyum*
- Sandbox izolasyonunun kompleksleşmesi
  - *Mitigasyon: Faz 1'de process-level, Faz 3'te container-level kademeli geçiş*
- Marketplace güvenliği (supply-chain)
  - *Mitigasyon: İmzalı paketler + runtime analiz + topluluk puanlama + otomatik geri çekme*
- **Prompt injection saldırıları (evolving threats)**
  - *Mitigasyon: Katmanlı savunma + düzenli test suite güncellemesi*
- **Maliyet kontrolü (yüksek API faturaları)**
  - *Mitigasyon: Model router + bütçe limitleri + context compression*

### Açık sorular
- Öncelikli "ilk gerçek kullanıcı segmenti" hangisi? (Personal vs Team)
- İlk 3 "killer workflow" ne olacak? (satış/ops/müşteri destek vs kişisel otomasyon)
- Local-first mi, hosted-control-plane mi? (ürün stratejisi)
- **Migration stratejisi: Mevcut OpenClaw kullanıcıları nasıl geçiş yapacak?**
  - Uyumluluk katmanı (eski CLI komutları desteği)?
  - Veri taşıma aracı (config + DB migration)?
  - Skill format dönüştürücü?

---

## 19) Topluluk ve Yönetişim *(YENİ)*

- **Katkı rehberi:** CONTRIBUTING.md (PR açma süreci, kod stili, test gereksinimleri)
- **Güvenlik raporlama:** SECURITY.md (responsible disclosure süreci)
- **Kod inceleme:** Tüm PR'lar en az 1 bağımsız geliştirici onayı, güvenlik kritik kod → 2 onay
- **Topluluk kanalları:** Discord/Forum + GitHub Discussions
- **Yönetişim modeli:** Core Team (başlangıç) → Foundation (olgunlaşma aşamasında)
- **Lisans:** MIT veya Apache 2.0 (stratejik karar gerekli)

---

## 20) Sonuç

ClawOS, OpenClaw yaklaşımını "ürün" seviyesine çıkararak:
- **güvenlik sınırları (policy + approvals + prompt injection savunması)**
- **izole icra (sandbox + policy enforcement)**
- **gözlemlenebilirlik + audit**
- **hafıza yönetimi (session + cross-session + semantik)**
- **dayanıklılık (disaster recovery + offline mod + rate limiting)**
- **kurulum/operasyon kolaylığı**
- **ekosistem (imzalı skill marketplace + supply-chain güvenliği)**
- **ölçeklenebilirlik (multi-agent orkestrasyon)**

ile gerçek dünyada kullanılabilir, profesyonel bir agent platformu sunar.

---

## Ek A — Örnek Policy Kuralları (Pseudo)

- RULE-001: `channel.type == "DM" -> deny(tool.browser.form_submit)`
- RULE-010: `tool.payment.* -> require(MFA) & require(Approval)`
- RULE-020: `data.class == "PII" -> force(redaction.logs) & deny(external_model) unless allowlisted`
- RULE-030: `workspace.role in ["Viewer"] -> deny(all_tools)`
- RULE-040: `time.outside_business_hours -> require(Approval) for destructive tools`
- RULE-050: `input.injection_score > 0.8 -> deny(execution) & alert(admin)`  *(YENİ)*
- RULE-060: `agent.budget_usage > 100% -> degrade(model.cheap) & notify(user)`  *(YENİ)*
- RULE-070: `skill.trust_score < 3 -> require(Approval) for all tool calls`  *(YENİ)*
- RULE-080: `request.rate > 30/min -> throttle & notify(user)`  *(YENİ)*

---
