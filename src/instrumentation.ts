export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Self monitoring's OpenTelemetry first, before anything loads http or pg. It records and
    // sends nothing until the admin switch is on (Administration → Settings).
    // A failure here must never stop the app from starting.
    try {
      const { registerSelfTelemetry } = await import('@/lib/monitoring/self-telemetry');
      registerSelfTelemetry();
    } catch (error) {
      const { log } = await import('@/lib/logger');
      log.error('self_monitoring.start_failed', { error });
    }

    const { log } = await import('@/lib/logger');
    log.info('app.start', {
      version: process.env.APP_VERSION,
      node: process.version,
      logDir: process.env.LOG_DIR ?? null,
      email: !!process.env.SMTP_URL,
      sso: !!process.env.OIDC_DISCOVERY_URL,
      retention: process.env.DATA_RETENTION_DAYS ?? null,
      sharedRateLimits: process.env.RATE_LIMIT_STORE === 'postgres',
    });

    // Settings that make a deployment unsafe or broken, shouted about at every start.
    if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
      log.error('config.auth_secret', {
        message:
          'BETTER_AUTH_SECRET is missing or shorter than 32 characters. Generate one with: npx auth secret',
      });
    }
    if (
      process.env.NODE_ENV === 'production' &&
      !process.env.BETTER_AUTH_URL?.startsWith('https://')
    ) {
      log.warn('config.auth_url', {
        message:
          'BETTER_AUTH_URL is not an https:// address; sign-in cookies need HTTPS in production.',
        value: process.env.BETTER_AUTH_URL ?? null,
      });
    }

    const { ensureAdminUser } = await import('@/lib/setup');

    try {
      await ensureAdminUser();
    } catch (error) {
      // Don't block startup (e.g. database not migrated yet); log and carry on.
      log.error('setup.admin_check_failed', { error });
    }

    // Deletes old replay/heatmap/error data, only when a retention period is configured.
    const { startRetentionSchedule } = await import('@/lib/retention');
    startRetentionSchedule();

    // System monitoring: hourly rollups every 5 minutes, retention hourly.
    const { startMonitoringSchedule } = await import('@/lib/monitoring/schedule');
    startMonitoringSchedule();

    // Error spike and traffic drop alerts, every 5 minutes.
    const { startAlertSchedule } = await import('@/lib/alerts');
    startAlertSchedule();

    // Weekly and monthly email reports (checked hourly; only when email is set up).
    const { startEmailReportSchedule } = await import('@/lib/email-reports');
    startEmailReportSchedule();

    // Scheduled PDF reports per website, to nominated addresses (checked every 10 minutes).
    const { startReportScheduleRunner } = await import('@/lib/report-schedules');
    startReportScheduleRunner();

    // Traffic counters (accepted, dropped and why, server errors), logged every 5 minutes.
    const { startStatsSchedule } = await import('@/lib/metrics');
    startStatsSchedule();
  }
}

/** Server errors Next.js caught (pages, route handlers, server actions): logged with the route. */
export async function onRequestError(
  error: unknown,
  request: { path: string; method: string },
  context: { routerKind: string; routePath: string; routeType: string; renderSource?: string },
) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const [{ log }, { count }] = await Promise.all([import('@/lib/logger'), import('@/lib/metrics')]);

  count('http.server_error');
  log.error('request.error', {
    method: request.method,
    // The path without the query string, which can carry tokens.
    path: request.path.split('?')[0],
    route: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
    error,
  });
}
