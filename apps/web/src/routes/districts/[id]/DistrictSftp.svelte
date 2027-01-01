<script lang="ts">
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import { untrack } from 'svelte';
	import SftpCredentials from '#lib/SftpCredentials.svelte';

	let {
		id,
		port,
		account,
		external,
		server
	}: {
		id: string;
		port: number;
		account?: { username: string; ready: boolean };
		external?: { username: string | null };
		server: { host: string; port: number; path: string; configured: boolean };
	} = $props();
	const endpoint = $derived(resolve('/districts/[id]/sftp', { id }));
	let mode = $state(untrack(() => (external ? 'external' : 'managed')));
	let username = $state(untrack(() => external?.username ?? ''));
	let password = $state('');
	let busy = $state(false);
	let message = $state('');
	let failed = $state(false);

	async function submit(login = false) {
		busy = true;
		message = '';
		failed = false;
		try {
			const response = await fetch(endpoint + (login ? '?login' : '?save'), {
				method: 'POST',
				body: login ? undefined : new URLSearchParams({ mode, username, password })
			});
			if (!response.ok) throw new Error();
			if (!login) {
				password = '';
				await invalidateAll();
				username = external?.username ?? '';
			}
			message = login ? 'Login successful' : 'SFTP settings saved.';
		} catch {
			failed = true;
			message = login
				? 'Check the external server, host fingerprint and saved credentials.'
				: 'Could not save. Use a unique username and supply a password for a new or changed login.';
		} finally {
			busy = false;
		}
	}
</script>

<section class="mt-6 rounded-xl border border-slate-200 bg-white p-5">
	<h2 class="text-lg font-semibold">District SFTP account</h2>
	<form
		class="my-4 space-y-3"
		onsubmit={(event) => {
			event.preventDefault();
			void submit();
		}}
		oninput={() => (message = '')}
	>
		<label class="block max-w-lg text-sm font-medium">
			SFTP account mode
			<select class="form-input" bind:value={mode}>
				<option value="managed">Managed · Local SFTPGo</option>
				<option value="external">External · Use an existing account</option>
			</select>
		</label>
		{#if mode === 'external'}
			<p class="text-sm break-all">Destination · {server.host}:{server.port}{server.path}</p>
			<p class="text-sm text-slate-600">
				Use the credentials issued by the other application. Saving here only updates this harness.
			</p>
			{#if !server.configured}
				<p class="text-sm text-amber-800">
					Set the external server and its ED25519 fingerprint in the root .env and restart the web
					app before testing or sending.
				</p>
			{/if}
			<div class="grid max-w-2xl gap-3 sm:grid-cols-2">
				<label class="text-sm font-medium">
					External username<input
						class="form-input"
						autocomplete="off"
						required
						bind:value={username}
					/>
				</label>
				<label class="text-sm font-medium">
					External password<input
						type="password"
						class="form-input"
						autocomplete="new-password"
						required={username.trim() !== external?.username}
						bind:value={password}
						placeholder={external?.username && username.trim() === external.username
							? 'Leave blank to keep saved password'
							: ''}
					/>
				</label>
			</div>
		{:else if external}
			<p>
				Switching back removes the saved external credentials from this harness and enables local
				account provisioning.
			</p>
		{/if}
		{#if external || mode === 'external'}
			<button class="primary-button" disabled={busy}>Save SFTP settings</button>
			{#if external?.username && mode === 'external'}
				<button
					type="button"
					class="secondary-button"
					disabled={busy || !server.configured || username !== external.username || !!password}
					onclick={() => submit(true)}
				>
					Test login
				</button>
			{/if}
		{/if}
		{#if message}<p class:text-red-800={failed} aria-live="polite">{message}</p>{/if}
	</form>
	{#if account && mode === 'managed'}
		<p>{account.ready ? 'Ready' : 'Pending setup'}</p>
		<p class="my-3">Host 127.0.0.1 · Port {port} · Remote root /</p>
		<SftpCredentials username={account.username} {endpoint} />
	{/if}
</section>
