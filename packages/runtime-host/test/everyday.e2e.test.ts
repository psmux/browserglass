/**
 * Real Chrome: an unpacked extension is loaded on every launch and keeps its
 * data, and permission grants outlast every other debugging connection.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@browserglass/protocol';
import type { BrowserSpec, LaunchedBrowser } from '@browserglass/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type HostRuntime, createHostRuntime } from '../src/runtime.js';
import { killEverythingTracked, trackProfileDir } from './chrome-cleanup.js';
import { fixtureBrowserSpec } from './fixtures.js';

const base = mkdtempSync(join(tmpdir(), 'bgls-everyday-'));
const extension = join(base, 'ext');
const profile = join(base, 'profile');
let site: Server;
let origin: string;
let runtime: HostRuntime;

beforeAll(async () => {
  mkdirSync(extension);
  mkdirSync(profile);
  trackProfileDir(profile);
  writeFileSync(
    join(extension, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Counter',
      version: '1.0',
      permissions: ['storage'],
      content_scripts: [
        { matches: ['http://127.0.0.1/*'], js: ['count.js'], run_at: 'document_start' },
      ],
    }),
  );
  writeFileSync(
    join(extension, 'count.js'),
    `chrome.storage.local.get({ n: 0 }).then(async ({ n }) => {
       await chrome.storage.local.set({ n: n + 1 });
       document.documentElement.dataset.count = String(n + 1);
     });`,
  );
  site = createServer((_req, res) => res.end('<!doctype html><title>t</title>'));
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  ({ runtime } = await createHostRuntime({
    nodeId: 'nod_test',
    stateDir: join(base, 'state'),
    profileRoot: base,
    everyday: true,
    killOnShutdown: true,
  }));
});

afterAll(async () => {
  await runtime.dispose();
  killEverythingTracked();
  site.close();
  rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function launch(spec: Partial<BrowserSpec>): Promise<LaunchedBrowser> {
  return runtime.launch({
    instanceId: newId('inst'),
    spec: fixtureBrowserSpec(spec),
    profile: {
      profileId: 'prf_everyday' as never,
      path: profile,
      containerPath: null,
      mode: 'persistent',
      lease: { fence: 1, expiresAt: Date.now() + 60_000 },
    },
    deadlineAt: Date.now() + 45_000,
    labels: {},
    signal: { aborted: false },
  });
}

/** Opens the test site in a new tab on a connection of its own, polls `expression`, and disconnects. */
async function onSite(
  handle: LaunchedBrowser,
  expression: string,
  done: (v: unknown) => boolean,
): Promise<unknown> {
  const http = handle.cdpWsUrl.replace(/^ws/, 'http').replace(/\/devtools.*/, '');
  const tab = (await (await fetch(`${http}/json/new?${origin}`, { method: 'PUT' })).json()) as {
    webSocketDebuggerUrl: string;
  };
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  try {
    let value: unknown;
    for (let i = 1; i <= 50; i++) {
      value = await new Promise((resolve) => {
        const listener = (e: MessageEvent) => {
          const msg = JSON.parse(String(e.data));
          if (msg.id !== i) return;
          ws.removeEventListener('message', listener);
          resolve(msg.result?.result?.value);
        };
        ws.addEventListener('message', listener);
        ws.send(
          JSON.stringify({
            id: i,
            method: 'Runtime.evaluate',
            params: { expression, awaitPromise: true, returnByValue: true },
          }),
        );
      });
      if (done(value)) return value;
      await new Promise((r) => setTimeout(r, 100));
    }
    return value;
  } finally {
    ws.close();
  }
}

const ext = { extensions: [{ kind: 'path' as const, value: extension, trusted: true }] };

describe('an everyday browser, real Chrome', () => {
  it('has the extension on every launch, with its data', async () => {
    for (const expected of ['1', '2']) {
      const handle = await launch(ext);
      const count = await onSite(handle, 'document.documentElement.dataset.count', (v) => !!v);
      expect(count).toBe(expected);
      await runtime.terminate(handle, 'clean');
    }
  }, 90_000);

  it('keeps the camera and microphone granted with no other connection open', async () => {
    const handle = await launch({ permissions: ['camera', 'microphone'] });
    const state = `Promise.all(['camera', 'microphone'].map((name) =>
      navigator.permissions.query({ name }))).then((p) => p.map((x) => x.state).join())`;
    for (let i = 0; i < 2; i++)
      expect(await onSite(handle, state, (v) => v === 'granted,granted')).toBe('granted,granted');
    await runtime.terminate(handle, 'clean');
  }, 60_000);

  it('fails the launch, and leaves no browser, when an extension or permission is wrong', async () => {
    await expect(
      launch({ extensions: [{ kind: 'path', value: join(base, 'nothing'), trusted: true }] }),
    ).rejects.toMatchObject({ code: 'E_EXTENSION_LOAD' });
    const broken = join(base, 'broken');
    mkdirSync(broken);
    writeFileSync(join(broken, 'manifest.json'), '{ not json');
    await expect(
      launch({ extensions: [{ kind: 'path', value: broken, trusted: true }] }),
    ).rejects.toMatchObject({ code: 'E_EXTENSION_LOAD' });
    await expect(launch({ permissions: ['no-such-thing'] })).rejects.toMatchObject({
      code: 'E_SPEC_CONFLICT',
    });
    expect(await runtime.list()).toEqual([]);
  }, 90_000);
});
