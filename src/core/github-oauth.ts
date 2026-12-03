import { z } from 'zod';

/**
 * The GitHub App kitcrate signs in with. A client id is public, not a secret:
 * the device flow never sends a client secret. `KITCRATE_GITHUB_CLIENT_ID`
 * overrides it, for a fork or another App.
 */
export const DEFAULT_GITHUB_CLIENT_ID = 'Iv23liJCGsM2RjqQtoNq';

/** Where GitHub's device flow starts, polls, and asks the user to enter a code. */
export const DEVICE_CODE_URL = 'https://github.com/login/device/code';
export const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';
export const VERIFICATION_URL = 'https://github.com/login/device';

/** A device flow started: the code to show, and how to poll for it. */
export interface DeviceCode {
  readonly deviceCode: string;
  readonly userCode: string;
  readonly verificationUri: string;
  readonly expiresIn: number;
  readonly interval: number;
}

/** What polling ended with. */
export type PollOutcome =
  | { readonly ok: true; readonly token: string }
  | {
      readonly ok: false;
      readonly reason: 'expired' | 'denied' | 'timeout' | 'error';
      readonly detail?: string;
    };

/** The subset of `fetch` this module uses, so a test can supply its own. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string }
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Where the flow talks to GitHub, and with which client. Defaults are the real ones. */
export interface OAuthOptions {
  readonly clientId?: string;
  readonly deviceCodeUrl?: string;
  readonly accessTokenUrl?: string;
  readonly fetchFn?: FetchLike;
}

const DeviceCodeResponseSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  verification_uri: z.string().min(1),
  expires_in: z.number().positive(),
  interval: z.number().positive(),
});

const TokenResponseSchema = z.object({
  access_token: z.string().min(1).optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

/** The client id to use: the environment's, or the App kitcrate ships with. */
export function clientId(options: OAuthOptions = {}): string {
  return options.clientId ?? process.env['KITCRATE_GITHUB_CLIENT_ID'] ?? DEFAULT_GITHUB_CLIENT_ID;
}

/** POST a form the way GitHub's OAuth endpoints expect it. */
async function postForm(
  url: string,
  fields: Record<string, string>,
  fetchFn: FetchLike = fetch
): Promise<unknown> {
  const response = await fetchFn(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
  return response.json();
}

/** Ask GitHub for a device code: the code the user types, and the polling interval. */
export async function requestDeviceCode(options: OAuthOptions = {}): Promise<DeviceCode> {
  const body = await postForm(
    options.deviceCodeUrl ?? DEVICE_CODE_URL,
    { client_id: clientId(options) },
    options.fetchFn
  );
  const parsed = DeviceCodeResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new Error(
      `GitHub did not return a device code: ${JSON.stringify(body)}. ` +
        'Check KITCRATE_GITHUB_CLIENT_ID, and that the App has device flow enabled.'
    );
  }
  return {
    deviceCode: parsed.data.device_code,
    userCode: parsed.data.user_code,
    verificationUri: parsed.data.verification_uri,
    expiresIn: parsed.data.expires_in,
    interval: parsed.data.interval,
  };
}

/** How long to wait between polls, in milliseconds. */
export interface PollOptions extends OAuthOptions {
  readonly deviceCode: string;
  readonly interval: number;
  readonly expiresIn: number;
  /** Wait this long. A test passes one that returns at once. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Called with the seconds it is about to wait, so the CLI can say something. */
  readonly onWait?: (seconds: number) => void;
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Poll for the access token until the user finishes, the code expires, or they
 * refuse. GitHub's answers: `authorization_pending` means keep polling,
 * `slow_down` means add five seconds to the interval.
 */
export async function pollForAccessToken(options: PollOptions): Promise<PollOutcome> {
  const sleep = options.sleep ?? realSleep;
  const deadline = Date.now() + options.expiresIn * 1000;
  let interval = options.interval;

  while (Date.now() < deadline) {
    options.onWait?.(interval);
    await sleep(interval * 1000);

    const body = await postForm(
      options.accessTokenUrl ?? ACCESS_TOKEN_URL,
      {
        client_id: clientId(options),
        device_code: options.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      },
      options.fetchFn
    );
    const parsed = TokenResponseSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, reason: 'error', detail: JSON.stringify(body) };
    }
    if (parsed.data.access_token !== undefined) {
      return { ok: true, token: parsed.data.access_token };
    }

    switch (parsed.data.error) {
      case 'authorization_pending':
        continue;
      case 'slow_down':
        interval += 5;
        continue;
      case 'expired_token':
        return { ok: false, reason: 'expired' };
      case 'access_denied':
        return { ok: false, reason: 'denied' };
      default:
        return {
          ok: false,
          reason: 'error',
          detail: parsed.data.error_description ?? parsed.data.error ?? 'no error given',
        };
    }
  }
  return { ok: false, reason: 'timeout' };
}
