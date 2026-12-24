<script lang="ts">
	import DistrictSftp from './DistrictSftp.svelte';
	import Dashboard from './Dashboard.svelte';
	import { rosterQuery } from '#lib/roster-navigation.js';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import DistrictProfileForm from '#lib/DistrictProfileForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let query = $derived(rosterQuery(page.url.searchParams));
	let title = $derived(data.isNew ? 'New district' : 'Edit district');
	let deleteDialog = $state<HTMLDialogElement>();
	let deleting = $state(false);
</script>

<svelte:head><title>{data.dashboard?.name ?? title} | OneRoster</title></svelte:head>
{#if data.dashboard}
	<Dashboard dashboard={data.dashboard} />
{:else}
	<a
		href={resolve('/')}
		class="inline-flex items-center gap-2 text-sm font-semibold text-teal-800 hover:underline"
	>
		<span aria-hidden="true">←</span> All districts
	</a>
	<div class="mt-4 flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">{title}</h1>
		{#if !data.isNew}
			<div class="flex flex-wrap gap-2">
				<a
					class="secondary-button"
					href={resolve(`/districts/[id]?${query}`, { id: page.params.id! })}
				>
					Dashboard
				</a>
				<a
					class="secondary-button"
					href={resolve(`/districts/[id]/families?${query}`, { id: page.params.id! })}
				>
					Families
				</a>
				<a
					class="secondary-button"
					href={resolve(`/districts/[id]/scenarios?${query}`, { id: page.params.id! })}
				>
					Roster changes
				</a>
				<a
					class="primary-button"
					href={resolve(`/districts/[id]/exports?${query}`, { id: page.params.id! })}
				>
					Roster exports
				</a>
				<button
					type="button"
					class="secondary-button border-red-200 text-red-800 hover:border-red-700 hover:text-red-900"
					onclick={() => deleteDialog?.showModal()}
				>
					Delete district
				</button>
			</div>
		{/if}
	</div>

	{#if data.server && (data.account || data.external)}
		{#key page.params.id}
			<DistrictSftp
				id={page.params.id!}
				port={data.port}
				account={data.account}
				external={data.external}
				server={data.server}
			/>
		{/key}
	{:else if !data.isNew}
		<p class="mt-6">
			SFTP delivery is unavailable for this legacy district because its ID is not a UUID. You can
			still download saved ZIPs.
		</p>
	{/if}
	<!-- Refreshing SFTP credentials must preserve unsaved roster settings. -->
	{#key page.params.id}
		<DistrictProfileForm
			externalDefault={data.isNew ? (form?.external ?? data.externalDefault) : undefined}
			initial={form?.values ?? data.values}
			error={form?.error}
		/>
	{/key}

	{#if !data.isNew}
		<dialog
			bind:this={deleteDialog}
			aria-labelledby="delete-district-title"
			aria-describedby="delete-district-description"
			oncancel={(event) => {
				if (deleting) event.preventDefault();
			}}
			class="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-slate-200 bg-white p-6 text-slate-950 shadow-xl backdrop:bg-slate-950/40"
		>
			<h2 id="delete-district-title" class="text-lg font-semibold">Delete district?</h2>
			<p id="delete-district-description" class="mt-2 text-sm leading-relaxed text-slate-700">
				This will permanently delete <strong class="wrap-anywhere">{data.values.name}</strong> and
				its saved roster snapshots, scenarios, exports, and receiver observations from this app. {#if !data.external || data.external.previouslyManaged}
					Its local SFTP account and uploaded files will also be deleted when SFTPGo is available.
				{/if}
				{#if data.external}The external account and files will remain untouched.{/if}
			</p>
			<form
				method="POST"
				action="?/delete"
				class="mt-5 flex flex-wrap justify-end gap-2"
				use:enhance={() => {
					deleting = true;
					return async ({ update }) => {
						try {
							await update();
						} finally {
							deleting = false;
						}
					};
				}}
			>
				<input type="hidden" name="confirmDistrict" value={page.params.id} />
				<button
					type="button"
					class="secondary-button"
					disabled={deleting}
					onclick={() => deleteDialog?.close()}
				>
					Cancel
				</button>
				<button
					class="primary-button bg-red-700 hover:bg-red-800 focus-visible:outline-red-700"
					disabled={deleting}
				>
					{deleting ? 'Deleting…' : 'Delete permanently'}
				</button>
			</form>
		</dialog>
	{/if}
{/if}
