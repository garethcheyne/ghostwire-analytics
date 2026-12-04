import { z } from 'zod';
import { DOMAIN_REGEX } from '@/lib/constants';
import { pagingParams, searchParams, sortingParams } from '@/lib/schema';

/** Days to keep raw replays, heatmap events and error events (src/lib/retention.ts). */
const retentionDays = z.number().int().min(1).max(3650);

export const dataRetentionFields = {
  replayDays: retentionDays.optional(),
  heatmapDays: retentionDays.optional(),
  errorDays: retentionDays.optional(),
};

export const replayConfigInputSchema = z
  .object({
    replayEnabled: z.boolean().optional(),
    heatmapEnabled: z.boolean().optional(),
    sampleRate: z.number().min(0).max(1).optional(),
    heatmapSampleRate: z.number().min(0).max(1).optional(),
    maskLevel: z.enum(['strict', 'moderate']).optional(),
    maxDuration: z.number().int().positive().optional(),
    blockSelector: z.string().max(1000).optional(),
    maskTextSelector: z.string().max(1000).optional(),
    hideMedia: z.boolean().optional(),
    excludePaths: z.array(z.string().max(200)).max(50).optional(),
  })
  .meta({ id: 'ReplayConfigInput' });

export const listWebsitesQuerySchema = z
  .object({
    ...pagingParams,
    ...searchParams,
    ...sortingParams,
    includeTeams: z.string().optional().meta({
      description: 'When present, include websites accessible through owned or managed teams.',
    }),
  })
  .meta({ id: 'ListWebsitesQuery' });

export const createWebsiteRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    domain: z.string().trim().regex(DOMAIN_REGEX).max(500),
    shareId: z.string().max(50).nullable().optional(),
    teamId: z.uuid().nullable().optional(),
    id: z.uuid().nullable().optional(),
  })
  .meta({ id: 'CreateWebsiteRequest' });

export const updateWebsiteRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    domain: z.string().trim().regex(DOMAIN_REGEX).max(500).optional(),
    shareId: z.string().max(50).nullable().optional(),
    replayConfig: replayConfigInputSchema.nullable().optional(),
    errorsEnabled: z.boolean().optional(),
    /** System monitoring retention, in days. */
    monitorSpanDays: z.number().int().min(1).max(3650).optional(),
    monitorMinuteDays: z.number().int().min(1).max(3650).optional(),
    monitorHourDays: z.number().int().min(1).max(3650).optional(),
    /** Data retention, in days: replays (saved ones are kept), heatmap events, error events. */
    ...dataRetentionFields,
  })
  .meta({ id: 'UpdateWebsiteRequest' });
