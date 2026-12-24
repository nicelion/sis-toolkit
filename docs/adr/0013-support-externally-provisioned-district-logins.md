# Support externally provisioned district logins

Another receiving application provisions its own SFTPGo accounts and owns the inboxes. Extend [ADR 0012](0012-isolate-district-inboxes-on-a-shared-local-sftp-server.md) with a per-district choice between local management and a login on one shared external test server. Keep account ownership independent of the roster and its exchange profiles.

External delivery uses SFTP alone, including verification, rename and temporary file cleanup. The other application controls session limits and concurrent writers. The harness never uses its management API or changes its accounts. Switching delivery away from a managed district preserves the old local inbox for a possible switch back. District deletion only cleans up local resources.
