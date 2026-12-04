'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { QueryError } from '@/components/query-error';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { websiteKeys } from '@/hooks/queries/websites';
import { api } from '@/lib/api-client';

interface RetentionSummary {
  websites: number;
  /** Whole-table storage across every website. */
  bytes: { replays: number; heatmaps: number; errors: number };
}

const KEY = ['admin', 'settings', 'retention'] as const;

const FIELDS = [
  { key: 'replayDays', label: 'Session replays', size: 'replays' },
  { key: 'heatmapDays', label: 'Heatmaps', size: 'heatmaps' },
  { key: 'errorDays', label: 'Errors and crashes', size: 'errors' },
] as const;

type Key = (typeof FIELDS)[number]['key'];

function formatBytes(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** Administration → Settings: set the same data retention on every website at once. */
export function DataRetentionCard() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Record<Key, string>>({ replayDays: '', heatmapDays: '', errorDays: '' });
  const [confirming, setConfirming] = useState(false);
  const { data, error } = useQuery({
    queryKey: KEY,
    queryFn: () => api.get<RetentionSummary>('/admin/settings/retention'),
  });

  const apply = useMutation({
    mutationFn: (input: Partial<Record<Key, number>>) =>
      api.post<{ websites: number }>('/admin/settings/retention', input),
    onSuccess: result => {
      setDraft({ replayDays: '', heatmapDays: '', errorDays: '' });
      queryClient.invalidateQueries({ queryKey: websiteKeys.all });
      queryClient.invalidateQueries({ queryKey: KEY });
      toast.success(`Retention applied to ${result.websites} ${result.websites === 1 ? 'website' : 'websites'}`);
    },
    onError: e => toast.error(e.message || 'Could not apply retention.'),
  });

  const entered = FIELDS.filter(({ key }) => draft[key].trim() !== '');
  const valid =
    entered.length > 0 &&
    entered.every(({ key }) => {
      const n = Number(draft[key]);
      return Number.isInteger(n) && n >= 1 && n <= 3650;
    });

  const input = Object.fromEntries(entered.map(({ key }) => [key, Number(draft[key])])) as Partial<
    Record<Key, number>
  >;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Data retention</CardTitle>
        <CardDescription>
          Set how many days every website keeps session replays, heatmaps and error reports. Each website can change
          its own afterwards (Website settings › Data). Leave a box empty to keep each site&apos;s current value.
          Traffic is kept long-term and saved replays are never deleted.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error ? (
          <QueryError error={error} />
        ) : (
          <>
            <div className="grid max-w-2xl gap-4 sm:grid-cols-3">
              {FIELDS.map(({ key, label, size }) => (
                <Field key={key}>
                  <FieldLabel htmlFor={`all-${key}`}>{label}</FieldLabel>
                  <Input
                    id={`all-${key}`}
                    type="number"
                    min={1}
                    max={3650}
                    placeholder="Days"
                    value={draft[key]}
                    onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))}
                  />
                  <FieldDescription>
                    {data ? `${formatBytes(data.bytes[size])} stored, all sites` : 'Measuring…'}
                  </FieldDescription>
                </Field>
              ))}
            </div>
            <div>
              <Button onClick={() => setConfirming(true)} disabled={!valid || apply.isPending}>
                {apply.isPending && <Spinner data-icon="inline-start" />}
                Apply to all websites
              </Button>
            </div>
          </>
        )}
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Apply to all {data?.websites ?? ''} websites?</AlertDialogTitle>
              <AlertDialogDescription>
                {entered.map(({ key, label }) => `${label}: ${draft[key]} days`).join(', ')}. Data older than this is
                deleted within the hour and can&apos;t be recovered.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => apply.mutate(input)}>Apply</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
