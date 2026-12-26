---
'@browserglass/core': patch
'@browserglass/cli': patch
---

The gateway no longer stops with "Screencast is already active" when viewers switch tabs, reconnect or leave at the same moment. Capture changes run one at a time, a running screencast is stopped before it is started again, and a failed background task is logged instead of ending the process.
