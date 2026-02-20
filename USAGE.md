# ClawOS Kullanım Kılavuzu

<p align="center"><strong>AI Agent Operating System — Adım Adım Kullanım Rehberi</strong></p>

> Bu doküman, ClawOS'un tüm özelliklerini ekran ekran açıklar. Kurulumdan ajan oluşturmaya, mesaj göndermeden maliyet takibine kadar her adımı kapsar.

---

## 📑 İçindekiler

1. [Kurulum & İlk Çalıştırma](#1-kurulum--i̇lk-çalıştırma)
2. [Admin Paneline Giriş](#2-admin-paneline-giriş)
3. [Dashboard (Gösterge Paneli)](#3-dashboard-gösterge-paneli)
4. [Ajan Yönetimi](#4-ajan-yönetimi)
5. [Workflow (İş Akışları)](#5-workflow-i̇ş-akışları)
6. [Onay Yönetimi (Approvals)](#6-onay-yönetimi-approvals)
7. [Audit Log (Denetim Günlüğü)](#7-audit-log-denetim-günlüğü)
8. [Politika Yönetimi (Policies)](#8-politika-yönetimi-policies)
9. [Kanal Yönetimi (Channels)](#9-kanal-yönetimi-channels)
10. [Bellek Yönetimi (Memory)](#10-bellek-yönetimi-memory)
11. [Maliyet Takibi (Costs)](#11-maliyet-takibi-costs)
12. [Skill Marketplace](#12-skill-marketplace)
13. [Genel Ayarlar (Settings)](#13-genel-ayarlar-settings)
14. [Kimlik Ayarları (Identity)](#14-kimlik-ayarları-identity)
15. [API ile Mesaj Gönderme](#15-api-ile-mesaj-gönderme)
16. [Gerçek Zamanlı WebSocket Akışı](#16-gerçek-zamanlı-websocket-akışı)
17. [Vault — Sır Yönetimi](#17-vault--sır-yönetimi)
18. [AI Model Yapılandırması](#18-ai-model-yapılandırması)
19. [Docker ile Dağıtım](#19-docker-ile-dağıtım)
20. [Sorun Giderme (Troubleshooting)](#20-sorun-giderme-troubleshooting)

---

## 1. Kurulum & İlk Çalıştırma

### Gereksinimler

| Araç | Minimum Sürüm | Önerilen |
|------|---------------|----------|
| Node.js | 20 | 22 LTS |
| pnpm | 10 | Son kararlı |
| Git | 2.x | Son kararlı |

### Adım 1 — Repoyu Klonlayın

```bash
git clone https://github.com/ixayldz/ClawOS.git
cd ClawOS
```

### Adım 2 — Bağımlılıkları Yükleyin

```bash
pnpm install
```

> 💡 `better-sqlite3` native binding hatası alırsanız: `pnpm approve-builds` komutunu çalıştırın.

### Adım 3 — Ortam Değişkenlerini Ayarlayın (Opsiyonel)

Geliştirme modunda varsayılan değerler otomatik kullanılır. Production için:

```bash
cp configs/.env.example .env
```

Zorunlu production değişkenleri:
- `JWT_SECRET` — JWT imzalama anahtarı (32+ karakter)
- `CSRF_SECRET` — CSRF token anahtarı
- `VAULT_MASTER_KEY` — Vault şifreleme anahtarı

### Adım 4 — Projeyi Başlatın

```bash
pnpm dev
```

Bu komut iki servisi aynı anda başlatır:

| Servis | Adres | Açıklama |
|--------|-------|----------|
| Gateway | `http://localhost:18789` | Ana API sunucusu (Fastify) |
| Web Panel | `http://localhost:3000` | Admin paneli (Next.js) |

### Adım 5 — Sağlık Kontrolü

```bash
curl http://localhost:18789/api/v1/health
```

Beklenen yanıt:
```json
{
  "status": "ok",
  "uptimeMs": 12345,
  "version": "0.1.0"
}
```

---

## 2. Admin Paneline Giriş

1. Tarayıcınızda `http://localhost:3000` adresini açın
2. **Login** sayfası karşınıza gelecek
3. Geliştirme modunda varsayılan şifre: **`clawos-admin`**
4. Şifreyi girip **Sign in** butonuna tıklayın

> 🔐 Şifreyi değiştirmek için `ADMIN_PASSCODE` ortam değişkenini ayarlayın.

Başarılı girişten sonra **Dashboard** sayfasına yönlendirilirsiniz.

### Oturum Süresi

- JWT tokenı 8 saat geçerlidir
- Süre dolunca otomatik olarak login sayfasına yönlendirilirsiniz
- **Sign out** butonu sol kenar çubuğunun altında yer alır

---

## 3. Dashboard (Gösterge Paneli)

Dashboard, tüm sistemin anlık özetini gösterir. Sol menüde **Dashboard** bağlantısına tıklayarak ulaşabilirsiniz.

### Sağlık Durumu Bandı

Sayfanın en üstünde gateway bağlantı durumunu gösteren bir bant bulunur:
- **🟢 Gateway Connected** — Sistem çalışıyor
- **🔴 Gateway Unreachable** — Gateway'e erişilemiyor

### Metrik Kartları

| Kart | Gösterge | Açıklama |
|------|----------|----------|
| Agents | Toplam ajan sayısı | Oluşturulmuş ajanların sayısı |
| Pending Approvals | Bekleyen onaylar | Onay bekleyen kritik eylem sayısı |
| Audit Records | Denetim kayıtları | Toplam audit log kaydı |
| Channels | Aktif kanallar | Bağlı mesajlaşma kanalları |
| Memory Sessions | Bellek oturumları | Aktif bellek oturumu sayısı |
| Recovery | Kurtarma durumu | Bekleyen/başarısız işlem sayısı |
| Costs | Toplam maliyet | AI model kullanım maliyeti (USD) |

Her kart tıklanabilir — ilgili detay sayfasına yönlendirir.

---

## 4. Ajan Yönetimi

Sol menüde **Agents** bağlantısına tıklayın → `/agents` sayfası açılır.

### Yeni Ajan Oluşturma

1. **Agent name** alanına ajan adını girin (ör. `customer-support`)
2. **Model** açılır listesinden bir AI modeli seçin:
   - **OpenAI — gpt-5.2-2025-12-11** (varsayılan)
   - **Anthropic — claude-opus-4-6**
   - **Google — gemini-3.1-pro-preview**
3. **Status** açılır listesinden durumu seçin:
   - `active` — Ajan aktif ve mesaj alabilir
   - `paused` — Ajan duraklatılmış
   - `error` — Ajan hata durumunda
4. **Create** butonuna tıklayın

Ajan oluşturulduktan sonra tabloda görünür.

### Ajan Düzenleme

Tablodaki her ajanın **Edit** sütununda:
- **İsim**, **model** ve **durumu** güncelleyebilirsiniz
- **Config** alanına JSON formatında özel yapılandırma ekleyebilirsiniz:
  ```json
  {"temperature": 0.7, "maxTokens": 2048}
  ```
- **Save** butonuna tıklayarak değişiklikleri kaydedin

### Ajan Silme

- Tablodaki ajanın **Delete** butonuna tıklayın
- Ajan anında silinir (geri alınamaz)

---

## 5. Workflow (İş Akışları)

Sol menüde **Workflows** bağlantısına tıklayın → `/workflows` sayfası açılır.

### Workflow Nedir?

Workflow, birden fazla adımdan oluşan otomatik iş akışlarıdır. Örneğin:
1. Müşteri mesajını al
2. Duygu analizi yap
3. Olumsuzsa destek ekibine bildir
4. Olumlu sa otomatik yanıtla

### Workflow İşlemleri

| İşlem | Açıklama |
|-------|----------|
| **Validate** | Workflow YAML'ını doğrular |
| **Visualize** | Akışın görsel diyagramını oluşturur |
| **Dry Run** | Gerçek çalıştırma olmadan simülasyon yapar |
| **Debug Session** | Adım adım debug modunda çalıştırır |

---

## 6. Onay Yönetimi (Approvals)

Sol menüde **Approvals** bağlantısına tıklayın → `/approvals` sayfası açılır.

### Onay Sistemi Nasıl Çalışır?

ClawOS'ta kritik eylemler (dosya silme, dış API çağrısı, ödeme işlemi vb.) otomatik olarak onay kuyruğuna düşer. Bu **Human-in-the-Loop** mekanizması güvenliği artırır.

### Onay Durumları

| Durum | Simge | Açıklama |
|-------|-------|----------|
| `pending` | 🟡 | Onay bekliyor |
| `approved` | 🟢 | Onaylandı, işlem devam eder |
| `rejected` | 🔴 | Reddedildi, işlem iptal olur |
| `expired` | ⚪ | Süre aşımı (TTL doldu) |

### Onay/Red İşlemi

1. Bekleyen onayları listede görüntüleyin
2. Her onay kaydının detaylarını inceleyin (trace ID, ajan, eylem, zaman)
3. **Approve** veya **Reject** butonuna tıklayın

> ⏱️ Onaylar varsayılan olarak belirli bir TTL süresine sahiptir. Süre dolunca otomatik olarak `expired` durumuna geçer.

---

## 7. Audit Log (Denetim Günlüğü)

Sol menüde **Audit Log** bağlantısına tıklayın → `/audit` sayfası açılır.

### Audit Log Ne İçerir?

Tüm sistem eylemlerinin kronolojik kaydı:
- Ajan oluşturma/silme
- Mesaj gönderme/alma
- Onay kararları
- Politika değişiklikleri
- Güvenlik olayları (injection denemeleri, red kararları)
- API çağrıları

### Filtreleme

| Filtre | Açıklama |
|--------|----------|
| **Status** | İşlem durumuna göre (`success`, `failure`, `blocked`) |
| **Action** | Eylem türüne göre (`agent.create`, `message.send`, vb.) |
| **Trace ID** | Belirli bir iz takibi |
| **Limit** | Gösterilecek kayıt sayısı |

### Audit Export

Programatik erişim için:
```bash
curl -H "Authorization: Bearer <jwt>" \
  http://localhost:18789/api/v1/audit?limit=100
```

---

## 8. Politika Yönetimi (Policies)

Sol menüde **Policies** bağlantısına tıklayın → `/policies` sayfası açılır.

### Politika Kuralları

Politikalar, ajanların hangi eylemleri yapabildiğini kontrol eder:

| Alan | Açıklama | Örnek |
|------|----------|-------|
| **Action Pattern** | Eylemin adı/deseni | `file.delete`, `api.call.*` |
| **Decision** | Karar | `allow`, `deny`, `require_approval` |
| **Priority** | Öncelik (düşük = daha güçlü) | `1` (en yüksek öncelik) |
| **Conditions** | İsteğe bağlı koşullar | Saat kısıtlaması, ajan bazlı |

### Yeni Kural Oluşturma

1. **Action** alanına eylem deseni girin
2. **Effect** açılır listesinden karar seçin
3. **Priority** ile öncelik belirleyin
4. **Create Rule** butonuna tıklayın

### Örnek Politikalar

```
file.delete     → require_approval  (dosya silme onay gerektirsin)
api.payment.*   → require_approval  (ödeme işlemleri onaya düşsün)
api.weather.*   → allow             (hava durumu sorgusu serbest)
```

---

## 9. Kanal Yönetimi (Channels)

Sol menüde **Channels** bağlantısına tıklayın → `/channels` sayfası açılır.

### Desteklenen Kanallar

| Kanal | Yapılandırma Değişkeni | Webhook Adresi |
|-------|----------------------|----------------|
| 💬 WebChat | Yerleşik — yapılandırma gerekmez | — |
| 📱 WhatsApp | `WHATSAPP_WEBHOOK_SECRET` | `/hooks/whatsapp` |
| 💬 Slack | `SLACK_WEBHOOK_SECRET` | `/hooks/slack` |
| ✈️ Telegram | `TELEGRAM_WEBHOOK_SECRET` | `/hooks/telegram` |
| 🎮 Discord | `DISCORD_BOT_TOKEN` | — |
| 👥 Teams | `TEAMS_APP_ID`, `TEAMS_APP_SECRET` | — |
| 🔒 Signal | Signal Protocol yapılandırması | — |
| 🍎 iMessage | `BLUEBUBBLES_WEBHOOK_SECRET` | `/hooks/bluebubbles` |
| 🐦 Lark | `LARK_APP_ID`, `LARK_APP_SECRET` | — |
| 🐦 Feishu | `FEISHU_APP_ID`, `FEISHU_APP_SECRET` | — |

### Kanalı Etkinleştirme/Devre Dışı Bırakma

1. Kanallar listesinde ilgili kanalı bulun
2. **Enable** veya **Disable** butonuna tıklayın
3. Kanal durumu anında güncellenir

### Kanal Sağlık Durumu

Dashboard'daki **Channels** kartı veya Channels sayfası her kanalın bağlantı durumunu gösterir.

---

## 10. Bellek Yönetimi (Memory)

Sol menüde **Memory** bağlantısına tıklayın → `/memory` sayfası açılır.

### Bellek Sistemi

ClawOS iki katmanlı bellek sistemi kullanır:

| Katman | Açıklama |
|--------|----------|
| **Oturum Belleği** | Her konuşma oturumunun kısa süreli bağlamı |
| **Semantik Bellek** | Uzun süreli bilgi deposu (RAG/pgvector-ready) |

### Oturum Belleğini Görüntüleme

Filtreleme seçenekleri:
- **User ID** — Belirli bir kullanıcının belleği
- **Channel** — Kanal bazında filtreleme (webchat, slack, vb.)
- **Session ID** — Belirli bir oturum

### Bellek Limitleri

| Parametre | Varsayılan | Ortam Değişkeni |
|-----------|-----------|-----------------|
| Giriş limiti | 40 | `MEMORY_MAX_ENTRIES` |
| Karakter limiti | 8000 | `MEMORY_MAX_CHARS` |
| Özet limiti | 2000 | `MEMORY_MAX_SUMMARY_CHARS` |

Limit aşıldığında eski mesajlar otomatik olarak **özetlenir** ve oturum devam eder.

### Bellek Silme

```bash
curl -X DELETE \
  -H "Authorization: Bearer <jwt>" \
  "http://localhost:18789/api/v1/memory?channel=webchat&sessionId=<id>"
```

---

## 11. Maliyet Takibi (Costs)

Sol menüde **Costs** bağlantısına tıklayın → `/costs` sayfası açılır.

### Maliyet İzleme

ClawOS, tüm AI model kullanımının maliyetini otomatik takip eder:
- Token bazlı maliyet hesaplaması
- Model bazlı detaylı raporlama
- Bütçe limitleri ve uyarılar

### Bütçe Yapılandırması

| Parametre | Ortam Değişkeni | Varsayılan | Açıklama |
|-----------|----------------|-----------|----------|
| Bütçe Limiti | `BUDGET_LIMIT_USD` | — | Aylık maksimum bütçe (USD) |
| Uyarı Eşiği | `BUDGET_WARN_PERCENT` | `80` | Uyarı yüzdesi |
| Düşürme Eşiği | `BUDGET_DEGRADE_PERCENT` | `90` | Düşük maliyetli modele geçiş |
| Durdurma Eşiği | `BUDGET_STOP_PERCENT` | `100` | Tamamen durdurma |

### Bütçe Aşımı Davranışı

1. **%80'de** — Admin panelinde uyarı gösterilir
2. **%90'da** — Sistem otomatik olarak daha ucuz modele geçer
3. **%100'de** — Yeni istekler reddedilir

---

## 12. Skill Marketplace

Sol menüde **Skills** bağlantısına tıklayın → `/skills` sayfası açılır.

### Skill Nedir?

Skill'ler, ajanların kullanabileceği hazır araç paketleridir. Örneğin:
- Hava durumu sorgulama
- E-posta gönderme
- Veritabanı sorgulama
- Dosya dönüştürme

### Skill Arama & Filtreleme

| Filtre | Açıklama |
|--------|----------|
| **Search** | İsim veya açıklama ile arama |
| **Category** | Kategori bazında filtreleme |
| **Trust Score** | Minimum güven puanı (1-5) |
| **Status** | `published`, `draft`, `disabled` |

### Güven Puanı (Trust Score)

| Puan | Anlam |
|------|-------|
| ⭐⭐⭐⭐⭐ | Doğrulanmış, güvenlik taramasından geçmiş |
| ⭐⭐⭐⭐ | Doğrulanmış yayıncı |
| ⭐⭐⭐ | Topluluk katkısı |
| ⭐⭐ | Yeni veya az kullanılmış |
| ⭐ | Deneysel |

---

## 13. Genel Ayarlar (Settings)

Sol menüde **General** bağlantısına tıklayın → `/settings` sayfası açılır.

### Varsayılan Model

Açılır listeden sistem genelinde kullanılacak varsayılan AI modelini seçin:
- **OpenAI — gpt-5.2-2025-12-11** (varsayılan)
- **Anthropic — claude-opus-4-6**
- **Google — gemini-3.1-pro-preview**

### Audit Saklama Süresi

Denetim kayıtlarının kaç gün saklanacağını belirleyin (1-3650 gün).

### Bakım Modu

Sistemi bakım moduna alır. Bakım modunda:
- Yeni mesajlar kabul edilmez
- API istekleri bakım yanıtı döner
- Admin paneli erişilebilir kalır

### Gateway Bilgileri

Sayfanın altında mevcut gateway URL ve rate limit bilgileri gösterilir.

---

## 14. Kimlik Ayarları (Identity)

Sol menüde **Identity** bağlantısına tıklayın → `/settings/identity` sayfası açılır.

### Kurumsal Kimlik Entegrasyonu

| Özellik | Açıklama |
|---------|----------|
| **SAML SSO** | Kurumsal tek oturum açma (Okta, Azure AD, vb.) |
| **SCIM** | Otomatik kullanıcı/grup senkronizasyonu |
| **LDAP** | Active Directory entegrasyonu |
| **MFA** | İki faktörlü kimlik doğrulama politikası |
| **RBAC** | Rol bazlı erişim kontrolü |

### Rol Hiyerarşisi

```
owner → admin → operator → viewer
```

| Rol | Yetkiler |
|-----|----------|
| `owner` | Tüm yönetim, kullanıcı ekleme/silme |
| `admin` | Ajan yönetimi, politika değişikliği, ayarlar |
| `operator` | Ajan çalıştırma, onay verme |
| `viewer` | Salt okunur erişim |

---

## 15. API ile Mesaj Gönderme

ClawOS'a programatik olarak mesaj göndermek için REST API kullanabilirsiniz.

### JWT Token Alma

```bash
# Geliştirme modunda token oluşturma
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"passcode": "clawos-admin"}'
```

### Mesaj Gönderme

```bash
curl -X POST http://localhost:18789/api/v1/messages \
  -H "Authorization: Bearer <jwt-token>" \
  -H "X-CSRF-Token: change-me" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "webchat",
    "content": "Bu fatura bilgilerini organize et"
  }'
```

### Yanıt Formatı

```json
{
  "traceId": "abc-123",
  "sessionId": "sess-456",
  "status": "processing"
}
```

| Status | Açıklama |
|--------|----------|
| `processing` | Mesaj işleniyor |
| `pending_approval` | Kritik eylem — onay bekliyor |
| `completed` | İşlem tamamlandı |

### İşlem Takibi

```bash
# Trace ID ile audit log sorgulama
curl -H "Authorization: Bearer <jwt>" \
  "http://localhost:18789/api/v1/audit?traceId=abc-123"
```

---

## 16. Gerçek Zamanlı WebSocket Akışı

Ajan işlemlerini gerçek zamanlı izlemek için WebSocket bağlantısı kullanabilirsiniz.

### Bağlantı

```javascript
const ws = new WebSocket(
  "ws://localhost:18789/api/v1/messages/stream?traceId=abc-123"
);

ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log("Olay:", data.type, data.payload);
};
```

### Olay Türleri

| Olay | Açıklama |
|------|----------|
| `plan.created` | Ajan planı oluşturuldu |
| `step.started` | Bir adım başladı |
| `step.completed` | Bir adım tamamlandı |
| `tool.called` | Araç çağrısı yapıldı |
| `approval.required` | Onay gerekiyor |
| `execution.completed` | Tüm işlem tamamlandı |
| `error` | Hata oluştu |

### Admin Event Stream

Admin paneli otomatik olarak admin event stream'e bağlanır. Bu stream tüm sistem olaylarını gerçek zamanlı gösterir:

```
ws://localhost:18789/api/v1/admin/stream?token=<jwt>
```

---

## 17. Vault — Sır Yönetimi

Vault, hassas bilgilerin (API anahtarları, şifreler, tokenlar) güvenli depolanmasını sağlar.

### Temel Prensip: Agent-Blind

Ajanlar sırlara **asla** doğrudan erişemez. Yalnızca referanslarla çalışır:

```
# Ajan göremez:        sk-abc123xyz789...
# Ajan sadece görür:   vault://secret/openai-key
```

### Sır Ekleme

```bash
curl -X POST http://localhost:18789/api/v1/vault/secrets \
  -H "Authorization: Bearer <jwt>" \
  -H "X-CSRF-Token: change-me" \
  -H "Content-Type: application/json" \
  -d '{"key": "openai-key", "value": "sk-abc123..."}'
```

### Sır Listeleme

```bash
curl -H "Authorization: Bearer <jwt>" \
  http://localhost:18789/api/v1/vault/secrets
```

> ⚠️ Listeleme sonucu yalnızca **referansları** döner, değerleri asla göstermez.

### Şifreleme Modları

| Mod | Ortam Değişkeni | Açıklama |
|-----|----------------|----------|
| `file` | `VAULT_STORE_MODE=file` | AES-256-GCM ile dosyaya şifreli yazma |
| `keychain` | `VAULT_STORE_MODE=keychain` | macOS Keychain entegrasyonu |
| `dpapi` | `VAULT_STORE_MODE=dpapi` | Windows DPAPI koruması |
| `hashicorp` | `VAULT_STORE_MODE=hashicorp` | HashiCorp Vault entegrasyonu |

---

## 18. AI Model Yapılandırması

### Desteklenen Modeller

| Model ID | Sağlayıcı | Kullanım | Ortam Değişkeni |
|----------|----------|----------|-----------------|
| `openai/gpt-5.2-2025-12-11` | OpenAI | Orta zorluk (varsayılan) | `OPENAI_API_KEY` |
| `anthropic/claude-opus-4-6` | Anthropic | Yüksek zorluk görevler | `ANTHROPIC_API_KEY` |
| `google/gemini-3.1-pro-preview` | Google | Düşük zorluk / failover | `GOOGLE_API_KEY` |

### Akıllı Model Yönlendirme (Model Router)

ClawOS, gelen mesajın **zorluk puanını** otomatik hesaplar ve uygun modele yönlendirir:

| Zorluk Puanı | Seviye | Model |
|-------------|--------|-------|
| ≥ 0.75 | 🔴 Yüksek | `anthropic/claude-opus-4-6` |
| 0.40 – 0.74 | 🟡 Orta | `openai/gpt-5.2-2025-12-11` |
| < 0.40 | 🟢 Düşük | `google/gemini-3.1-pro-preview` |

### Failover Zinciri

Bir model yanıt vermezse otomatik olarak bir sonrakine geçilir:

```
openai/gpt-5.2-2025-12-11
        ↓ (başarısız olursa)
anthropic/claude-opus-4-6
        ↓ (başarısız olursa)
google/gemini-3.1-pro-preview
```

### API Anahtarı Ayarlama

```bash
# .env dosyasına ekleyin:
OPENAI_API_KEY=sk-your-openai-key
ANTHROPIC_API_KEY=sk-ant-your-key
GOOGLE_API_KEY=AIza-your-google-key
```

### Özel Model Yapılandırması

Ajan bazında model değiştirmek için Agents sayfasındaki model açılır listesini kullanın veya API ile:

```bash
curl -X PATCH http://localhost:18789/api/v1/agents/<agent-id> \
  -H "Authorization: Bearer <jwt>" \
  -H "X-CSRF-Token: change-me" \
  -H "Content-Type: application/json" \
  -d '{"model": "anthropic/claude-opus-4-6"}'
```

---

## 19. Docker ile Dağıtım

### Geliştirme Ortamı

```bash
docker compose -f configs/docker-compose.yml up -d
```

### Production

```bash
# 1. Ortam değişkenlerini ayarlayın
cp configs/.env.example .env
# JWT_SECRET, CSRF_SECRET, VAULT_MASTER_KEY doldurun

# 2. Production compose ile başlatın
docker compose --env-file .env \
  -f configs/docker-compose.prod.yml up -d --build
```

### Kubernetes (Helm)

```bash
helm upgrade --install clawos ./charts/clawos \
  --namespace clawos \
  --create-namespace \
  --set config.jwtSecret=<secret> \
  --set config.csrfSecret=<secret> \
  --set config.vaultMasterKey=<secret>
```

### Air-gapped (Kapalı Ağ) Kurulum

İnternet erişimi olmayan ortamlar için:

```bash
# 1. Bundle oluşturun (internet olan makinede)
pnpm onprem:bundle

# 2. Kapalı ağda çalıştırın
docker compose \
  --env-file configs/onprem/.env.airgap.example \
  -f configs/onprem/docker-compose.airgap.yml up -d
```

---

## 20. Sorun Giderme (Troubleshooting)

### Gateway Bağlantı Hatası

**Belirti:** Dashboard "Gateway Unreachable" gösteriyor

```bash
# Gateway durumunu kontrol edin
curl http://localhost:18789/api/v1/health

# Gateway loglarını inceleyin
pnpm --filter @clawos/gateway dev
```

### JWT Token Hatası

**Belirti:** `401 Unauthorized` veya `GATEWAY_JWT_SECRET not configured`

```bash
# packages/web/.env.local dosyası oluşturun
GATEWAY_JWT_SECRET=change-me
```

> ⚠️ Production'da güçlü bir secret kullanın. `change-me` yalnızca geliştirme içindir.

### better-sqlite3 Native Binding

**Belirti:** `Cannot find module 'better-sqlite3'`

```bash
pnpm approve-builds
pnpm install
```

### Port Çakışması

**Belirti:** `EADDRINUSE` hatası

```bash
# 18789 portunu kullanan işlemi bulun ve durdurun
# Windows:
netstat -ano | findstr 18789
taskkill /PID <pid> /F

# macOS/Linux:
lsof -ti:18789 | xargs kill -9
```

### Tüm Testlerin Çalıştırılması

Sistemi doğrulamak için:

```bash
pnpm test              # 33 turbo task (tüm testler)
pnpm build             # TypeScript derleme kontrolü
pnpm lint              # ESLint kontrolü
pnpm typecheck         # Tip kontrolü
```

---

<p align="center">
  <sub>ClawOS — AI ajanlarınız güvende. 🛡️</sub>
</p>
