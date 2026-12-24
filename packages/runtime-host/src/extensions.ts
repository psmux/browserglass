/**
 * Loads unpacked extensions into a freshly launched Chrome.
 *
 * Google Chrome has ignored `--load-extension` since version 137, silently:
 * the browser starts, the extension is not there, and nothing says so. The
 * way that still works is the CDP call `Extensions.loadUnpacked`, which
 * Chrome accepts only when it was started with
 * `--enable-unsafe-extension-debugging` (`flags.ts` adds it when, and only
 * when, a spec names an extension).
 *
 * Chrome does not remember an extension loaded this way. It is gone after a
 * restart, so this runs on every launch. The id is derived from the folder
 * path (or the manifest `key`) and `chrome.storage` lives in the profile, so
 * an extension loaded again from the same folder finds its own data.
 */

import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { ExtensionRef } from '@browserglass/protocol';
import { extensionLoadError } from './errors.js';

/** The unpacked extension folders a spec names. `crx` and `storeId` entries have no way in; see `capabilities()`. */
export function unpackedExtensionPaths(extensions: readonly ExtensionRef[]): string[] {
  return extensions.filter((ext) => ext.kind === 'path').map((ext) => ext.value);
}

/** Refuses a folder Chrome could not load, before a browser is started for it. */
export function assertExtensionFolders(paths: readonly string[]): void {
  for (const path of paths) {
    if (!isAbsolute(path)) throw extensionLoadError(path, 'the path is not absolute', 'preflight');
    if (!existsSync(join(path, 'manifest.json')))
      throw extensionLoadError(path, 'there is no manifest.json in that folder', 'preflight');
  }
}

/** An extension Chrome confirmed it loaded. */
export interface LoadedExtension {
  id: string;
  path: string;
}

/**
 * Loads each folder in order over one short lived browser connection, and
 * resolves once Chrome has answered every one with an id. Throws
 * `E_EXTENSION_LOAD` naming the folder and Chrome's own reason otherwise.
 */
export async function loadUnpackedExtensions(
  cdpWsUrl: string,
  paths: readonly string[],
  deadlineAt: number,
): Promise<LoadedExtension[]> {
  if (paths.length === 0) return [];
  const first = paths[0] as string;
  const ws = new WebSocket(cdpWsUrl);
  let onReply: ((msg: { result?: { id?: string }; error?: { message?: string } }) => void) | null =
    null;
  let fail: (reason: string) => void = () => undefined;
  const broken = new Promise<never>((_, reject) => {
    fail = (reason) => reject(new Error(reason));
  });
  // Raced below; a failure after the last reply must not surface as an unhandled rejection.
  broken.catch(() => undefined);
  const timer = setTimeout(
    () => fail('Chrome did not answer before the launch deadline'),
    Math.max(1000, deadlineAt - Date.now()),
  );
  ws.addEventListener('error', () => fail('the debugging connection failed'));
  ws.addEventListener('close', () => fail('the debugging connection closed'));

  let current = first;
  let nextId = 0;
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data)) as { id?: number };
    if (msg.id === nextId) onReply?.(msg as never);
  });
  try {
    await Promise.race([
      new Promise<void>((resolve) => ws.addEventListener('open', () => resolve())),
      broken,
    ]);
    const loaded: LoadedExtension[] = [];
    for (const path of paths) {
      current = path;
      nextId += 1;
      const id = nextId;
      const reply = await Promise.race([
        new Promise<{ result?: { id?: string }; error?: { message?: string } }>((resolve) => {
          onReply = resolve;
          ws.send(JSON.stringify({ id, method: 'Extensions.loadUnpacked', params: { path } }));
        }),
        broken,
      ]);
      if (reply.error || !reply.result?.id)
        throw new Error(reply.error?.message ?? 'Chrome returned no extension id');
      loaded.push({ id: reply.result.id, path });
    }
    return loaded;
  } catch (err) {
    throw extensionLoadError(current, err instanceof Error ? err.message : String(err));
  } finally {
    clearTimeout(timer);
    ws.close();
  }
}
