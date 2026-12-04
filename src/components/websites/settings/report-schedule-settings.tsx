'use client';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { CalendarClock, Download, Eye, Mail, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { QueryError } from '@/components/query-error';
import { RichTextEditor } from '@/components/rich-text-editor';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  type ReportSchedule,
  type ReportScheduleInput,
  type ScheduleFrequency,
  reportPreviewUrl,
  useDeleteReportSchedule,
  useReportEmailPreview,
  useReportSchedules,
  useSaveReportMessage,
  useSaveReportSchedule,
  useSendReportNow,
} from '@/hooks/queries/report-schedules';
import { useTimezone } from '@/hooks/use-timezone';
import { useCurrentWebsite } from '../website-context';

const MAX_RECIPIENTS = 20;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

const FREQUENCIES: Record<ScheduleFrequency, { label: string; when: string; covers: string }> = {
  weekly: { label: 'Weekly', when: 'Mondays', covers: 'the previous Monday to Sunday' },
  monthly: { label: 'Monthly', when: 'the 1st', covers: 'the previous calendar month' },
};

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
const zoneLabel = (zone: string) => zone.replace(/_/g, ' ');

/** Splits pasted addresses on commas, semicolons, spaces and new lines. */
export function parseRecipients(value: string) {
  const emails = [
    ...new Set(
      value
        .split(/[\s,;]+/)
        .map(email => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  const invalid = emails.filter(email => !EMAIL.test(email));
  return { emails, invalid };
}

/** Downloads a PDF from one of the app's routes (the session cookie authenticates it). */
async function downloadPdf(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error?.message || 'The report could not be generated.');
  }
  const filename =
    /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ??
    'traffic-report.pdf';
  const blob = await response.blob();
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(href);
}

function PreviewButton({
  input,
  size = 'sm',
}: {
  input: Pick<ReportSchedule, 'frequency' | 'timeZone'>;
  size?: 'sm' | 'default';
}) {
  const { id: websiteId } = useCurrentWebsite();
  const [pending, setPending] = useState(false);

  async function handleClick() {
    setPending(true);
    try {
      await downloadPdf(reportPreviewUrl(websiteId, input));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The report could not be generated.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Button type="button" variant="outline" size={size} onClick={handleClick} disabled={pending}>
      {pending ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
      Download preview
    </Button>
  );
}

/**
 * The email a schedule would send, shown in a sandboxed frame: no scripts, no same-origin access,
 * links open in a new tab. `html` previews an unsaved message.
 */
function EmailPreviewDialog({
  open,
  onOpenChange,
  input,
  html,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  input: Pick<ReportSchedule, 'frequency' | 'timeZone'>;
  html?: string | null;
}) {
  const { id: websiteId } = useCurrentWebsite();
  const { data, error, isPending } = useReportEmailPreview(
    websiteId,
    { frequency: input.frequency, timeZone: input.timeZone, ...(html !== undefined && { html }) },
    open,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Email preview</DialogTitle>
          <DialogDescription>
            {FREQUENCIES[input.frequency].label} report for the latest finished period, as recipients
            will see it. The PDF is attached to the real email.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <QueryError error={error} />
        ) : isPending || !data ? (
          <Skeleton className="h-[60vh] w-full" />
        ) : (
          <Tabs defaultValue="html" className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm">
                <span className="text-muted-foreground">Subject: </span>
                {data.subject}
              </p>
              <TabsList>
                <TabsTrigger value="html">Email</TabsTrigger>
                <TabsTrigger value="text">Plain text</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="html" className="min-h-0 flex-1">
              <iframe
                title="Email preview"
                srcDoc={data.html}
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                className="h-[60vh] w-full rounded-md border bg-white"
              />
            </TabsContent>
            <TabsContent value="text" className="min-h-0 flex-1">
              <pre className="h-[60vh] overflow-auto rounded-md border bg-muted/40 p-4 font-mono text-xs whitespace-pre-wrap">
                {data.text}
              </pre>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EmailPreviewButton({
  input,
  html,
  size = 'sm',
}: {
  input: Pick<ReportSchedule, 'frequency' | 'timeZone'>;
  html?: string | null;
  size?: 'sm' | 'default';
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size={size} onClick={() => setOpen(true)}>
        <Eye data-icon="inline-start" />
        Preview email
      </Button>
      {open && <EmailPreviewDialog open={open} onOpenChange={setOpen} input={input} html={html} />}
    </>
  );
}

/** The site's email message: rich text, at the top of every report email. */
function ReportMessageCard({
  saved,
  previewInput,
}: {
  saved: string | null;
  previewInput: Pick<ReportSchedule, 'frequency' | 'timeZone'>;
}) {
  const { id: websiteId } = useCurrentWebsite();
  const save = useSaveReportMessage(websiteId);
  const [html, setHtml] = useState(saved ?? '');

  const dirty = html !== (saved ?? '');

  async function handleSave() {
    try {
      const result = await save.mutateAsync(html.trim() ? html : null);
      setHtml(result.message ?? '');
      toast.success(result.message ? 'Message saved' : 'Message removed');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the message.');
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email message</CardTitle>
        <CardDescription>
          Your own words for whoever gets this site&apos;s reports: a summary, highlights, what to
          look at.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="report-message">Message</FieldLabel>
            <RichTextEditor
              id="report-message"
              value={html}
              onChange={setHtml}
              aria-describedby="report-message-help"
            />
            <FieldDescription id="report-message-help">
              Shown at the top of every report email for this site, above the headline figures. Links
              open in a new tab; scripts, frames and unsupported styles are removed when you save.
            </FieldDescription>
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <EmailPreviewButton input={previewInput} html={html.trim() ? html : null} size="default" />
            <Button onClick={handleSave} disabled={!dirty || save.isPending}>
              {save.isPending && <Spinner data-icon="inline-start" />}
              Save message
            </Button>
          </div>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}

function ScheduleDialog({
  open,
  onOpenChange,
  schedule,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schedule?: ReportSchedule;
}) {
  const { id: websiteId } = useCurrentWebsite();
  const save = useSaveReportSchedule(websiteId);
  const viewerZone = useTimezone();
  const [frequency, setFrequency] = useState<ScheduleFrequency>(schedule?.frequency ?? 'weekly');
  const [hour, setHour] = useState(schedule?.hour ?? 7);
  const [timeZone, setTimeZone] = useState(schedule?.timeZone ?? viewerZone);
  const [recipients, setRecipients] = useState(schedule?.recipients.join(', ') ?? '');
  const [enabled, setEnabled] = useState(schedule?.enabled ?? true);
  const [submitted, setSubmitted] = useState(false);

  const zones = useMemo(() => {
    try {
      const all = Intl.supportedValuesOf('timeZone');
      return all.includes(timeZone) ? all : [timeZone, ...all];
    } catch {
      return [timeZone];
    }
  }, [timeZone]);

  const { emails, invalid } = parseRecipients(recipients);
  const recipientError = invalid.length
    ? `Not an email address: ${invalid.slice(0, 3).join(', ')}${invalid.length > 3 ? '…' : ''}`
    : !emails.length
      ? 'Add at least one email address.'
      : emails.length > MAX_RECIPIENTS
        ? `At most ${MAX_RECIPIENTS} addresses (${emails.length} entered).`
        : null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (recipientError) return;

    const input: ReportScheduleInput = { frequency, hour, timeZone, recipients: emails, enabled };
    try {
      await save.mutateAsync({ id: schedule?.id, ...input });
      toast.success(schedule ? 'Schedule saved' : 'Schedule added');
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the schedule.');
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{schedule ? 'Edit scheduled report' : 'Schedule a report'}</DialogTitle>
            <DialogDescription>
              The traffic report as a PDF, emailed to the addresses below.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="schedule-frequency">Frequency</FieldLabel>
                <Select
                  value={frequency}
                  onValueChange={value => setFrequency(value as ScheduleFrequency)}
                >
                  <SelectTrigger id="schedule-frequency" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {(Object.keys(FREQUENCIES) as ScheduleFrequency[]).map(key => (
                        <SelectItem key={key} value={key}>
                          {FREQUENCIES[key].label} ({FREQUENCIES[key].when})
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="schedule-hour">Send at</FieldLabel>
                <Select value={String(hour)} onValueChange={value => setHour(Number(value))}>
                  <SelectTrigger id="schedule-hour" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    <SelectGroup>
                      {HOURS.map(h => (
                        <SelectItem key={h} value={String(h)}>
                          {hourLabel(h)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="schedule-zone">Time zone</FieldLabel>
              <Select value={timeZone} onValueChange={setTimeZone}>
                <SelectTrigger id="schedule-zone" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-80">
                  <SelectGroup>
                    {zones.map(zone => (
                      <SelectItem key={zone} value={zone}>
                        {zoneLabel(zone)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription>
                For the send time and where days start and end. Covers {FREQUENCIES[frequency].covers}.
              </FieldDescription>
            </Field>
            <Field data-invalid={submitted && !!recipientError}>
              <FieldLabel htmlFor="schedule-recipients">Send to</FieldLabel>
              <Textarea
                id="schedule-recipients"
                value={recipients}
                onChange={event => setRecipients(event.target.value)}
                placeholder="client@example.com, manager@example.com"
                aria-invalid={submitted && !!recipientError}
                rows={3}
              />
              {submitted && recipientError ? (
                <FieldError>{recipientError}</FieldError>
              ) : (
                <FieldDescription>
                  Any email addresses, separated by commas or new lines (up to {MAX_RECIPIENTS}).
                </FieldDescription>
              )}
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>Enabled</FieldTitle>
                <FieldDescription>Paused schedules keep their settings but send nothing.</FieldDescription>
              </FieldContent>
              <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Enabled" />
            </Field>
          </FieldGroup>
          <DialogFooter className="gap-2 sm:justify-between">
            <PreviewButton input={{ frequency, timeZone }} size="default" />
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Spinner data-icon="inline-start" />}
              {schedule ? 'Save' : 'Add schedule'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function describeSchedule(schedule: ReportSchedule) {
  const meta = FREQUENCIES[schedule.frequency];
  return `${meta.label}, ${meta.when} at ${hourLabel(schedule.hour)} (${zoneLabel(schedule.timeZone)})`;
}

function ScheduleRow({ schedule, emailConfigured }: { schedule: ReportSchedule; emailConfigured: boolean }) {
  const { id: websiteId } = useCurrentWebsite();
  const save = useSaveReportSchedule(websiteId);
  const remove = useDeleteReportSchedule(websiteId);
  const send = useSendReportNow(websiteId);
  const [editing, setEditing] = useState(false);

  async function toggle(enabled: boolean) {
    const { id, frequency, hour, timeZone, recipients } = schedule;
    try {
      await save.mutateAsync({ id, frequency, hour, timeZone, recipients, enabled });
      toast.success(enabled ? 'Schedule on' : 'Schedule paused');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the schedule.');
    }
  }

  async function handleSend() {
    const result = await send
      .mutateAsync(schedule.id)
      .catch(e => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    if (result.ok) {
      toast.success(`Report sent to ${schedule.recipients.length} ${schedule.recipients.length === 1 ? 'address' : 'addresses'}`);
    } else {
      toast.error(result.error || 'The report could not be sent.');
    }
  }

  const nextSend = schedule.nextSendAt ? new Date(schedule.nextSendAt) : null;

  return (
    <li className="flex flex-col gap-3 py-4 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{describeSchedule(schedule)}</span>
          {!schedule.enabled && <Badge variant="secondary">Paused</Badge>}
          {schedule.lastError && (
            <Badge variant="destructive" title={schedule.lastError}>
              Last send failed
            </Badge>
          )}
        </div>
        <span className="truncate text-xs text-muted-foreground" title={schedule.recipients.join(', ')}>
          To {schedule.recipients.join(', ')}
        </span>
        <span className="text-xs text-muted-foreground">
          {schedule.lastSentAt
            ? `Last sent ${formatDistanceToNowStrict(new Date(schedule.lastSentAt), { addSuffix: true })}`
            : 'Not sent yet'}
          {schedule.enabled && nextSend && (
            <>
              {' · '}
              {schedule.due
                ? 'Due now'
                : `Next ${format(nextSend, 'EEE d MMM, HH:mm')} your time`}
            </>
          )}
        </span>
        {schedule.lastError && (
          <span className="text-xs break-words text-destructive">{schedule.lastError}</span>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        <Switch
          checked={schedule.enabled}
          disabled={save.isPending}
          onCheckedChange={toggle}
          aria-label="Enabled"
          className="mr-2"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={handleSend}
          disabled={send.isPending || !emailConfigured}
        >
          {send.isPending ? <Spinner data-icon="inline-start" /> : <Send data-icon="inline-start" />}
          Send now
        </Button>
        <PreviewButton input={schedule} />
        <EmailPreviewButton input={schedule} />
        <Button variant="ghost" size="icon" aria-label="Edit schedule" onClick={() => setEditing(true)}>
          <Pencil />
        </Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Delete schedule">
              <Trash2 />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this schedule?</AlertDialogTitle>
              <AlertDialogDescription>
                {describeSchedule(schedule)}. Reports stop being sent to its addresses.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() =>
                  remove
                    .mutateAsync(schedule.id)
                    .then(() => toast.success('Schedule deleted'))
                    .catch(e => toast.error(e.message || 'Could not delete the schedule.'))
                }
              >
                Delete schedule
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      {editing && <ScheduleDialog open={editing} onOpenChange={setEditing} schedule={schedule} />}
    </li>
  );
}

/** Website settings → Scheduled reports: the traffic PDF emailed weekly or monthly. */
export function ReportScheduleSettings() {
  const { id: websiteId, canUpdate } = useCurrentWebsite();
  const viewerZone = useTimezone();
  const { data, isPending, error } = useReportSchedules(websiteId, canUpdate);
  const [adding, setAdding] = useState(false);

  if (!canUpdate) {
    return (
      <Alert>
        <CalendarClock />
        <AlertDescription>
          Only the website&apos;s owner, its team&apos;s managers and administrators can schedule reports.
        </AlertDescription>
      </Alert>
    );
  }

  if (error) return <QueryError error={error} />;

  if (isPending || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="flex flex-col gap-4">
      {!data.emailConfigured && (
        <Alert>
          <Mail />
          <AlertDescription>
            <span>
              Email isn&apos;t set up yet, so nothing will be sent. An administrator adds a Resend API
              key in{' '}
              <Link href="/admin/settings" className="underline underline-offset-4">
                Administration › Settings
              </Link>
              .
            </span>
          </AlertDescription>
        </Alert>
      )}
      {/* Keyed on the saved HTML: a save comes back sanitized, and the editor shows what was kept. */}
      <ReportMessageCard
        key={data.message ?? ''}
        saved={data.message}
        previewInput={
          data.data[0] ?? { frequency: 'weekly', timeZone: viewerZone }
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Scheduled reports</CardTitle>
          <CardDescription>
            The traffic report as a PDF, emailed every Monday for the week before or on the 1st for
            the month before. Send to anyone: clients, managers, yourself.
          </CardDescription>
          {data.data.length > 0 && (
            <CardAction>
              <Button size="sm" onClick={() => setAdding(true)}>
                <Plus data-icon="inline-start" />
                Add schedule
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {data.data.length ? (
            <ul className="flex flex-col divide-y">
              {data.data.map(schedule => (
                <ScheduleRow
                  key={schedule.id}
                  schedule={schedule}
                  emailConfigured={data.emailConfigured}
                />
              ))}
            </ul>
          ) : (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CalendarClock />
                </EmptyMedia>
                <EmptyTitle>No scheduled reports</EmptyTitle>
                <EmptyDescription>
                  Email this website&apos;s traffic report every week or month.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setAdding(true)}>
                  <Plus data-icon="inline-start" />
                  Add schedule
                </Button>
              </EmptyContent>
            </Empty>
          )}
        </CardContent>
      </Card>
      {adding && <ScheduleDialog open={adding} onOpenChange={setAdding} />}
    </div>
  );
}
