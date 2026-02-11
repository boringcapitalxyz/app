---
name: debug-production-server
description: 'Investigate and resolve production server incidents for web or backend services. Use when users report 5xx responses, blank or partial pages, failed jobs, missing runtime assets, post-deploy regressions, container or process crashes, or environment mismatches. Follow an evidence-first workflow: reproduce, inspect runtime state and logs, verify deployed artifacts and configuration, isolate root cause, and validate a safe fix.'
---

# Debug Production Server

## Overview

Use this skill to debug production incidents end-to-end without guessing.
Prioritize non-mutating evidence collection, then apply the smallest safe fix.

## Required Inputs

- Target host (`ssh` destination)
- App directory on host
- Runtime manager (`docker compose`, `systemd`, `pm2`, or other)
- Failing endpoint, job, or user-visible symptom
- Expected good state (release/commit/version or behavior baseline)

## Workflow

1. Capture a baseline snapshot before changing anything.

- Run `scripts/collect_remote_snapshot.sh` with host/path/service.
- Store output as incident evidence.

2. Reproduce the failure and record exact behavior.

- Capture HTTP status/body/headers for failing endpoints.
- Record exact timestamps for correlation with logs.

3. Confirm what is actually deployed and running.

- Verify active release symlink/image tag/commit hash.
- Verify service/container process status and restart loops.

4. Isolate the failing layer.

- App code/runtime dependency issue
- Configuration/environment mismatch
- Data store/external dependency outage
- Proxy/network/path routing issue
- File permission/path/build artifact issue

5. Form and test one hypothesis at a time.

- Link each hypothesis to concrete evidence.
- Reject hypotheses that do not explain all observed facts.

6. Apply the smallest safe remediation.

- Prefer targeted fix over broad restart.
- Keep rollback path available before mutating changes.

7. Validate and close.

- Re-run the exact reproduction check.
- Confirm logs are clean for the same failure signature.
- Summarize root cause, fix, validation, and remaining risk.

## References

- Read `references/triage.md` for command patterns and root-cause matrix.
- Use `scripts/collect_remote_snapshot.sh` to gather a non-mutating diagnostic bundle from a remote host.

## Output Contract

Always provide:

1. Symptom and scope
2. Evidence collected
3. Root cause
4. Fix applied or proposed
5. Validation results
6. Follow-up prevention actions

## Guardrails

- Avoid destructive commands unless explicitly requested.
- Avoid changing multiple variables at once.
- Avoid claiming root cause without direct evidence.
