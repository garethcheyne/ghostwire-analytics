'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
} from '@/components/ui/item';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useDeleteWebsite,
  useResetWebsite,
  useUpdateWebsite,
  useWebsite,
  websiteKeys,
} from '@/hooks/queries/websites';
import { api, type PageResult } from '@/lib/api-client';
import { useSession } from '@/lib/auth-client';
import { TEAM_ROLES } from '@/lib/auth-roles';
import { useCurrentWebsite } from '../website-context';

interface TeamWithMembers {
  id: string;
  name: string;
  members: { userId: string; role: string }[];
}

function TransferAction() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const website = useCurrentWebsite();
  const { data: session } = useSession();
  const userId = session?.user.id;
  const [teamId, setTeamId] = useState('');
  const isTeamWebsite = !!website.teamId;

  const { data: teams } = useQuery({
    queryKey: ['me', 'teams'],
    queryFn: () => api.get<PageResult<TeamWithMembers>>('/me/teams', { pageSize: 100 }),
    enabled: !isTeamWebsite,
  });

  // Teams you can move a website into: ones you own or manage.
  const targets = (teams?.data ?? []).filter(team =>
    team.members.some(
      member =>
        member.userId === userId &&
        [TEAM_ROLES.owner, TEAM_ROLES.manager].includes(member.role as 'owner' | 'manager'),
    ),
  );

  const transfer = useMutation({
    mutationFn: () =>
      api.post(`/websites/${website.id}/transfer`, isTeamWebsite ? { userId } : { teamId }),
    onSuccess: () => {
      toast.success(isTeamWebsite ? 'Moved to your websites' : 'Moved to the team');
      queryClient.invalidateQueries({ queryKey: websiteKeys.all });
      router.refresh();
    },
    onError: e => toast.error(e.message || 'Could not transfer the website.'),
  });

  return (
    <Item>
      <ItemContent>
        <ItemTitle>Transfer</ItemTitle>
        <ItemDescription>
          {isTeamWebsite
            ? 'Move this website out of the team and into your own websites.'
            : 'Move this website into a team you own or manage.'}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        {!isTeamWebsite && (
          <Select value={teamId} onValueChange={setTeamId} disabled={!targets.length}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder={targets.length ? 'Choose a team' : 'No teams'} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {targets.map(team => (
                  <SelectItem key={team.id} value={team.id}>
                    {team.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        <Button
          variant="outline"
          disabled={transfer.isPending || (!isTeamWebsite && !teamId)}
          onClick={() => transfer.mutate()}
        >
          Transfer
        </Button>
      </ItemActions>
    </Item>
  );
}

function ResetAction() {
  const website = useCurrentWebsite();
  const resetWebsite = useResetWebsite(website.id);

  return (
    <Item>
      <ItemContent>
        <ItemTitle>Reset data</ItemTitle>
        <ItemDescription>
          Delete all collected visits, events, replays and heatmaps. Settings and the tracking code
          stay the same.
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline">Reset</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset {website.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                All analytics data for this website will be permanently deleted.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() =>
                  resetWebsite.mutate(undefined, {
                    onSuccess: () => toast.success('Website data reset'),
                    onError: e => toast.error(e.message),
                  })
                }
              >
                Reset data
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </ItemActions>
    </Item>
  );
}

function DeleteAction() {
  const router = useRouter();
  const website = useCurrentWebsite();
  const deleteWebsite = useDeleteWebsite(website.id);
  const [confirmation, setConfirmation] = useState('');

  return (
    <Item>
      <ItemContent>
        <ItemTitle>Delete website</ItemTitle>
        <ItemDescription>Remove the website and all of its data.</ItemDescription>
      </ItemContent>
      <ItemActions>
        <AlertDialog onOpenChange={() => setConfirmation('')}>
          <AlertDialogTrigger asChild>
            <Button variant="destructive">Delete</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {website.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                The website, its reports, share links and all collected data will be permanently
                deleted.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Field>
              <FieldLabel htmlFor="delete-confirm">
                Type <span className="font-mono">{website.name}</span> to confirm
              </FieldLabel>
              <Input
                id="delete-confirm"
                value={confirmation}
                onChange={event => setConfirmation(event.target.value)}
                autoComplete="off"
              />
            </Field>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={confirmation !== website.name}
                onClick={() =>
                  deleteWebsite.mutate(undefined, {
                    onSuccess: () => {
                      toast.success(`${website.name} deleted`);
                      router.push('/websites');
                    },
                    onError: e => toast.error(e.message),
                  })
                }
              >
                Delete website
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </ItemActions>
    </Item>
  );
}

const MONITORING_FIELDS = [
  { key: 'monitorSpanDays', label: 'Traces', hint: 'Default 7' },
  { key: 'monitorMinuteDays', label: 'Per-minute metrics', hint: 'Default 30' },
  { key: 'monitorHourDays', label: 'Hourly metrics', hint: 'Default 396 (13 months)' },
] as const;

const DATA_FIELDS = [
  { key: 'replayDays', label: 'Session replays', hint: 'Default 14. Saved replays are never deleted.' },
  { key: 'heatmapDays', label: 'Heatmaps', hint: 'Default 14. Raw clicks and scrolls.' },
  { key: 'errorDays', label: 'Errors and crashes', hint: 'Default 14. Ignored errors stay ignored.' },
] as const;

type RetentionKey = (typeof MONITORING_FIELDS)[number]['key'] | (typeof DATA_FIELDS)[number]['key'];

/** Days to keep one kind of data for this site, enforced hourly. */
function RetentionCard({
  id,
  title,
  description,
  fields,
}: {
  id: string;
  title: string;
  description: string;
  fields: readonly { key: RetentionKey; label: string; hint: string }[];
}) {
  const website = useCurrentWebsite();
  const { data } = useWebsite(website.id);
  const update = useUpdateWebsite(website.id);
  const [draft, setDraft] = useState<Partial<Record<RetentionKey, string>>>({});

  if (!data) return null;

  const value = (key: RetentionKey) => draft[key] ?? String(data[key] ?? '');
  const valid = fields.every(({ key }) => {
    const n = Number(value(key));
    return Number.isInteger(n) && n >= 1 && n <= 3650;
  });
  const dirty = fields.some(({ key }) => draft[key] !== undefined && draft[key] !== String(data[key]));

  async function save() {
    try {
      await update.mutateAsync(
        Object.fromEntries(fields.map(({ key }) => [key, Number(value(key))])) as Partial<Record<RetentionKey, number>>,
      );
      setDraft({});
      toast.success('Retention saved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save retention.');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid max-w-2xl gap-4 sm:grid-cols-3">
          {fields.map(({ key, label, hint }) => (
            <Field key={key}>
              <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
              <Input
                id={`${id}-${key}`}
                type="number"
                min={1}
                max={3650}
                disabled={!website.canUpdate}
                value={value(key)}
                onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))}
              />
              <span className="text-xs text-muted-foreground">{hint}</span>
            </Field>
          ))}
        </div>
        {website.canUpdate && dirty && (
          <div className="flex gap-2">
            <Button onClick={save} disabled={!valid || update.isPending}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setDraft({})}>
              Cancel
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function DataSettings() {
  return (
    <div className="flex flex-col gap-6">
      <RetentionCard
        id="data-retention"
        title="Data retention"
        description="Days to keep session replays, heatmap clicks and scrolls, and error reports. Older data is deleted every hour. Traffic (page views, events and visitors) is kept long-term, and saved replays are never deleted."
        fields={DATA_FIELDS}
      />
      <RetentionCard
        id="monitoring-retention"
        title="System monitoring data"
        description="Days to keep the OpenTelemetry data apps send to this site. Older data is deleted every hour."
        fields={MONITORING_FIELDS}
      />
      <DataActions />
    </div>
  );
}

function DataActions() {
  const website = useCurrentWebsite();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Data</CardTitle>
        <CardDescription>Move this website or remove its data.</CardDescription>
      </CardHeader>
      <CardContent>
        <ItemGroup className="rounded-lg border">
          {website.canUpdate && (
            <>
              <TransferAction />
              <ItemSeparator />
              <ResetAction />
            </>
          )}
          {website.canDelete && (
            <>
              <ItemSeparator />
              <DeleteAction />
            </>
          )}
        </ItemGroup>
      </CardContent>
    </Card>
  );
}
