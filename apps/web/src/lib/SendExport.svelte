<script lang="ts">
	import { resolve } from '$app/paths';
	import { invalidateAll } from '$app/navigation';
	import type { DeliveryAttempt } from '#lib/server/send-export.js';
	let {
		attempts,
		destination,
		params
	}: {
		attempts: DeliveryAttempt[];
		destination: string;
		params: { id: string; exportId: string };
	} = $props();
	let sending = $state(false);
	let latest = $derived(attempts[0]);
	let problem = $state<string>();
	async function send() {
		if (sending) return;
		sending = true;
		problem = undefined;
		try {
			const response = await fetch(resolve('/districts/[id]/exports/[exportId]/send', params), {
				method: 'POST',
				body: destination
			});
			if (response.status === 409) {
				problem = 'The SFTP destination changed. Reload this page before sending.';
				return;
			}
			if (!response.ok) throw new Error();
			await invalidateAll();
		} catch {
			problem = 'Unable to confirm delivery. Check the inbox before retrying.';
		} finally {
			sending = false;
		}
	}
</script>

<span class="basis-full text-sm break-all text-slate-600">Send to {destination}</span>
<button
	type="button"
	class="secondary-button disabled:opacity-60"
	disabled={sending}
	onclick={send}
>
	{sending
		? 'Sending via SFTP…'
		: !latest
			? 'Send via SFTP'
			: latest.status === 'Delivered'
				? 'Send again'
				: 'Retry upload'}
</button>

{#if !sending}
	{#if problem || latest?.error}
		<p class="basis-full text-sm text-red-800" role="alert">
			{problem ?? latest.error} Uploads never retry automatically.
		</p>
	{:else if latest?.completedAt}
		<p class="basis-full text-sm text-teal-800" role="status">
			Delivered via SFTP at <time datetime={latest.completedAt}>
				{latest.completedAt.replace('T', ' ').replace('Z', ' UTC')}
			</time>
		</p>
	{:else if latest}
		<p role="status">Delivery unconfirmed. Check the inbox before retrying.</p>
	{/if}
{/if}
{#if attempts.length}
	<details class="basis-full text-sm text-slate-700">
		<summary class="cursor-pointer font-semibold">Delivery attempts ({attempts.length})</summary>
		<ol class="divide-y divide-slate-200">
			{#each attempts as attempt (attempt.id)}
				<li class="py-2 break-all">
					<strong>{attempt.status}</strong> · {attempt.filename} · {attempt.destination}
					<p>
						Started {attempt.startedAt.replace('T', ' ').replace('Z', ' UTC')}
						{#if attempt.completedAt}
							· Finished {attempt.completedAt.replace('T', ' ').replace('Z', ' UTC')}{/if}
					</p>
					{attempt.error ?? ''}
				</li>
			{/each}
		</ol>
	</details>
{/if}
