import { z } from 'zod';
import { getQueryFilters, parseRequest } from '@/lib/request';
import { json, unauthorized } from '@/lib/response';
import { pagingParams, searchParams, sortingParams } from '@/lib/schema';
import { PERSONAL_TEAM_FILTER } from '@/lib/scope';
import { canViewAllTeams } from '@/permissions';
import { getAllBoards } from '@/queries/prisma';

/** Every board, personal and every team's (admins only): the "All teams" scope. */
export async function GET(request: Request) {
  const schema = z.object({
    ...pagingParams,
    ...searchParams,
    ...sortingParams,
    teamId: z.uuid().or(z.literal(PERSONAL_TEAM_FILTER)).optional(),
  });

  const { auth, query, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  if (!(await canViewAllTeams(auth))) {
    return unauthorized();
  }

  const { teamId, ...rest } = query;
  const filters = await getQueryFilters(rest);

  return json(await getAllBoards(filters, teamId));
}
