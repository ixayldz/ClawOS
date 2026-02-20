# Helm Chart Validation Report

Generated: 2026-02-20T15:43:11.378Z

Result: **PASS**

Structural checks: **12/12**

Helm CLI available: **no**

## Warnings
- Helm CLI not found. Helm lint/template commands were skipped.

## Structural Checks
- [x] exists charts/clawos/Chart.yaml
- [x] exists charts/clawos/values.yaml
- [x] exists charts/clawos/templates/_helpers.tpl
- [x] exists charts/clawos/templates/deployment-gateway.yaml
- [x] exists charts/clawos/templates/service-gateway.yaml
- [x] exists charts/clawos/templates/deployment-web.yaml
- [x] exists charts/clawos/templates/service-web.yaml
- [x] exists charts/clawos/templates/hpa-gateway.yaml
- [x] exists charts/clawos/templates/hpa-web.yaml
- [x] exists charts/clawos/templates/ingress.yaml
- [x] values.yaml contains replicaCount.gateway
- [x] values.yaml contains database.host

## Command Attempts
- `helm version --short` -> exit=1, durationMs=27
