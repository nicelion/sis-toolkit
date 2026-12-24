# Isolate district inboxes on a shared local SFTP server

The harness needs to exercise real SFTP transfers while keeping roster generation and downloads available when Docker is offline. Run one optional SFTPGo service in Docker Compose on loopback and give each district its own account and private home directory. SFTPGo enforces isolation even when a developer connects with an external client.

## Consequences

- Configure one local destination for the host application. Keep delivery settings independent of exchange profiles as described in [ADR 0010](0010-represent-one-roster-through-exchange-profiles.md).
- Save the district before provisioning its account through the management API. Retry pending setup for new and existing districts when needed. Derive the username from the stable district ID so renames preserve access.
- Keep mounted data, host keys and generated passwords in Git-ignored local storage. Store a credential reference with the district. Allow the developer to reveal and copy district connection details. Verify the server host key on upload.
- Offer SFTP delivery alongside download for every saved export. Each attempt uses the district’s own account and the exact ZIP retained under [ADR 0001](0001-persist-roster-snapshots-and-exports.md).
- Record each delivery attempt separately from receiver observations. This iteration ends at intact file delivery. Use SFTPGo for inspection and leave automated receiver pickup and ingestion out of scope.

## Inbox access and retention

District accounts can list, download, upload, overwrite, rename and delete files only in their own inbox. Provision one separate read-only receiver SFTP account with each district inbox visible under its own stable directory. Keep files across restarts without automatic expiration.

Upload to a temporary name in the district’s home directory, verify the file and publish it atomically under the saved download filename. SFTPGo’s local rename can overwrite a file created by another client during publication. For an absent destination, create a hard link on the shared local data mount, then remove the temporary name. Link creation fails if the destination already exists. If the filesystem lacks hard link support, fail the delivery. This keeps incomplete ZIPs out of the receiver’s pickup path. A resend replaces an identical file or recreates an absent file. Because different exports can share a filename, the web app must preserve a conflicting file and report a failed delivery attempt. Each send has its own delivery history entry.

Include the SFTP account and files in the district deletion confirmation. Remove the account, receiver access to that inbox and the files. Persist pending cleanup across restarts if SFTPGo is unavailable. A new district with the same name gets a distinct account and an empty inbox.
