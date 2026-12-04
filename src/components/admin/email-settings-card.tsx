'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { QueryError } from '@/components/query-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api-client';

export interface EmailSettingsSummary {
  provider: 'resend' | 'smtp' | null;
  from: string | null;
  apiKeySet: boolean;
  apiKeyHint: string | null;
  smtpFallback: boolean;
}

const KEY = ['admin', 'settings', 'email'] as const;

function EmailSettingsForm({ settings }: { settings: EmailSettingsSummary }) {
  const queryClient = useQueryClient();
  const [from, setFrom] = useState(settings.from ?? '');
  const [apiKey, setApiKey] = useState('');

  const save = useMutation({
    mutationFn: (input: { from?: string | null; apiKey?: string | null }) =>
      api.post<EmailSettingsSummary>('/admin/settings/email', input),
    onSuccess: data => {
      queryClient.setQueryData(KEY, data);
      setApiKey('');
    },
  });
  const test = useMutation({
    mutationFn: () => api.post<{ ok: boolean; error?: string }>('/admin/settings/email/test', {}),
  });

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await save.mutateAsync({ from: from.trim() || null, ...(apiKey.trim() && { apiKey: apiKey.trim() }) });
      toast.success('Email settings saved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the email settings.');
    }
  }

  async function removeKey() {
    try {
      await save.mutateAsync({ apiKey: null });
      toast.success('API key removed');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not remove the key.');
    }
  }

  async function sendTest() {
    const result = await test
      .mutateAsync()
      .catch(e => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    if (result.ok) toast.success('Test email sent to your address');
    else toast.error(result.error || 'The test email could not be sent.');
  }

  const dirty = (from.trim() || null) !== (settings.from ?? null) || !!apiKey.trim();

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <FieldGroup className="max-w-2xl">
        <Field>
          <FieldLabel htmlFor="email-from">Sender</FieldLabel>
          <Input
            id="email-from"
            value={from}
            onChange={event => setFrom(event.target.value)}
            maxLength={200}
            placeholder="Ghostwire Analytics <reports@example.com>"
          />
          <FieldDescription>An address on a domain verified in your Resend account.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="email-key">Resend API key</FieldLabel>
          <Input
            id="email-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={event => setApiKey(event.target.value)}
            maxLength={200}
            placeholder={
              settings.apiKeySet ? `${settings.apiKeyHint} (leave blank to keep it)` : 're_…'
            }
          />
          <FieldDescription>
            Create one with &quot;Sending access&quot; at resend.com/api-keys. It&apos;s stored encrypted and never
            shown again.
          </FieldDescription>
        </Field>
      </FieldGroup>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending || !dirty}>
          {save.isPending && <Spinner data-icon="inline-start" />}
          Save
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={sendTest}
          disabled={test.isPending || !settings.provider || dirty}
        >
          {test.isPending ? <Spinner data-icon="inline-start" /> : <Send data-icon="inline-start" />}
          Send test email
        </Button>
        {settings.apiKeySet && (
          <Button type="button" variant="ghost" onClick={removeKey} disabled={save.isPending}>
            Remove key
          </Button>
        )}
      </div>
    </form>
  );
}

/** Administration → Settings → Email: the Resend key and sender used for every email the app sends. */
export function EmailSettingsCard() {
  const { data, error } = useQuery({
    queryKey: KEY,
    queryFn: () => api.get<EmailSettingsSummary>('/admin/settings/email'),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Email
          {data && (
            <Badge variant={data.provider ? 'secondary' : 'outline'}>
              {data.provider === 'resend'
                ? 'Resend'
                : data.provider === 'smtp'
                  ? 'SMTP (from the environment)'
                  : 'Not set up'}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>
          Alerts, email reports and scheduled PDF reports are sent through{' '}
          <a
            href="https://resend.com"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Resend
          </a>
          .
          {data?.smtpFallback &&
            ' SMTP_URL is also set for this server: it is used only while no Resend key is saved here.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <QueryError error={error} />
        ) : !data ? (
          <Skeleton className="h-40 w-full max-w-2xl" />
        ) : (
          <EmailSettingsForm key={`${data.from}:${data.apiKeyHint}`} settings={data} />
        )}
      </CardContent>
    </Card>
  );
}
