<script lang="ts">
	let { username, endpoint }: { username: string; endpoint: string } = $props();
	let secret = $state('');
	let message = $state('');
	let busy = $state(false);
	async function act(action: string) {
		busy = true;
		message = '';
		try {
			if (action === 'username') await navigator.clipboard.writeText(username);
			else {
				const response = await fetch(endpoint + (action === 'login' ? '?login' : ''), {
					method: 'POST'
				});
				if (!response.ok) throw new Error();
				if (action === 'login') {
					message = 'Login successful';
					return;
				}
				const password: unknown = await response.json();
				if (typeof password !== 'string') throw new Error();
				if (action === 'reveal') {
					secret = password;
					return;
				}
				await navigator.clipboard.writeText(password);
			}
			message = 'Copied';
		} catch {
			message = 'Check SFTP Server and retry setup, or check clipboard permissions.';
		} finally {
			busy = false;
		}
	}
</script>

<div class="flex flex-wrap items-center gap-3">
	<span class="break-all">Username <code>{username}</code></span>
	<button type="button" class="secondary-button" disabled={busy} onclick={() => act('username')}>
		Copy username
	</button>
</div>
<div class="mt-3 flex flex-wrap items-center gap-3">
	<label>
		SFTP password <input
			class="max-w-full rounded-lg border-slate-300 font-mono"
			size="32"
			type={secret ? 'text' : 'password'}
			value={secret || '********'}
			readonly
		/>
	</label>
	<button
		type="button"
		class="secondary-button"
		disabled={busy}
		onclick={() => (secret ? (secret = '') : act('reveal'))}
	>
		{secret ? 'Hide' : 'Reveal'} password
	</button>
	<button type="button" class="secondary-button" disabled={busy} onclick={() => act('copy')}>
		Copy password
	</button>
	<button type="button" class="primary-button" disabled={busy} onclick={() => act('login')}>
		Test login
	</button>
</div>
<p aria-live="polite">{message}</p>
