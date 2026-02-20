# Marketplace Güvenlik Modeli

## Güvenlik Katmanları

1. **Publisher doğrulama:** KYC zorunlu.
2. **Paket imzalama:** Publisher GPG key ile sürüm imzası.
3. **Otomatik tarama:** CVE + malware kontrolü.
4. **Runtime davranış analizi:** Şüpheli olay takibi.
5. **Otomatik geri çekme:** Kritik anomali durumunda skill devre dışı.

## Strict Gate Kuralları

Publish yalnızca aşağıdaki şartlar sağlanırsa yapılır:

- Publisher `verified`
- Signature `verified`
- Scan `passed`

Aksi durumda API `409` döner.

## Runtime Anomali Kuralları

Aşağıdaki örnekler anomali üretir:

- `permission.denied`
- `unknown-domain:*`
- `exfiltration`
- `rce`

Kritik şiddet veya tekrar eden yüksek şiddet olaylarında otomatik takedown tetiklenir.

