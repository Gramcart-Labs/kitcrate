import { createServer, type Server } from 'http';
import { AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pollForAccessToken, requestDeviceCode } from '../src/core/github-oauth.js';

/** What the stub GitHub answers, per request path. */
interface StubAnswers {
  deviceCode?: unknown;
  tokens?: unknown[];
  /** The bodies the stub received, so the test can read what was sent. */
  received?: Array<{ path: string; body: string }>;
}

describe('the GitHub device flow', () => {
  let server: Server;
  let baseUrl: string;
  let answers: StubAnswers;

  beforeEach(async () => {
    answers = {};
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        answers.received?.push({ path: request.url ?? '', body });
        response.setHeader('Content-Type', 'application/json');
        if (request.url === '/device/code') {
          response.end(JSON.stringify(answers.deviceCode ?? {}));
          return;
        }
        const next = answers.tokens?.shift();
        response.end(JSON.stringify(next ?? { error: 'expired_token' }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const endpoints = (): { deviceCodeUrl: string; accessTokenUrl: string } => ({
    deviceCodeUrl: `${baseUrl}/device/code`,
    accessTokenUrl: `${baseUrl}/access_token`,
  });

  const deviceCode = {
    device_code: 'device-123',
    user_code: 'ABCD-1234',
    verification_uri: 'https://github.com/login/device',
    expires_in: 900,
    interval: 0.01,
  };

  it('reads the code, the URL, and the polling interval GitHub returns', async () => {
    answers.deviceCode = deviceCode;
    answers.received = [];

    const code = await requestDeviceCode({ ...endpoints(), clientId: 'test-client' });

    expect(code).toEqual({
      deviceCode: 'device-123',
      userCode: 'ABCD-1234',
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900,
      interval: 0.01,
    });
    // The client id is the only thing sent, and it goes as a form field.
    expect(answers.received?.[0]?.body).toBe('client_id=test-client');
  });

  it('reports an unusable answer instead of a broken flow', async () => {
    answers.deviceCode = { error: 'Not Found' };

    await expect(requestDeviceCode({ ...endpoints() })).rejects.toThrow(/device code/);
  });

  it('keeps polling while GitHub says the user has not finished', async () => {
    answers.tokens = [{ error: 'authorization_pending' }, { access_token: 'the-token' }];
    const waits: number[] = [];

    const outcome = await pollForAccessToken({
      ...endpoints(),
      clientId: 'test-client',
      deviceCode: 'device-123',
      interval: 0.01,
      expiresIn: 60,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });

    expect(outcome).toEqual({ ok: true, token: 'the-token' });
    expect(waits).toEqual([10, 10]);
  });

  it('waits five seconds longer when GitHub asks it to slow down', async () => {
    answers.tokens = [{ error: 'slow_down' }, { access_token: 'the-token' }];
    const waits: number[] = [];

    const outcome = await pollForAccessToken({
      ...endpoints(),
      deviceCode: 'device-123',
      interval: 5,
      expiresIn: 60,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });

    expect(outcome.ok).toBe(true);
    expect(waits).toEqual([5000, 10000]);
  });

  it('stops when the code expired, and when the login was refused', async () => {
    answers.tokens = [{ error: 'expired_token' }];
    expect(
      await pollForAccessToken({
        ...endpoints(),
        deviceCode: 'device-123',
        interval: 0.01,
        expiresIn: 60,
        sleep: async () => {},
      })
    ).toEqual({ ok: false, reason: 'expired' });

    answers.tokens = [{ error: 'access_denied' }];
    expect(
      await pollForAccessToken({
        ...endpoints(),
        deviceCode: 'device-123',
        interval: 0.01,
        expiresIn: 60,
        sleep: async () => {},
      })
    ).toEqual({ ok: false, reason: 'denied' });
  });

  it('reports an error GitHub names, with its description', async () => {
    answers.tokens = [{ error: 'bad_verification_code', error_description: 'the code is wrong' }];

    const outcome = await pollForAccessToken({
      ...endpoints(),
      deviceCode: 'device-123',
      interval: 0.01,
      expiresIn: 60,
      sleep: async () => {},
    });

    expect(outcome).toEqual({ ok: false, reason: 'error', detail: 'the code is wrong' });
  });
});
