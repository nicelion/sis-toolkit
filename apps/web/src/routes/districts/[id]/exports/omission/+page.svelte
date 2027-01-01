<script lang="ts">
	import { resolve } from '$app/paths';
	import BulkOmissionDetails from '#lib/BulkOmissionDetails.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const exportsHref = $derived(
		resolve(`/districts/[id]/exports?revision=${data.revision}`, { id: data.id })
	);
</script>

<svelte:head><title>Bulk omission test | OneRoster</title></svelte:head>

<a class="text-sm font-semibold text-teal-800 hover:underline" href={exportsHref}>
	← Roster exports
</a>
<h1 class="mt-4 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
	Bulk omission test
</h1>
<p class="mt-2 text-slate-600">{data.districtName} · Roster revision {data.revision}</p>

{#if form?.error || data.selectionError}
	<p role="alert" class="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
		{form?.error ?? 'Choose a user included in a saved Bulk export.'}
	</p>
{/if}

<section class="mt-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
	<h2 class="text-lg font-semibold">Choose a published user</h2>
	{#if data.users.length}
		<p class="mt-1 max-w-prose text-sm text-slate-600">
			Create a complete Bulk ZIP from this saved revision with one user omitted.
		</p>
		<form method="GET" class="mt-4 flex flex-wrap items-end gap-3">
			<input type="hidden" name="revision" value={data.revision} />
			<label class="min-w-0 flex-1 text-sm font-medium">
				Published user
				<select class="form-input" name="user" required>
					<option value="" disabled selected={!data.userId}>Select a user</option>
					{#each data.users as user (user.sourcedId)}
						<option value={user.sourcedId} selected={data.userId === user.sourcedId}>
							{user.name} ({user.sourcedId})
						</option>
					{/each}
				</select>
			</label>
			<button class="secondary-button">Preview omission</button>
		</form>
	{:else}
		<p class="mt-1 max-w-prose text-sm text-slate-600">
			Save a complete Bulk export from this roster to establish a control and choose a user.
		</p>
		<a class="secondary-button mt-4" href={exportsHref}>Open Bulk exports</a>
	{/if}
</section>

{#if data.preview}
	<section class="mt-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
		<h2 class="text-lg font-semibold">Omission preview</h2>
		<BulkOmissionDetails details={data.preview} />
		<form method="POST" class="mt-5">
			<input type="hidden" name="revision" value={data.revision} />
			<input type="hidden" name="user" value={data.preview.user.sourcedId} />
			<button class="primary-button">Create omission ZIP</button>
		</form>
	</section>
{/if}
