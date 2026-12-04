import { audit } from '@/lib/audit';
import prisma from '@/lib/prisma';
import { parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { z } from 'zod';
import { dataRetentionFields } from '@/app/api/websites/request-schema';

const TABLES = { replays: 'session_replay', heatmaps: 'heatmap_event', errors: 'error_event' } as const;

/**
 * Data retention across every website, for administrators: GET returns the storage the raw tables
 * use (whole tables, all sites: Postgres has no cheap per-site size) and the number of websites;
 * POST sets the same days on every website.
 */
export async function GET(request: Request) {
  const { auth, error } = await parseRequest(request);

  if (error) {
    return error();
  }

  if (!auth.user?.isAdmin) {
    return unauthorized();
  }

  const client = prisma.client;
  const [sizes, websites] = await Promise.all([
    client.$queryRawUnsafe<{ replays: bigint; heatmaps: bigint; errors: bigint }[]>(
      `select ${Object.entries(TABLES)
        .map(([key, table]) => `pg_total_relation_size('${table}') as ${key}`)
        .join(', ')}`,
    ),
    client.website.count(),
  ]);
  const size = sizes[0];

  return json({
    websites,
    bytes: {
      replays: Number(size?.replays ?? 0),
      heatmaps: Number(size?.heatmaps ?? 0),
      errors: Number(size?.errors ?? 0),
    },
  });
}

export async function POST(request: Request) {
  const { auth, body, error } = await parseRequest(
    request,
    z
      .object(dataRetentionFields)
      .refine(
        value => value.replayDays !== undefined || value.heatmapDays !== undefined || value.errorDays !== undefined,
        { message: 'Nothing to change.' },
      ),
  );

  if (error) {
    return error();
  }

  if (!auth.user?.isAdmin) {
    return unauthorized();
  }

  const data = {
    replayDays: body.replayDays,
    heatmapDays: body.heatmapDays,
    errorDays: body.errorDays,
  };
  const { count } = await prisma.client.website.updateMany({ data });

  await audit(request, auth, {
    action: 'admin.retention.apply',
    targetType: 'website',
    details: { ...data, websites: count },
  });

  return json({ ...data, websites: count });
}
