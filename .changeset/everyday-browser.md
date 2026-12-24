---
'@browserglass/protocol': minor
'@browserglass/runtime-host': minor
'@browserglass/store-sqlite': patch
'@browserglass/store-postgres': patch
'@browserglass/cli': minor
---

Unpacked extensions load in current Google Chrome, which ignores `--load-extension`; a failed load now fails the launch. `BrowserSpec.permissions` is applied by the host runtime. `bgls serve` gains `--extension` and `--everyday`, and its default pool follows the options of the current start.
