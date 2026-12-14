# API 与恢复合同 / Architecture

## Ownership

| Layer | Responsibility |
|---|---|
| MoonBit `href.mbt` | Same-origin collection identity, absolute URI/path and percent equivalence, traversal rejection |
| MoonBit `sync.mbt` | Namespace-safe DAV response interpretation, token extraction, ETag/body validation, atomic snapshot proposal |
| MoonBit `engine.mbt` | Initial/incremental/full-scan state, invalid-token reset, unsupported REPORT fallback, page accumulation, complete-scan barrier |
| MoonBit `cmd/bridge` | Typed JSON bridge around the public library API |
| Node `host` | HTTP bytes, timeout/body/request bounds, Basic auth environment, filesystem lock/fsync/rename, CLI |
| Reused WebDAV | MIT namespace-aware XML DOM/parser; DTD/XXE refusal and parser structural bounds |

The host does not decide token invalidation, merge listing pages or infer deletions. It executes the MoonBit Session state and submits fetched bytes for MoonBit validation.

## Public library API

```mbt
pub fn begin(old : Snapshot) -> Session
pub fn begin_at(old : Snapshot, collection : String) -> Session raise SyncError
pub fn canonical_href(href : String, collection : String) -> String raise SyncError
pub fn report_request(token : String) -> String raise SyncError
pub fn parse_report(xml : String, collection : String) -> Batch raise
pub fn invalid_token(xml : String) -> Bool
pub fn accept_report(s : Session, http : Int, xml : String, collection : String) -> Session raise
pub fn finish(s : Session, fetched : Array[Resource]) -> Snapshot raise SyncError
pub fn commit(old : Snapshot, batch : Batch, fetched : Array[Resource], full : Bool) -> Snapshot raise SyncError
pub fn write_condition(etag : String) -> String raise SyncError
```

Preferred integration uses begin_at with a normalized full collection URL. The low-level begin/commit functions assume canonical resource identities already; consumers using custom transports must apply canonical_href consistently to snapshot/GET identities. Resource.body is base64 of raw bytes, not XML calendar-data or a rewritten ICS string. Do not use root-level tokens from another namespace. A missing REPORT root token is an error; PROPFIND fallback intentionally has no token.

```mermaid
stateDiagram-v2
  [*] --> Report: begin_at(snapshot)
  Report --> Report: 207 + collection 507 + new opaque token
  Report --> Report: 403/412 DAV valid-sync-token / reset full scan
  Report --> Report: 405/501 / switch PROPFIND full scan
  Report --> Fetch: complete 207
  Report --> Aborted: HTTP/XML/budget failure
  Fetch --> Aborted: GET missing / ETag race
  Fetch --> Proposed: finish(all raw bodies)
  Proposed --> Committed: fsync temp + atomic rename
  Proposed --> Aborted: failure before rename
  Committed --> [*]
```

A scan is held in memory until complete. Pagination tokens are continuation state, not durable checkpoints. Interrupted scans replay from the old durable token; this avoids needing a durable partial-scan garbage-collection protocol. Later pages replace earlier changes for the same canonical href. A complete initial/full scan builds a replacement set; only then do absent old resources disappear. Incremental batches preserve unrelated old resources and delete only explicit response-level 404 entries. A getetag propstat 404 is never interpreted as deletion.

An ETag race fails the transaction and asks the caller to rerun sync from the unchanged checkpoint. The CLI intentionally performs one bounded attempt; it does not spin forever under a continuously edited calendar. If-Match on GET may produce 412 before any bytes are fetched; a mismatching successful GET ETag is also rejected in MoonBit.

## Filesystem transaction

The cache directory contains:

- snapshot.json: collection URL, opaque token, canonical href/ETag/raw-body records.
- writer.lock: exclusive-open lock with PID and creation time.
- snapshot.PID.UUID.tmp: uncommitted, fsynced proposals, ignored during recovery.

The writer opens the lock with `wx`, reads the committed snapshot, creates a unique temporary proposal with `wx`, fsyncs its contents, and renames it over snapshot.json. Unix additionally fsyncs the directory. All cooperating processes must use this lock protocol. The lock file lives in the same cache directory, and each directory belongs to one collection.

After rename, even if reporting the result fails, the next run uses the new committed snapshot. Before rename, the old snapshot remains authoritative. Actual child-process exit is injected on both sides of the rename boundary. Abrupt exit preserves the writer lock; unlock verifies its PID and refuses a live process. PID reuse is conservative. There is no automatic age-based stale-lock reclamation. A hostile external process modifying the directory or network filesystem semantics are outside the contract.

Windows testing proves process-interruption atomicity under Node fs.rename on this filesystem, not power-cut safety. No claim of universal filesystem durability is made. Keep the cache on a local filesystem; backups/encryption are an application responsibility.

## URL / namespace boundaries

Canonicalization accepts absolute HTTP(S) URIs and absolute paths. The configured URL establishes origin. ASCII scheme/host case and non-IPv6 default ports are folded. Unreserved encoded octets decode; reserved escaped octets retain escapes with uppercase hex. Unicode path bytes are percent-encoded. Cross-origin references, backslashes, dot segments, encoded separators, nested percent escapes, literal query/fragment and doubled path separators are rejected. These strict restrictions may reject some unusual valid DAV names; they are explicit v0.1 limits.

The XML parser expands namespace URIs and local names. DAV:response, DAV:href, DAV:status and DAV:propstat are interpreted structurally. Tokens in a spoofed namespace and nested tokens are ignored. Ambiguous duplicate canonical hrefs, missing successful ETags and duplicate root tokens fail closed.

## Download planning

`plan(session)` requires a complete listing. A matching canonical href and strong ETag permit reuse. A full scan removes missing entries, while an incremental scan preserves unmentioned entries. An initial REPORT containing tombstones triggers a separate Depth 1 PROPFIND to confirm membership. `finish` rechecks validators before returning a snapshot.

The Node host accepts `concurrency` (1–32, default 4), `maxPages`, `maxDownloads`, `maxRequests`, `maxBytes`, `timeoutMs`, `signal`, `request` and `onProgress` as options to `sync`. On failure it aborts outstanding GETs and waits for the workers before releasing the store lock.

## Limits

| Boundary | Limit |
|---|---:|
| HTTP XML body | 2 MiB |
| XML parser depth / node count | 32 / 10,000 |
| Individual GET raw bytes | 1 MiB |
| Snapshot aggregate base64 bodies | 89,478,488 chars (64 MiB raw equivalent ceiling) |
| Resources / listing pages / HTTP requests | 10,000 / 64 / 10,064 |
| Token and href length | 8,192 characters |
| HTTP timeout / bridge CPU timeout | 15 s / 10 s |
| Snapshot file read cap | 150 MiB |

The XML node budget can constrain listings before the nominal resource budget. Bounded whole-snapshot persistence favors small calendars and a clear recovery model; it is not a streaming million-event archive. Authentication supports supplied Basic credentials only. Redirects are rejected rather than forwarding credentials to an unknown destination.
