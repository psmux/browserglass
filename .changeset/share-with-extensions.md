---
'@browserglass/router': patch
---

Asking again for a persistent browser that has extensions returns the running one. The extensions were compared by identity, so the same list always looked different and the request failed with `E_PROFILE_BUSY`.
