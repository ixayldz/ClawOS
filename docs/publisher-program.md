# Publisher Programı

Bu belge, Faz 4 Ecosystem kapsamında skill yayıncılarının onboarding ve yayın akışını tanımlar.

## Zorunlu Gereksinimler

1. Publisher profili oluşturulmalı (`/api/v1/marketplace/publishers/me`).
2. KYC doğrulaması tamamlanmalı (`/api/v1/publishers/kyc/session` + webhook).
3. GPG public key yüklenmeli (`/api/v1/marketplace/publishers/me/keys`).
4. Skill sürümü imzalı ve güvenlik taramasından geçmiş olmalı.

## Yayın Akışı (Strict Gate)

1. Skill paketi oluştur.
2. Skill sürümü oluştur ve taramayı tetikle.
3. Tarama sonucu `passed` olana kadar publish engellenir.
4. KYC `verified` değilse publish engellenir.
5. İmza doğrulanmadıysa publish engellenir.
6. Tüm kapılar geçildiğinde sürüm `published` olur.

## Güven Skoru

Güven skoru 1-5 aralığında hesaplanır:

- Belgeleme kalitesi: %20
- Risk profili: %30
- Sürdürülebilirlik: %20
- Topluluk sinyali: %15
- Otomatik tarama: %15

## Olay Müdahalesi

Anomali veya güvenlik ihlali tespitinde:

1. Skill otomatik takedown edilebilir.
2. Audit ve admin stream event üretilir.
3. Publisher düzeltme yapıp yeni sürüm yayınlar.

