<script lang="ts">
	import { resolve } from '$app/paths';
	let { params }: { params: { id: string; exportId: string } } = $props();
	let sending = $state(false);
	let result = $state<{ error?: string; completedAt?: string }>();
	async function send() {
		if (sending) return;
		sending = true;
		result = undefined;
		try {
			const response = await fetch(resolve('/districts/[id]/exports/[exportId]/send', params), {
				method: 'POST'
			});
			if (!response.ok) throw new Error();
			result = (await response.json()) as { error?: string; completedAt?: string };
		} catch {
			result = { error: 'Unable to confirm delivery. Check the inbox before retrying.' };
		} finally {
			sending = false;
		}
	}
</script>

<button
	type="button"
	class="secondary-button disabled:opacity-60"
	disabled={sending}
	onclick={send}
>
	{sending ? 'Sending via SFTP…' : 'Send via SFTP'}
</button>
{#if result?.error}
	<p class="basis-full text-sm text-red-800" role="alert">{result.error}</p>
{:else if result?.completedAt}
	<p class="basis-full text-sm text-teal-800" role="status">
		Delivered via SFTP at <time datetime={result.completedAt}>
			{new Date(result.completedAt).toLocaleString()}
		</time>
	</p>
{/if}
