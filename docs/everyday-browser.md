# A browser for a person, on another machine

The default gateway is set up for unattended automation. This page is about the other case: one Chrome that stays open, holds accounts a person signed in to by hand, runs an extension, joins calls, and is watched and driven from somewhere else.

```
bgls serve --everyday --extension /opt/my-extension --listen 127.0.0.1:7799
```

Then acquire it with a persistent profile, so it is the same browser every time:

```json
{ "profile": { "mode": "persistent", "key": "everyday" }, "lifetime": "explicit" }
```

## What `--everyday` changes

* Chrome opens in a real window. On Linux that needs a display; Xvfb is enough.
* Sound is on, sync is allowed, and the switches that only suit unattended runs are left out. `NOT_IN_EVERYDAY` in `packages/runtime-host/src/flags.ts` is the list.
* The 4 hour limit on an instance becomes a year. `BGLS_SESSION_MAX_DURATION_MS` still wins when it is set.

## Extensions

`--extension` takes the folder of an unpacked extension and can be repeated. Google Chrome has ignored `--load-extension` since version 137, so the extension is loaded over the debugging port after Chrome starts, on every start, because Chrome forgets it on exit. Its id follows from the folder path unless the manifest has a `key`, and its storage is in the profile. Keep the folder where it is and the extension keeps its data.

If Chrome does not take the extension, the launch fails with `E_EXTENSION_LOAD` and the reason. Chrome has to run with `--enable-unsafe-extension-debugging` for this, which lets anything that reaches the debugging port load an extension too. The port listens on 127.0.0.1 only. The switch is absent when no extension is configured.

Extensions are the operator's choice. No request can add one.

## Camera, microphone and other permissions

Chrome's permission prompt is not part of the page, so it does not show in the live view and nobody can answer it there. Ask for what the browser needs when acquiring it:

```json
{ "browser": { "permissions": ["camera", "microphone"] } }
```

The grant covers every site in that browser and lasts as long as the gateway that launched it runs, whether or not anybody is watching. A gateway that adopts a browser it did not launch does not grant anything.

To give a page a camera picture and voice of your own, use an extension with a content script in the page's `MAIN` world at `document_start`.

## Reaching it from another machine

Leave the gateway on 127.0.0.1 and use ssh. One connection does both directions: the first forward shows you the browser, the second lets an extension in the remote Chrome reach a program on your own machine at the address it already uses.

```
ssh -N -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:7799:127.0.0.1:7799 \
  -R 127.0.0.1:9000:127.0.0.1:9000 \
  you@browser-machine
```

## What this does not promise

A site decides for itself whether it likes a browser. Try each one after signing in.
