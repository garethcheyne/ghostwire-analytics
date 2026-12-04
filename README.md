# Ghostwire Analytics

Self-hosted, privacy-first web analytics, part of the Ghostwire suite. Cookie-free visitor
tracking, events, funnels, journeys, retention, heatmaps and session replay, on your own
PostgreSQL. It is also the suite's system monitoring backend: the other Ghostwire apps send it
OpenTelemetry metrics and traces, and it shows how each stack is running.

Built with Next.js 16, shadcn/ui, Prisma 7 and Better Auth. Based on
[Umami](https://github.com/umami-software/umami) (MIT).

## Install on your server

On a Linux server with Docker (Compose v2), git, curl and openssl, clone the repository and run its
installer from the clone:

```bash
git clone https://github.com/garethcheyne/ghostwire-analytics.git /opt/ghostwire-analytics
cd /opt/ghostwire-analytics
sudo ./installGhostwireAnalytics.sh
```

Or in one go (it clones into `/opt/ghostwire-analytics`, or `GW_DIR`, then runs the same installer):

```bash
curl -fsSL https://raw.githubusercontent.com/garethcheyne/ghostwire-analytics/main/installGhostwireAnalytics.sh | sudo bash
```

It checks the server, asks for the address people will open, the first admin, and whether to keep
daily backups, suggests ports that are free, makes `.env` from `.env.example` with random secrets
(readable only by its owner), builds and starts everything, waits until it is healthy, checks the
app made the admin account, and prints where to sign in. A random admin password is shown once, at
the end, and nowhere else. The log of the run goes in `backups/`. `--check` says what it would do
without changing anything; `--settings-only` writes `.env` and stops so you can edit it first; a run
that stops part way carries on when you run it again. For automated installs give the answers as
`GW_*` variables and add `--yes` (they're listed at the top of
[`installGhostwireAnalytics.sh`](installGhostwireAnalytics.sh)). Then put your domain behind HTTPS
(ghostwire-proxy or any reverse proxy) pointing at the port it chose.

It installs once: on a server that already runs it, it stops and points you at the upgrade
([Upgrading](#upgrading)). `scripts/install.sh` still works (it forwards to the installer), for the
one-liner published before.

### Uninstall

From the install folder:

```bash
sudo scripts/uninstall.sh
```

It removes everything the install created: the containers, the database and log volumes (all
analytics data), the images, backups, logs, reports and the `.env`. It offers to save a last
database backup outside the install first, asks you to type DELETE, and at the end asks whether
to delete the code too. Piped from curl
(`curl -fsSL https://raw.githubusercontent.com/garethcheyne/ghostwire-analytics/main/scripts/uninstall.sh | sudo bash`)
it removes `/opt/ghostwire-analytics`, or the folder in `GW_DIR`.

### Run with Docker by hand

```bash
cp .env.example .env              # set POSTGRES_PASSWORD and BETTER_AUTH_SECRET (npx auth secret)
docker compose up -d --build
```

Open http://localhost:8770 and sign in as `admin` / `ghostwire` (or `ADMIN_PASSWORD` if set).
Change the password straight away.

### Beta deployment checklist

1. In `.env`: a real `BETTER_AUTH_SECRET` (`npx auth secret`), `BETTER_AUTH_URL` set to the public
   `https://` address, `ADMIN_PASSWORD` set before the first start, and a strong `POSTGRES_PASSWORD`.
2. `docker compose --profile backup up -d --build` (the app, the database and daily backups).
3. A proxy host in ghostwire-proxy pointing at port 8770, with TLS.
4. An uptime check on `https://<your host>/api/health` (200 when the app and database are up, 503
   when the database isn't).
5. Sign in, change the admin password, turn on two-factor, then add your sites.

### Upgrading

Every Ghostwire app has an upgrade script at its root with the same options and steps. Run it on the
server, from the install folder:

```bash
./upgradeGhostwireAnalytics.sh             # upgrade to the latest version (asks first)
./upgradeGhostwireAnalytics.sh --check     # say what an upgrade would do; changes nothing
./upgradeGhostwireAnalytics.sh --rollback  # go back to what ran before the last upgrade
./upgradeGhostwireAnalytics.sh --yes       # don't ask (cron); add a tag or commit to go to that version
```

`scripts/upgrade.sh` still works: it forwards to `upgradeGhostwireAnalytics.sh`, for servers and cron
jobs that call the old path.

It checks the server and `.env`, shows what changes, backs up the database and `.env`, keeps the running
image for `--rollback`, updates the code, rebuilds and restarts the app (it applies migrations as it starts), then checks that the containers are healthy, `/api/health` answers and every migration is applied.
Backups, a log of each run and what `--rollback` needs are kept in `backups/`. A rollback doesn't undo
database migrations (they only add); the backup is there if you need it.

`BACKUPS=true` in `.env` also keeps the daily backup service running. With `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID` and `TELEGRAM_NOTIFICATIONS_ENABLED=true` in `.env`, each upgrade is reported to
Telegram.

### Logs

The app logs JSON lines, to `docker logs` and to daily files in the `app-logs` volume
(`/app/logs/app-YYYY-MM-DD.log`, kept `LOG_RETENTION_DAYS`, default 30). The files outlive
rebuilds and restarts.

```bash
docker compose logs -f app                                          # live
docker compose exec app sh -c 'tail -n 100 /app/logs/app-$(date +%F).log'
docker compose exec app sh -c 'grep -h "\"level\":\"error\"" /app/logs/*.log'   # every error
docker compose exec app sh -c 'grep -h "\"event\":\"stats\"" /app/logs/*.log'   # traffic
docker compose cp app:/app/logs ./logs                              # copy them out
```

Every 5 minutes there's a `stats` line with what the app took in and what it dropped and why
(`send.accepted.event`, `send.dropped.bot`, `send.dropped.rate_limited`, `errors.accepted.browser`,
`alerts.sent`, `http.server_error`...). Server errors are logged with their route and stack
(`api.server_error`, `request.error`), and background jobs log what they did (`alert.delivery`,
`email_report.sent`, `retention.removed`). Settings that break a deployment are logged at every
start (`config.auth_secret`, `config.auth_url`). `LOG_LEVEL=debug` adds more detail.

### In production

- **HTTPS**: put it behind [ghostwire-proxy](../ghostwire-proxy) (or any reverse proxy) with a
  proxy host pointing at port 8770, and set `BETTER_AUTH_URL` to the public `https://` address.
  The proxy's `X-Real-IP` / `X-Forwarded-For` headers are what give visitors their location; set
  `CLIENT_IP_HEADER=x-real-ip` so only the proxy's header counts (otherwise a visitor can send
  their own `True-Client-IP` and change their location and per-IP rate limit).
- **Track your sites** with the snippet from each website's settings, or with the client
  libraries in [`packages/`](packages) (`@ghostwire/react`, `@ghostwire/node`, Python
  `ghostwire-analytics`). Next.js sites can serve the tracker from their own domain with
  `withGhostwire` so ad blockers don't drop it. Sites behind ghostwire-proxy can get the tracker
  without code changes: paste the snippet from **Settings → Tracking code → Add it through
  ghostwire-proxy** into the proxy host's Advanced config.
- **Email** (optional): an administrator adds a [Resend](https://resend.com) API key and sender
  address in **Administration → Settings → Email** (the key is stored encrypted with the app
  secret, so changing `APP_SECRET`/`BETTER_AUTH_SECRET` means entering it again) and checks it
  with **Send test email**. That turns on email alert channels, the weekly or monthly reports
  people choose under Settings → Notifications, and **scheduled PDF reports**: in a website's
  **Settings → Scheduled reports**, its owners (and admins) email the traffic report every Monday
  or on the 1st, at a chosen hour and time zone, to any addresses. `APP_URL` sets the links in
  emails. `SMTP_URL` and `SMTP_FROM` still work as a fallback while no Resend key is saved.
- **App and push notifications**: on https, Ghostwire Analytics installs as an app (Install app
  in Chrome, Edge and Android; Share → Add to Home Screen on iPhone and iPad). Under **Settings →
  Notifications → This device**, turn on notifications on each phone or computer; that adds a
  "My devices" push channel to pick in each website's alert settings. A team push channel reaches
  every member's devices. Nothing to configure: the keys are generated on first use.
- **Single sign-on** (optional): `OIDC_DISCOVERY_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and
  `OIDC_NAME` add a "Sign in with …" button for any OpenID Connect provider (Authentik, Keycloak,
  Entra ID). Existing users sign in when the provider's verified email matches theirs;
  `OIDC_AUTO_CREATE=true` also creates accounts for new people.
- **Backups**: `docker compose --profile backup up -d` writes a daily `pg_dump` to `./backups`
  and keeps `BACKUP_KEEP_DAYS` (default 14). Restore one into the running database with
  `docker compose exec -T db pg_restore -U ghostwire -d ghostwire_analytics --clean < backups/<file>.dump`.
- **Retention**: each website keeps session replays, heatmap events and error reports for its own
  number of days (Website settings › Data, default 14; Administration › Settings applies days to
  every site at once). Older data is deleted every hour. Saved replays are kept, and traffic (page
  views, events, visitors) is never deleted. The old `DATA_RETENTION_DAYS` / `REPLAY_` / `HEATMAP_`
  / `ERROR_RETENTION_DAYS` variables are ignored (a warning is logged when one is set).
- **Rate limits**: tracking calls are capped per visitor IP (600 a minute, replays 240) and error
  reports per website (600 a minute). Counters are in memory; with more than one app container,
  set `RATE_LIMIT_STORE=postgres` so they're shared.
- **At scale**: the reports query raw events with Umami's indexes. At around 200,000 events a
  30-day overview takes about 50 ms. Past tens of millions of events, look at partitioning
  `website_event` by month and a retention policy for old events before adding hardware.

## System monitoring

Every Ghostwire app can report its whole stack here (the spec is
`ghostwire-suite/docs/analytics-reporting.md`): requests, latency and errors per endpoint,
traces, database and outside calls, background jobs and workers, containers and the host, and
whether each service is up. Each website gets a **System** section (Overview, Endpoints,
Traces, Dependencies, Jobs and workers, Infrastructure).

- **Receiving**: standard OTLP/HTTP at `POST /v1/metrics` and `POST /v1/traces` (under
  `BASE_PATH` if set), protobuf or JSON, optionally gzip, with the website's ingest key:
  `Authorization: Bearer gwe_…` (Settings → the site → Errors / Ingest; the same key as server
  error reports). Any OpenTelemetry SDK or Collector works: give its OTLP/HTTP exporter this
  app's URL as the endpoint and the header. Limits: 10 MB per request (40 MB decompressed),
  1200 requests a minute per site, bounded attributes; refusals come back as an OTLP
  `partial_success`.
- **What to send**: resource attributes `service.name`, `service.namespace` (the app),
  `service.version`, `deployment.environment(.name)`. Requests come from the
  `http.server.request.duration` histogram (`http.route`, `http.request.method`,
  `http.response.status_code`); outside calls from client spans and the client duration
  metrics; jobs from `ghostwire.job.duration`, `ghostwire.job.runs` (`job`, `outcome`) and
  `ghostwire.heartbeat`; containers and the host from the Collector's `docker_stats` and
  `host_metrics` receivers. Exceptions recorded on spans are filed under Errors (when error
  reports are on for the site), linked to their trace.
- **Up or down**: a service is down when it misses three of its usual metric exports (at least
  two minutes), or when its heartbeat stops.
- **Alerts**: Settings → Alerts → System monitoring: slow responses (p95), server errors, a
  service down, failing jobs, high CPU or memory, through the usual notification channels.
- **Retention** per site (Settings → Data): spans 7 days, per-minute metrics 30 days, hourly
  metrics 396 days (about 13 months) by default.
- **Self monitoring**: Administration → Settings → Self monitoring makes this instance monitor
  itself (its requests, Prisma queries and outbound calls) into its own site, created the first
  time. No URL or key: the data goes straight to the ingest code. `OTEL_SDK_DISABLED=true`
  keeps the OpenTelemetry SDK from starting at all.
- **AI agents**: the MCP tools `ghostwire_get_services_status`, `ghostwire_get_endpoint_stats`
  and `ghostwire_get_slow_traces` read it.

## Develop

```bash
docker compose up -d db           # PostgreSQL on localhost:5436
cp .env.example .env.local        # set BETTER_AUTH_SECRET
pnpm install
pnpm db:migrate
pnpm dev                          # http://localhost:3000
```

See [AGENTS.md](AGENTS.md) for architecture and conventions, and [PLAN.md](PLAN.md) for the roadmap.

## License

MIT. Includes code derived from Umami, Copyright (c) 2022 Umami Software, Inc. See [LICENSE](LICENSE).
