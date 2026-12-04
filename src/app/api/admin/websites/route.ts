import { z } from 'zod';
import { ROLES } from '@/lib/constants';
import { parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { pagingParams, searchParams, sortingParams } from '@/lib/schema';
import { PERSONAL_TEAM_FILTER } from '@/lib/scope';
import { canViewAllWebsites } from '@/permissions';
import { getAllWebsites } from '@/queries/prisma/website';

/** Every website (admins only): Administration → Websites and the "All teams" scope. */
export async function GET(request: Request) {
  const schema = z.object({
    ...pagingParams,
    ...searchParams,
    ...sortingParams,
    // One team's websites, or user-owned ones with "personal".
    teamId: z.uuid().or(z.literal(PERSONAL_TEAM_FILTER)).optional(),
  });

  const { auth, query, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  if (!(await canViewAllWebsites(auth))) {
    return unauthorized();
  }

  const { teamId, ...filters } = query;

  const websites = await getAllWebsites(filters, {
    teamId,
    include: {
      user: {
        select: {
          username: true,
          id: true,
        },
      },
      team: {
        include: {
          members: {
            where: {
              role: ROLES.teamOwner,
            },
          },
        },
      },
    },
  });

  return json(websites);
}
