/**
 * Applies `BrowserSpec.permissions` to a browser this runtime launched.
 *
 * Nobody can answer Chrome's own permission prompt in the live view, since
 * it is browser interface and not part of the page, so a page that wants the
 * camera or microphone would wait forever. `Browser.grantPermissions`
 * answers for it, but Chrome takes every grant back the moment the debugging
 * connection that made it closes. A viewer's connection comes and goes, and
 * a call must keep its microphone when the last viewer leaves, so the
 * launcher makes the grants on a connection of its own and keeps that open
 * for the life of the browser. It enables no domain, so no page can see it.
 */

import { permissionGrantError } from './errors.js';

/** Web permission names that differ from the CDP spelling. A CDP name passes through as it is. */
const CDP_NAME: Readonly<Record<string, string>> = {
  camera: 'videoCapture',
  microphone: 'audioCapture',
  'clipboard-read': 'clipboardReadWrite',
  'clipboard-write': 'clipboardSanitizedWrite',
  'screen-wake-lock': 'wakeLockScreen',
};

/** The CDP `Browser.PermissionType` for a permission named either way. */
export function cdpPermissionName(name: string): string {
  return CDP_NAME[name] ?? name;
}

/** Grants `permissions` to every site in the browser. Resolves to a function that ends the grants. */
export async function holdPermissions(
  cdpWsUrl: string,
  permissions: readonly string[],
  deadlineAt: number,
): Promise<() => void> {
  if (permissions.length === 0) return () => undefined;
  const ws = new WebSocket(cdpWsUrl);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Chrome did not answer before the launch deadline')),
        Math.max(1000, deadlineAt - Date.now()),
      );
      const done = (reason?: string) => {
        clearTimeout(timer);
        if (reason === undefined) resolve();
        else reject(new Error(reason));
      };
      ws.addEventListener('open', () =>
        ws.send(
          JSON.stringify({
            id: 1,
            method: 'Browser.grantPermissions',
            params: { permissions: [...new Set(permissions.map(cdpPermissionName))] },
          }),
        ),
      );
      ws.addEventListener('message', (event) => {
        const msg = JSON.parse(String(event.data)) as { id?: number; error?: { message?: string } };
        if (msg.id === 1) done(msg.error ? (msg.error.message ?? 'refused') : undefined);
      });
      ws.addEventListener('error', () => done('the debugging connection failed'));
      ws.addEventListener('close', () => done('the debugging connection closed'));
    });
  } catch (err) {
    ws.close();
    throw permissionGrantError(permissions, err instanceof Error ? err.message : String(err));
  }
  return () => ws.close();
}
