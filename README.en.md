# DavSync

A recoverable, single-collection CalDAV synchronization core written in MoonBit. MoonBit owns RFC 6578 transitions, namespace-safe response interpretation, opaque tokens, pagination, full-scan deletion barriers, canonical href identities and ETag validation. A small Node.js host performs HTTP and atomic file IO. The tested runtime is **MoonBit JS + Node 22**.

[中文](README.md) · [Architecture / API](docs/ARCHITECTURE.md) · [Verification](VERIFICATION.md) · [Licenses](SOURCES_AND_LICENSES.md)

## Build and run

Use MoonBit `1.0.0-rc1+3c0520448`, moon `0.1.20261126`, Node 22. The project uses text manifests. Do not run an older `moon fmt` against it.

```sh
node tools/bootstrap.mjs
moon check . cmd/bridge --target js
moon test . --target js
moon build cmd/bridge --target js --release
moon run examples/consumer --target js
node tests/faults.mjs
node host/cli.mjs sync http://127.0.0.1:18532/demo/calendar/ .test-data/cache
node host/cli.mjs inspect .test-data/cache
node host/cli.mjs export .test-data/cache /demo/calendar/a.ics saved.ics
```

Bootstrap fetches the pinned MIT WebDAV 0.4.2 archive, verifies SHA256 and extracts it inside this project. It does not modify global dependencies. Explicit package selectors avoid building unrelated executables bundled in that dependency.

Supply `DAVSYNC_USER` and `DAVSYNC_PASSWORD` through the environment if Basic authentication is needed. Use HTTPS for real credentials. Sync reads remote resources; `put URL ETAG FILE` and `delete URL ETAG` are separate, explicit conditional operations. A stale ETag returns `{conflict:true,status:412}` without automatic overwrite or merge. Run sync again after successful writes.

## Tested interoperability

Radicale 3.5.10 and Xandikos 0.4.11 independently passed initial sync, incremental external updates/deletes, restart, invalid-token fallback, exact GET byte preservation, and conditional PUT/DELETE conflicts. Xandikos reports invalid tokens as 412 with DAV:valid-sync-token; Radicale uses 403. Only that expanded error name enables fallback.

```sh
python -m venv .venv
.venv/bin/python -m pip install -r tests/requirements.txt
# Windows uses .venv\Scripts\python.exe
node tools/interop.mjs
```

The runner owns temporary servers at 127.0.0.1:18542 and :18543, and closes both in finally. Radicale 3.7.5 could not start on this Windows host because its symlink probe requires an unavailable privilege; 3.5.10 was used unmodified.

The separate scripted peer validates 207/507 pagination, interrupted full scans, GET failure, ETag races, malformed namespace/token handling, crash windows before/after rename, stale-lock recovery and multi-process exclusion. Scripted tests are not evidence of third-party server compatibility.

## Data and recovery contract

Raw ICS bytes are base64-encoded inside the same JSON snapshot as the checkpoint. No ICS parsing, newline rewriting, SEQUENCE increments, RRULE expansion or timezone calculation occurs. The host fsyncs a temporary file and atomically renames the whole snapshot. Unix also fsyncs the directory. Process-exit recovery is tested on Windows; power-loss durability is not claimed.

A writer lock is created exclusively. After an abrupt process exit, inspect its PID and use `unlock STORE PID` only after that process has exited. Temporary orphan files are ignored. Until the entire transaction completes, no partial page or missing resource advances the checkpoint or deletes old data.

Bounds: XML 2 MiB, individual ICS 1 MiB, total snapshot bodies 64 MiB, 10,000 resources, 64 pages, 10,064 HTTP requests, four concurrent downloads and a default timeout of 15 seconds per request. The reused XML parser additionally limits depth to 32 and nodes to 10,000. The client rejects cross-origin/out-of-collection hrefs, encoded separators, nested escapes and dot segments; equivalent unreserved escapes and same-origin absolute hrefs share one identity.

This release is single-collection, read-only-first. OAuth, principal discovery, scheduling, automatic bidirectional merge and arbitrary server compatibility are outside scope. The [MoonBit client](docs/CLIENT.md) supports custom transports and stores. The [live example](examples/live/main.mbt) uses a local workspace and runs twice against each server in CI. The optional [iCalendar reader](docs/ICAL.md) supports UTC and all-day events. Native/Wasm and cloud providers remain unverified. Use the source checkout for installation.

MIT licensed. Existing Python CalDAV and DAVx5 solve the broader industry problem; DavSync provides an embeddable MoonBit decision layer rather than claiming novelty across all languages.
