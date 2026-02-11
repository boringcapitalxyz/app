# Production Triage Reference

## Quick Start

1. Capture non-mutating baseline evidence.
2. Reproduce failure and timestamp it.
3. Compare deployed state vs expected state.
4. Isolate failing layer.
5. Apply smallest safe remediation.
6. Re-validate with original repro path.

## Evidence Collection Baseline

Run:

```bash
scripts/collect_remote_snapshot.sh \
  --host <ssh-target> \
  --app-path <remote-app-path> \
  --service <runtime-service> \
  --lines 400
```

Collect:

- Active release pointer (`current` symlink, image tag, commit)
- Runtime status (`docker compose ps` / process list)
- Recent logs around incident timestamp
- Environment variable keys present
- Build/runtime artifact existence
- Resource pressure (disk/memory)

## Reproduction Commands

HTTP endpoint:

```bash
curl -svS "https://<domain>/<path>" -o /tmp/body.out
```

Health endpoint:

```bash
curl -svS "https://<domain>/health"
```

Container logs:

```bash
ssh <host> "cd <app-path> && docker compose logs <service> --tail 300"
```

## Root Cause Matrix

1. Runtime dependency missing

- Symptom: Module/library/file-not-found in logs.
- Check: Runtime `node_modules` or binary/package presence in deployed artifact.

2. Build artifact mismatch

- Symptom: Works locally, fails in deploy.
- Check: Expected files missing from `.output`/release package.

3. Configuration mismatch

- Symptom: Feature fails only in production.
- Check: Required env keys missing or wrong values; compare key sets between environments.

4. Upstream dependency failure

- Symptom: Timeouts, connection refused, auth failures.
- Check: DB/cache/API health and credentials.

5. Proxy or network routing issue

- Symptom: 404/502 at edge while app looks healthy.
- Check: Reverse proxy config, service port binding, DNS/route path alignment.

6. Permission or path issue

- Symptom: EACCES, read/write failures, broken symlink.
- Check: File ownership, mount mode (`:ro`/`:rw`), runtime working directory.

## Safe Remediation Sequence

1. Prefer targeted fix that addresses one confirmed root cause.
2. Avoid broad restart before capturing logs and state.
3. Keep rollback path ready before mutating.
4. Re-test exact failing path and confirm clear logs.
5. Record incident summary:

- Root cause
- Evidence
- Fix
- Validation
- Preventive follow-up
