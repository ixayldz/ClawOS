# Skill Manifest Spesifikasyonu

## Manifest Şeması

```json
{
  "name": "invoice-ops",
  "version": "1.0.0",
  "description": "Invoice processing skill",
  "permissions": {
    "tools": ["http.get", "notes.echo"],
    "domains": ["api.internal.local"],
    "paths": ["/workspace/docs"],
    "maxTimeoutMs": 15000
  },
  "entrypoint": "dist/index.js"
}
```

## Alanlar

- `name`: Skill adı, zorunlu.
- `version`: Semver sürümü, zorunlu.
- `description`: Açıklama, önerilir.
- `permissions.tools`: Zorunlu araç izin listesi.
- `permissions.domains`: Opsiyonel domain allow-list.
- `permissions.paths`: Opsiyonel dosya yolu allow-list.
- `permissions.maxTimeoutMs`: Opsiyonel üst timeout limiti.
- `entrypoint`: Paket giriş noktası.

## İmza ve Tarama

1. Manifest ile birlikte sürüm paketi imzalanır (`gpg:*`).
2. CVE ve malware taraması otomatik çalışır.
3. Tarama sonucu `failed` ise publish engellenir.

