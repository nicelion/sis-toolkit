# Local SFTP delivery

This design extends the web app’s saved exports with manual delivery to a local SFTPGo server. [ADR 0012](adr/0012-isolate-district-inboxes-on-a-shared-local-sftp-server.md) describes district isolation and account ownership. The published packages and CLI keep their existing behavior.

## Developer workflow

| Planned workspace command | Behavior |
| --- | --- |
| `pnpm dev` | Run the web app on the host as usual, even when Docker is unavailable. |
| `pnpm sftp:up` | Start SFTPGo with Docker Compose, initialize the administrator and read-only receiver, provision missing district accounts and retry pending cleanup. |
| `pnpm sftp:down` | Stop SFTPGo and retain its state. |
| `pnpm sftp:reset` | Ask for confirmation, empty managed inboxes and recreate managed accounts. |

Bind SFTP to `127.0.0.1:2022` and the administration service to `127.0.0.1:8080`. The web app continues to use `127.0.0.1:5173` by default. Generate credentials locally. Ignore all mounted state and secrets in Git.

## Reset and recovery

After confirmation, reset empties the managed inboxes and recreates managed accounts with their existing credentials. Preserve the server host key separately from disposable data and verify it on every upload. Keep district profiles, roster snapshots, export ZIPs, delivery history and receiver observations intact. Reset never resends exports.

On startup through `pnpm sftp:up` and before delivery, restore missing managed accounts using their original credentials and home directories. Preserve existing inbox contents during routine recovery. Never automatically remove unfamiliar accounts or their files.

## Delivery verification

Upload the saved ZIP under a unique temporary name without a `.zip` suffix in the district inbox. Read it back over SFTP and compare its SHA-256 digest with the saved ZIP’s digest. On mismatch, fail the attempt and leave the final path untouched.

Use the original download filename at the root of the district inbox. Serialize web app sends to the same destination and check the final path immediately before publishing.

| Final path | Expected behavior |
| --- | --- |
| Absent | Create a hard link atomically on the shared local data mount and remove the temporary name. Fail if another client created the file or the mount lacks hard link support. |
| Same SHA-256 digest as the saved ZIP | Atomically replace the file so the receiver can observe a fresh delivery. |
| Different contents | Preserve the existing file. Record a failed attempt naming the conflict. Ask the developer to rename or remove the file in SFTPGo before retrying. |
| Unable to verify the existing file | Stop and report the error without replacing the file. |

Record success only after publication succeeds. On failure, clean up the attempt’s temporary file when possible. Never automatically retry a delivery or choose a different filename.

## Web app

- Link **SFTP Server** from the home page. Show server status, a connection test, copyable receiver credentials with a masked password, district account readiness, provisioning retries and a link to SFTPGo administration.
- Show district connection details in saved district settings independently of roster generation. Include readiness, host, port, username, masked password, remote directory and a connection test. Support copying credentials and revealing the password on demand.
- Offer **Send via SFTP** beside **Download ZIP** in export history and preview. One click starts a delivery attempt. Disable sending for that export while the transfer is active. Show the completion time and **Send again** on success, or an actionable error and **Retry upload** on failure.
- Retain delivery history for each export. Account setup can recover automatically. Sending or resending a ZIP always requires a user action. Preserve manual receiver observations independently.

## Verification

Keep `pnpm check` independent of Docker. Provide an opt-in integration command using a real SFTPGo container and disposable test state. Exercise provisioning, byte-identical delivery, replacement, cross-district access denial, read-only receiver access, outage recovery and deletion cleanup. Verify that generation and ZIP downloads still work offline.

Test that a checksum mismatch prevents publication, restoring a missing account preserves its files, and reset empties inboxes while retaining credentials, host identity and web app history.

## Implementation milestones

1. **Local server.** Add Compose and the workspace commands. Verify loopback access, ignored state, automatic bootstrap and persistence across restarts.
2. **Account lifecycle.** Create two districts, verify isolation and receiver access, then exercise offline creation, renaming, deletion, recovery and reset.
3. **Delivery.** Send a saved ZIP twice and verify two successful attempts and one identical file. Replace the remote file with different bytes and confirm a third attempt fails without changing them. Resolve the conflict manually and verify a retry succeeds.
4. **Web interface.** Connect the management page, district settings and export actions. Cover progress, errors, retries, credential visibility and independent receiver observations.
5. **End-to-end verification.** Run the workspace checks, browser journeys and opt-in Docker suite. Compare a browser download with the same export retrieved through the receiver account.

## Externally provisioned districts

[ADR 0013](adr/0013-support-externally-provisioned-district-logins.md) extends the local workflow to a shared external test server. Choose the account mode before saving a new district, or switch it in District settings. See the [external server setup](../apps/web/README.md#use-an-account-supplied-by-another-application) for environment settings and credential changes.
