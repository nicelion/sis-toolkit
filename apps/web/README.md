# OneRoster web app

This private SvelteKit app uses the public exports of the local `@nicelion/oneroster` and `@nicelion/oneroster-generator` packages. Run the following commands from the workspace root.

```sh
pnpm install
pnpm dev
```

Turbo builds both packages first, then starts the app at `http://127.0.0.1:5173` by default. If you edit either package while the app is running, rebuild both with `pnpm --filter @nicelion/oneroster-generator... build`.

## Use an account supplied by another application

Configure the shared external test server in the [root environment file](../../.env.example). The following example uses a second SFTPGo instance on port 2222. Substitute the port, remote folder and verified ED25519 host fingerprint for your instance.

```dotenv
ONEROSTER_SFTP_MODE=external
ONEROSTER_EXTERNAL_SFTP_HOST=127.0.0.1
ONEROSTER_EXTERNAL_SFTP_PORT=2222
ONEROSTER_EXTERNAL_SFTP_PATH=/
ONEROSTER_EXTERNAL_SFTP_FINGERPRINT=SHA256:replace-with-the-server-fingerprint
```

Get the fingerprint from the other application's trusted host public key with `ssh-keygen -lf id_ed25519.pub -E sha256`. Copy the full `SHA256:…` field. Restart `pnpm dev` after editing the root `.env`. External delivery works without starting the harness’s Docker service.

1. Choose **External** under **SFTP account mode** when creating a district to skip local provisioning. The default is **Managed** unless changed above. Existing districts keep their saved mode.
2. Open **District settings**, choose **External**, enter the username and password issued by the other application and choose **Save SFTP settings**. Use **Test login** to check authentication. To rotate credentials, repeat this step. A blank password keeps the current password for an unchanged username.
3. Check the destination in **Roster exports** and choose **Send via SFTP**. Each retry uses the currently saved destination. The attempt history records the destination used at the time of the send.

Use a distinct account for each district. Configure the remote folder inside each login’s root and grant list, upload, download, rename and temporary file deletion. Identical resends also require overwrite. Use one writer per inbox to avoid changes between verification and rename. The receiver should pick up only final ZIPs. The harness never provisions, resets or deletes external accounts or their inboxes.

Passwords are kept in local owner-only files under the ignored SFTP state directory. SQLite stores references. Switching back to managed delivery removes the saved external password. Switching to external delivery leaves any previous local inbox in place and skips it during local provisioning and reset. Deleting the district removes any previously managed local inbox. Use only synthetic test data.

## Optional local SFTPGo server

With Docker Compose v2 running on macOS or Linux, run `pnpm sftp:up` from the workspace root. This downloads the image on first use and creates the local administrator. SFTP listens on `127.0.0.1:2022`. From **SFTP Server** on the home page, use **Test connection** to refresh the service status or **Open SFTPGo Admin** to [sign in locally](http://127.0.0.1:8080/web/admin) as `admin`. Read the generated password with `cat apps/web/.data/sftp/admin-password`. Keep it private. The local Docker administrator can also inspect the bootstrap credentials.

Run `pnpm sftp:down` to stop the service. The Git-ignored `apps/web/.data/sftp/` directory keeps server keys in `identity/`, account metadata in `database/` and inboxes in `data/`. Start again with `pnpm sftp:up` to reuse them. Use synthetic data only. If startup fails, check that Docker is running, both ports are free and the password file matches the SFTPGo administrator. See Docker logs for the SFTPGo container named during startup. The web app, generation, downloads and `pnpm check` work without Docker.

To test against disposable SFTPGo, install Chromium with `pnpm --dir apps/web exec playwright install chromium` and make sure OpenSSH `ssh-keyscan` is available. Run `pnpm test:sftp`. It uses temporary ports, a separate Compose project, generated credentials, storage and a temporary web database.

Run `pnpm test:sftp publishing.sftp.ts` for just the two-district Playwright journey. It compares browser downloads with bulk and delta ZIPs retrieved over SFTP, checks permissions and exercises duplicate delivery, conflicts and offline recovery. The runner removes its disposable server and test data on exit.

### Send and retrieve a saved ZIP

Save a district and open **District settings** to reveal or copy its SFTP credentials. This login can manage files only in its own root directory. For **Pending setup**, start SFTPGo and use **Retry setup** on **SFTP Server**. That page also provides the read-only **Receiver account** for listing and downloading ZIPs under `/<district username>/`. Reconnect to see newly added districts. Check the server host key against `apps/web/.data/sftp/identity/id_ed25519.pub` when connecting with an external client.

Choose **Send via SFTP** beside **Download ZIP** in export history or preview. The app verifies the uploaded bytes before publishing under the download filename. The inbox filesystem must support hard links. **Send again** replaces an identical file or recreates a missing one. If different bytes occupy the filename, use the district login to rename or remove the conflicting file, then select **Retry upload**. SFTPGo allows one session per district so another client cannot change the upload during verification or replacement. Disconnect external district clients before sending. The receiver can stay connected. Leave the local data mount under SFTPGo and web app control.

If setup stays pending, check for an unrecognized home directory or account and restore missing `password-*` files from backup. The app keeps `issued-*` markers to prevent silently changing established passwords.

Each send appears under **Delivery attempts**. After an outage, restart SFTPGo and retry explicitly. Record the import outcome separately under **Receiver results** in the preview. Deleting the district also removes its SFTP account and files, with cleanup deferred until SFTPGo is available if offline.

### Reset district inboxes

Run `pnpm sftp:up`, finish any transfers, then run `pnpm sftp:reset` from the workspace root. Type `RESET` and press Enter to **permanently delete every file in all managed district inboxes**, including files uploaded by external clients. Any other answer cancels without changes.

Reset recreates district and receiver accounts and their mappings. Reconnect with the same passwords and host key. Unrelated accounts and files outside the managed inboxes remain in place. The app keeps district profiles, roster revisions, scenarios, saved ZIPs, delivery history and receiver observations. No ZIP is sent automatically. To replay a saved delivery, choose **Send again** in export history.

If interrupted, run `pnpm sftp:up` to restore missing accounts. Deleted files cannot be recovered by restarting. Check the inboxes before repeating the reset.

## District profiles

Select **New district** and click any of the five steps to edit the profile. **District** holds the name, abbreviation, generation seed and district `sourcedId` override. **Calendar** sets the school year and terms. **Schools** sets roster sizes, grades and school identifiers. **Families** controls family generation. **People** holds staff and student IDs, role IDs and email templates. Each step includes the relevant ID formats. The preview updates as you edit. Save the district to return to the home list, then select it there to edit its profile.

The **Email templates** section lists the variables you can use and previews each template with sample names and the selected school's abbreviation. For example, `{firstName}.{lastName}@{schoolAbbreviation}.{districtAbbreviation}.example.test` previews as `alex.rivera@middle.pv.example.test` when the school abbreviation is `middle` and the district abbreviation is `pv`.

## Choose school courses

Open **School details** to preview the SCED courses selected from the seed and school grades. Leave a title blank for automatic selection. Select a single subject to narrow the choices.

To replace a course in place, type a title override or click **Choose SCED** beneath the title. The row keeps its class count and terms. **Use automatic title and subject** restores seeded selection.

Both pickers search the full SCED catalog. Selecting a course outside the school’s grades makes it available to all grades at that school. Automatic selection stays within the school’s grades.

Use **Search SCED** to filter **Course to add** by title, subject or five-digit code. Select a course and click **Add course** to keep that definition in the plan. Editing its title or subjects turns it into a local course. You can also add a saved course or choose **Custom course** and enter a title.

## Schedule students before generating a baseline

Open **School details** and set **Periods per day** (default 8). Under **When student schedules conflict**, choose **Add periods** to extend the day or **Add sections** to try another section within the day. **Skip conflicting enrollments** drops automatic placements that do not fit. **Stop and report** blocks saving an unresolved plan. **Allow student conflicts** deliberately permits double-booking students.

Choose **Save course plan**. The generator checks overlapping term dates and keeps teachers free of conflicts in every mode. To inspect the export, filter `enrollments.csv` by student and match each `classSourcedId` to `sourcedId` in `classes.csv`. Compare `periods` and `termSourcedIds` across those classes.

## Plan teacher workloads before generating a baseline

The generator fills student seats first, then assigns teachers to the final set of classes. Try this with a new school to see how an extra section changes staffing.

1. In **District settings**, set **Students** to 11 and **Teachers** to 1. This is the starting teacher count.
2. Open **School details**. Keep one course, name it Local History and set **Class target** to 3.
3. Set **Courses per student** to 1 and **Maximum class size** to 3. Choose **Add sections** under **When classes fill up**. The preview shows **4 classes planned** because three sections can seat only nine students.
4. Set **Maximum classes per teacher** to 2. Under **When teachers reach capacity**, choose **Add teachers**. The preview now shows **2 teachers planned**.
5. Select **Save course plan**, open **Roster exports** and select **Generate baseline**. Choose **Create complete Bulk export** and download the ZIP.
6. In `enrollments.csv`, filter to `role=teacher`. Each of two distinct `userSourcedId` values should appear twice. Filter to `role=student` and group by `classSourcedId` to see section sizes of 3, 3, 3 and 2.

| When teachers reach capacity | Generator policy | Result in this example |
| --- | --- | --- |
| Automatic | `error` with a maximum, otherwise `skip` | Reports the shortage with the two-class limit. |
| Stop and report | `error` | Requires a change to the plan before saving. |
| Allow extra classes | `overload` | The original teacher covers all four classes. |
| Add teachers | `add-teachers` | Two teachers cover two classes each. |
| Leave classes unstaffed | `skip` | Two classes keep their students without a teacher. |

Leave **Maximum classes per teacher** blank for unlimited classes. With **Automatic** and no maximum, a school with zero teachers keeps all classes unstaffed. These settings apply when you generate the baseline. They do not change an existing roster snapshot.

## Reopening an existing database

The default path stays `apps/web/.data/districts-v2.sqlite`. Set `ONEROSTER_WEB_DB` to an absolute path to use another file. On first access the app saves a complete SQLite backup alongside a version 2 database with the suffix `.v2-backup`, then upgrades it to version 4 in one transaction. Version 3 databases gain a table linking delta archives to receiver revisions on first use. Further attempts use unique suffixes. Keep enough space for the backup and transaction. Unversioned databases from before the shared CSV contract remain untouched.

Migration checks revision links, row counts and complete bulk references before committing. It keeps saved IDs and records, binds schools by existing ID or matching name, and reserves all IDs observed in earlier revisions. Roster changes flags migrated revisions because only the last profile is available. The profile supplies prospective settings. Migration preserves the stored outcomes and orders calendar creation before schedule copying and placements, even when those operations were submitted in reverse. Existing ZIPs, source revision numbers and receiver observations stay intact.

If migration fails, correct the reported problem in a copy of the old database and reopen that copy with `ONEROSTER_WEB_DB`. For recovery, stop the app and copy the backup to a fresh path. Use the previous app version to inspect the original format or the current app to retry migration.

## Roster changes

Open **Roster changes** from the district settings after generating a baseline. Pick an Effective date and the operations to apply, then preview the changes before saving a revision.

Use **Change generation settings** to save a JSON patch with its own effective date or apply it before arrivals in the same scenario. For example, `{"defaults":{"emails":{"student":"{sourcedId}@new.test"}}}` sets a new district student email template. School overrides still take precedence. Save grade changes first so the next grade picker shows the revised list. Review the patch in the preview and saved history. The original baseline and existing users stay intact.

**Student arrivals** uses the selected school's parent count when the field is empty. Enter zero to skip parents. The preview shows both sides of each parent link in `agentSourcedIds`. Student and staff arrivals receive a dated school role even without a class. Select classes only for the enrollments you want to add.

The app validates the complete snapshot before saving a scenario. End assignments after their start date. For undated enrollments, choose an end date after the first day of the class term. When a new primary role supersedes an ended primary role at the same organization, the historical row keeps its ID and dates and becomes secondary. An aide has the standard `aide` staff role in `roles.csv` and the extended `ext:aide` enrollment role in `enrollments.csv`.

### Roll over a school year in one revision

1. Choose an effective date in the new term. Create a school year, map the old terms to new ones, and select **Preview copied classes**. This gives you the new class IDs without saving a revision or copying enrollments.
2. Select **Advance grades** for returning students and **Graduation** for students leaving their final grade. For a school transfer, select destination classes on the transfer itself.
3. Use **Class placement** and **Add another placement** to enroll returning students and teachers in the copied classes. Assign each person to each class and role once.
4. Select **Preview changes**. Review the combined counts by file and the individual records. **Save roster scenario** commits one revision. User IDs and prior years’ classes and enrollments stay intact. If a placement fails, no changes or IDs are saved. Correct the selection and repeat the preview against the same revision.

## Roster exports

Set the school year and term under **Academic calendar**, then save the district. Open **Roster exports** and select **Generate baseline** to save the district's roster records. Later edits to district settings leave that baseline intact.

For a **Delta export**, open the target revision and select the earlier **Receiver revision** that matches the receiving system. Choose **Create Delta export** to save the changes, including dated active rows and explicit deletions. An unchanged roster produces only the manifest. Export history and preview show both revisions. Download the saved ZIP again for byte-identical delivery.

Select **Create complete Bulk export** to include the full saved revision and its history. For a test that needs only certain CSVs, use **Custom file-selection test**. Its picker includes required files automatically, and the ZIP manifest reflects what ships. Open any included CSV to search or page through its rows. **Export history** keeps each ZIP available for preview and repeat download.

`pnpm check` runs the app's typecheck, server tests, and build alongside the library and CLI checks. The web server tests include a smoke test that generates, validates, packages, and parses a synthetic roster through the workspace dependency.

## Browser tests

The component and end-to-end tests use Chromium and run separately from `pnpm check`. Install Playwright's Chromium once after installing or updating Playwright.

```sh
pnpm --filter @nicelion/oneroster-web exec playwright install chromium
pnpm --filter @nicelion/oneroster-web test:browser
pnpm --filter @nicelion/oneroster-web test:e2e
```

The end-to-end suite builds the app and its library dependency through Turbo, then starts Vite preview on `127.0.0.1:4173` with a temporary database.

### Download a reusable simulation

Open **Roster changes**, select the desired saved revision and choose **Download simulation JSON**. The download includes the saved baseline, settings, allocation history and dated steps through the selected revision. For migrated history it starts at the last saved snapshot without complete replay metadata. Group access changes preserve the exact ordered user selection. Each step checks the saved per-file summary and snapshot digest.

Run `oneroster replay simulation.json --out final.zip` or pass the parsed JSON to `runSimulation` in TypeScript. Replay checks synthetic records. Compare receiver observations separately in the harness and use **Download ZIP** on the original export when retrying identical bytes.
