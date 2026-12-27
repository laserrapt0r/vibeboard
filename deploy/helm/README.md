# vibeboard Helm chart

Installs vibeboard with PostgreSQL and ClamAV; Gotenberg, Kerberos and external services are optional. The chart passes
`helm lint` and schema validation against Kubernetes 1.33, but it hasn't been installed on a live cluster yet, so try it in a
test namespace first.

## Before you start

- **One replica only.** Live board state, rate limits and sign-in tickets are kept in the memory of one process, so the chart
  has no replica setting and rejects `replicaCount` above 1. Updates use `Recreate`: expect a short interruption; clients reconnect.
- **No published image.** Build vibeboard and push it to your registry.
- **Resources.** ClamAV needs about 1.5 GB of memory. Set `clamav.enabled=false` on small clusters; uploads then stay blocked until
  an administrator allows them.

## Install

```bash
docker build -t registry.example.org/vibeboard:4.56.11 .
docker push registry.example.org/vibeboard:4.56.11

kubectl create namespace vibeboard
kubectl -n vibeboard create secret generic vibeboard-secrets \
  --from-literal=postgres-password="$(openssl rand -base64 32)" \
  --from-literal=admin-email=admin@example.org \
  --from-literal=admin-password="$(openssl rand -base64 24)" \
  --from-literal=credentials-key="$(openssl rand -hex 32)"  # encrypts credentials for other services

helm install board deploy/helm/vibeboard -n vibeboard --wait --timeout 15m \
  --set image.repository=registry.example.org/vibeboard \
  --set publicUrl=https://board.example.org \
  --set auth.existingSecret=vibeboard-secrets \
  --set ingress.enabled=true --set ingress.host=board.example.org

helm test board -n vibeboard
```

TLS needs the Secret named in `ingress.tls.secretName`, for example from cert-manager. `--wait` matters for `helm test`: the
test fails while the app is still starting, and the first ClamAV start takes several minutes.

Without `auth.existingSecret`, the chart creates a Secret with a random database password. It survives upgrades and
`helm uninstall`, as the database volume does. Remove the Secret and the volume together, or neither. GitOps tools such as Argo CD
render templates without cluster access and would create a new password each time, so use `auth.existingSecret` there. An external
database always needs `auth.postgresPassword` or `auth.existingSecret`.

## Common settings

| Value | Purpose |
|---|---|
| `publicUrl` | Required. Public address without a trailing slash |
| `image.repository`, `image.tag`, `image.digest` | Your image; a digest takes precedence |
| `trustProxy` | Proxies in front of the app, default 1 |
| `auth.existingSecret` | Secret with `postgres-password`, optionally `admin-email`, `admin-password`, `credentials-key` |
| `ingress.*` or `httpRoute.*` | Access from outside |
| `postgres.enabled=false`, `postgres.external.host` | Your own PostgreSQL |
| `clamav.enabled=false`, `clamav.external.host` | No scanner, or your own |
| `gotenberg.enabled=true` | Review Office files on the board |
| `kerberos.enabled=true`, `kerberos.keytabSecret`, `kerberos.configMap` | Kerberos single sign-on |
| `networkPolicy.enabled` | Only the app reaches database, scanner and converter; the converter has no way out, the scanner only to its signatures |
| `networkPolicy.appFrom` | Restrict who may connect to the app, for example to your ingress controller |
| `networkPolicy.clamavPorts` | Ports the scanner may use to fetch signatures (80 and 443); add your proxy's port if it needs one |

All settings are described in `values.yaml`.

## Ingress

Live updates use Server-Sent Events, so the proxy must not buffer responses and must keep idle connections open. Traefik needs no
changes. For ingress-nginx:

```yaml
ingress:
  className: nginx
  annotations:
    nginx.ingress.kubernetes.io/proxy-buffering: "off"
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-body-size: "100m" # walkthroughs with camera picture take up to 88 MB
    nginx.ingress.kubernetes.io/proxy-buffer-size: "64k"
```

The namespace isn't part of the chart. To enforce Pod Security Standards, label it `baseline`: ClamAV's image starts as root.

## Upgrades and removal

`helm upgrade` restarts the app if the version, its configuration or `auth.credentialsKey` changed, and migrations run automatically.
After changing a Secret of your own (`auth.existingSecret`) or `auth.postgresPassword` of an external database, restart the app yourself: `kubectl -n vibeboard rollout restart deployment`. `postgres.size` and `postgres.storageClass` can't be changed
afterwards. `helm rollback` to an older app version fails at startup, because the database is already newer: restore the backup
written before the upgrade instead. `helm uninstall` removes the app but keeps the Secret, the database volume and the backup volume,
so delete those yourself if you really want to. Schedule regular database backups: the dump written before an
upgrade doesn't replace them.

### Restore a backup

Restoring replaces everything in the database, so back up the current state first if it still matters. Backups written before an
upgrade are on the backup volume; copy others there while the app is running:

```bash
kubectl -n vibeboard exec deploy/board-vibeboard -- ls /backups
kubectl -n vibeboard cp backup.sql <pod>:/backups/backup.sql          # only for a backup from elsewhere

# Stops the app and restores the file
helm upgrade board deploy/helm/vibeboard -n vibeboard --reuse-values --set restore.file=backup.sql
kubectl -n vibeboard get jobs                                         # board-vibeboard-restore-…, complete or failed
kubectl -n vibeboard logs job/<job>                                   # says whether it worked and why not

# Starts the app again. To return to an older version, use its chart and image here.
helm upgrade board deploy/helm/vibeboard -n vibeboard --reuse-values --set restore.file=
```

Afterwards everybody signs in again. Everything else is as it was at the time of the backup: check accounts disabled, passwords and roles changed, and
shares, access tokens and guest links revoked since then.

Both `pg_dump` formats work (custom and plain SQL). Everything happens in one transaction: if the file is incomplete or a step
fails, the database stays as it was. The database volume needs room for the old and the new state at the same time. Don't use
`helm rollback` to return to the revision that restored: the Job refuses to run again after one hour, but not before. Keep `credentials-key` with your backups: without it, stored passwords for other services
can't be read.

Don't change the major version of `postgres.image.tag` on an existing database: PostgreSQL can't read a data directory of an older
major version.
