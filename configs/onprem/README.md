# On-Prem Air-Gapped Install Kit

## 1) Offline Image Preparation

1. Build or mirror images in a connected environment.
2. Push images to your internal registry:
   - `registry.local/clawos/gateway:<tag>`
   - `registry.local/clawos/web:<tag>`
3. Transfer images to the air-gapped network (registry sync or signed tar archive).

## 2) Runtime Prerequisites

- Docker Engine or compatible runtime
- gVisor `runsc` installed on each node
- Internal PostgreSQL
- Internal HashiCorp Vault

## 3) Deployment Steps

1. Copy `docker-compose.airgap.yml` and `.env.airgap.example` to target host.
2. Create `.env` from `.env.airgap.example` and set real values.
3. Run:
   - `docker compose --env-file .env -f docker-compose.airgap.yml up -d`
4. Validate:
   - `curl http://localhost:18789/api/v1/health`

## 4) Security Notes

- Keep `SANDBOX_CONTAINER_FALLBACK_TO_PROCESS=false` for strict isolation.
- Rotate `VAULT_HASHICORP_TOKEN` and JWT/CSRF secrets before go-live.
- Tune `WORKER_POOL_*` env values based on expected concurrent load.
- Use signed images and verify checksums from bundle output.
