/*
 * How this install sends email: a Resend API key and sender address, set by an administrator in
 * Administration → Settings and kept in app_setting (`email_settings`), the key encrypted with the
 * app secret (lib/crypto). The key never leaves the server: describeEmailSettings() gives only
 * whether one is set and a masked hint.
 *
 * Read on every send, so the decrypted settings are cached briefly. Next.js loads a separate copy
 * of this module per bundle (each route, the instrumentation that runs the schedules), so the
 * cache lives on globalThis and a save clears it for all of them.
 */
import { decrypt, encrypt, secret } from '@/lib/crypto';
import { log } from '@/lib/logger';
import prisma from '@/lib/prisma';

export const EMAIL_SETTINGS_KEY = 'email_settings';
const CACHE_MS = 60_000;

export interface EmailSettings {
  /** Decrypted Resend API key, or null when none is set (or it can't be decrypted). */
  resendApiKey: string | null;
  /** Sender, e.g. `Ghostwire Analytics <reports@example.com>`. */
  from: string | null;
}

interface StoredEmailSettings {
  /** Encrypted with secret(). */
  resendApiKey?: string | null;
  from?: string | null;
}

const CACHE = Symbol.for('ghostwire.emailSettings');
type CacheEntry = { value: EmailSettings; expires: number };
const store = globalThis as unknown as Record<symbol, CacheEntry | undefined>;

/** `Name <address@example.com>` or a bare address. */
const FROM_PATTERN = /^(?:[^<>@\r\n]{1,100}<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/;

export function isValidFrom(value: string) {
  return value.length <= 200 && FROM_PATTERN.test(value.trim());
}

/** `re_…abcd`: enough to recognise a key, not to use it. */
export function maskApiKey(key: string) {
  const prefix = key.startsWith('re_') ? 're_' : '';
  return `${prefix}…${key.length > 8 ? key.slice(-4) : ''}`;
}

export function clearEmailSettingsCache() {
  store[CACHE] = undefined;
}

async function readStored(): Promise<StoredEmailSettings> {
  const row = await prisma.client.appSetting.findUnique({ where: { key: EMAIL_SETTINGS_KEY } });
  if (!row) return {};
  try {
    return JSON.parse(row.value) as StoredEmailSettings;
  } catch {
    return {};
  }
}

export async function getEmailSettings(): Promise<EmailSettings> {
  const cached = store[CACHE];
  if (cached && cached.expires > Date.now()) return cached.value;

  const stored = await readStored();
  let resendApiKey: string | null = null;

  if (stored.resendApiKey) {
    try {
      resendApiKey = decrypt(stored.resendApiKey, secret());
    } catch (error) {
      // The app secret changed since the key was saved: treat it as unset until it's entered again.
      log.warn('email_settings.decrypt_failed', { error });
    }
  }

  const value = { resendApiKey, from: stored.from?.trim() || null };
  store[CACHE] = { value, expires: Date.now() + CACHE_MS };
  return value;
}

/**
 * Saves the sender and, when given, the key. `resendApiKey` undefined keeps the stored key;
 * null or an empty string removes it.
 */
export async function saveEmailSettings(input: { from?: string | null; resendApiKey?: string | null }) {
  const stored = await readStored();
  const next: StoredEmailSettings = {
    from: input.from === undefined ? (stored.from ?? null) : input.from?.trim() || null,
    resendApiKey:
      input.resendApiKey === undefined
        ? (stored.resendApiKey ?? null)
        : input.resendApiKey?.trim()
          ? encrypt(input.resendApiKey.trim(), secret())
          : null,
  };
  const value = JSON.stringify(next);

  await prisma.client.appSetting.upsert({
    where: { key: EMAIL_SETTINGS_KEY },
    create: { key: EMAIL_SETTINGS_KEY, value },
    update: { value },
  });
  clearEmailSettingsCache();
}

export type EmailProvider = 'resend' | 'smtp' | null;

/** Resend (from the database) wins; SMTP from the environment is the fallback for older installs. */
export function emailProvider(settings: EmailSettings): EmailProvider {
  if (settings.resendApiKey && settings.from) return 'resend';
  if (process.env.SMTP_URL && process.env.SMTP_FROM) return 'smtp';
  return null;
}

/** What the admin page shows: never the key itself. */
export async function describeEmailSettings() {
  const settings = await getEmailSettings();
  return {
    provider: emailProvider(settings),
    from: settings.from,
    apiKeySet: !!settings.resendApiKey,
    apiKeyHint: settings.resendApiKey ? maskApiKey(settings.resendApiKey) : null,
    smtpFallback: !!(process.env.SMTP_URL && process.env.SMTP_FROM),
  };
}
