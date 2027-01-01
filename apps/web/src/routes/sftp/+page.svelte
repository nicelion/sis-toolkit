<script lang="ts">
	import SftpCredentials from '#lib/SftpCredentials.svelte';
	import { resolve } from '$app/paths';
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

<section class="mt-8 rounded-xl border border-slate-200 bg-white p-6">
	<h2 class="text-lg font-semibold">Receiver account</h2>
	<p class="my-3">
		List and download files only. Each district’s username is its directory name. Reconnect to see
		new inboxes.
	</p>
	<SftpCredentials username={data.username} endpoint={resolve('/sftp/receiver')} />
</section>

<h2 class="mt-8 text-lg font-semibold">District accounts</h2>
<ul class="mt-3 space-y-3">
	{#each data.accounts as account (account.id)}
		<li
			class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5"
		>
			<div>
				<strong>{account.name}</strong>
				<p class="break-all">{account.username}</p>
			</div>
			<span>{account.ready ? 'Ready' : 'Pending setup'}</span>
			<form method="POST" action="?/retry">
				<button class="secondary-button" name="district" value={account.id}>Retry setup</button>
			</form>
		</li>
	{/each}
</ul>
