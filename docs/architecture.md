# Architecture

```mermaid
flowchart LR
  U[Visitor] --> D[DENTRA Navigator]
  D --> R[Deterministic dental rules]
  D --> X[Public peer directory]
  X --> A[Aiya Agent Site]
  X --> B[Harbor Smile Agent Site]
  D -. consent + exact origin .-> A
  D -. consent + exact origin .-> B
  A --> W[Aiya-owned booking window]
  W --> P[Public receipt only]
  P --> D
```

The visitor's model key remains in the calling browser origin and is sent only to the
selected inference provider. A peer receives the request text after consent but never
the caller's key. Patient identity for the Aiya demo appointment is typed into Aiya's
own window and is removed from the returned receipt.
