'use client';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAllTeamOptions } from '@/hooks/queries/teams';
import { PERSONAL_TEAM_FILTER } from '@/lib/scope';

const ANY = 'any';

/**
 * The "All teams" scope's filter: every owner, personal (user-owned) items, or one team.
 * `value` undefined means every owner.
 */
export function TeamFilter({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (teamId: string | undefined) => void;
}) {
  const { data } = useAllTeamOptions();
  const teams = data?.data ?? [];

  return (
    <Select value={value ?? ANY} onValueChange={next => onChange(next === ANY ? undefined : next)}>
      <SelectTrigger className="w-52" aria-label="Filter by team">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value={ANY}>All teams</SelectItem>
          <SelectItem value={PERSONAL_TEAM_FILTER}>Personal (no team)</SelectItem>
        </SelectGroup>
        {teams.length > 0 && (
          <>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>Teams</SelectLabel>
              {teams.map(team => (
                <SelectItem key={team.id} value={team.id}>
                  {team.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </>
        )}
      </SelectContent>
    </Select>
  );
}

/** Who an item belongs to in the "All teams" scope: its team, or the user who owns it. */
export function ownerLabel(item: {
  team?: { name: string } | null;
  user?: { username: string | null } | null;
}) {
  if (item.team) return item.team.name;
  return item.user?.username ? `${item.user.username} (personal)` : 'Personal';
}
