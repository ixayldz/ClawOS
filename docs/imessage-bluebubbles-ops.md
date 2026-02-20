# iMessage (BlueBubbles) Operasyon Rehberi

## Topoloji

- Gateway bridge modunda çalışır.
- BlueBubbles macOS host üzerinde ayrı çalışır.
- Gateway webhook endpoint: `/hooks/bluebubbles`

## Güvenlik

- Webhook çağrılarında `x-bluebubbles-secret` zorunlu.
- Secret değeri `BLUEBUBBLES_WEBHOOK_SECRET` ile yönetilir.

## Örnek Webhook Çağrısı

```bash
curl -X POST http://localhost:18789/hooks/bluebubbles \
  -H "content-type: application/json" \
  -H "x-bluebubbles-secret: change-me" \
  -d '{
    "event": "message",
    "message": {
      "id": "BB-1",
      "text": "hello",
      "senderId": "user-1",
      "chatId": "chat-1"
    }
  }'
```

## Beklenen Davranış

- Geçerli secret + payload ile `202 accepted`.
- Olay admin stream üzerinde `channel.imessage_event` olarak yayınlanır.

