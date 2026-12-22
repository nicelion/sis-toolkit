<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let testing = $state(false);

	async function check() {
		testing = true;
		try {
			await invalidateAll();
		} finally {
			testing = false;
		}
	}

	onMount(() => {
		const timer = setInterval(() => {
			if (!document.hidden && !testing) void invalidateAll();
		}, 15000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head><title>SFTP Server | OneRoster</title></svelte:head>

<h1 class="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">SFTP Server</h1>
<section class="mt-8 rounded-xl border border-slate-200 bg-white p-6">
	<h2 class="text-lg font-semibold">Local SFTPGo</h2>
	<div role="status" class="mt-2 text-slate-700">
		{#if testing}
			Testing connection…
		{:else if data.online}
			<span class="font-semibold text-teal-800">Online</span> · 127.0.0.1:{data.port}
		{:else}
			<span class="font-semibold text-amber-800">Offline</span> · Start Docker and run
			<code>pnpm sftp:up</code> from the workspace root. You can still generate and download ZIPs.
		{/if}
	</div>
	<div class="mt-5 flex flex-wrap gap-3">
		<button type="button" class="primary-button" disabled={testing} onclick={check}>
			Test connection
		</button>
		<!-- External SFTPGo service on its own loopback port. -->
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
		<a class="secondary-button" href={data.admin + '/web/admin'} target="_blank" rel="noreferrer">
			Open SFTPGo Admin
		</a>
	</div>
</section>
