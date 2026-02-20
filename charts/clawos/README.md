# ClawOS Helm Chart

Install:

```bash
helm upgrade --install clawos ./charts/clawos \
  --namespace clawos \
  --create-namespace
```

Render templates:

```bash
helm template clawos ./charts/clawos
```

Validate:

```bash
helm lint ./charts/clawos
```

Key values:

- `replicaCount.gateway`, `replicaCount.web`
- `resources.gateway`, `resources.web`
- `database.type`, `database.host`, `database.url`
- `vault.type`, `vault.address`
- `autoscaling.gateway.*`, `autoscaling.web.*`
- `ingress.enabled`, `ingress.hosts.*`
