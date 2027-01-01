<script lang="ts">
	import type { UserRow } from '#lib/roster.js';
	import { SvelteSet } from 'svelte/reactivity';

	let {
		users,
		userIds = [],
		enabledUser = 'false',
		onedit
	}: {
		users: Pick<UserRow, 'sourcedId' | 'givenName' | 'familyName' | 'enabledUser'>[];
		userIds?: string[];
		enabledUser?: string;
		onedit: () => void;
	} = $props();

	const id = $props.id();
	const pageSize = 50;
	let drawer: HTMLDialogElement;
	let results: HTMLDivElement;
	let applied = $derived(new Set(userIds));
	const draft = new SvelteSet<string>();
	let search = $state('');
	let selectedOnly = $state(false);
	let page = $state(0);

	const matches = $derived.by(() => {
		const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
		return users.filter(({ sourcedId, givenName, familyName }) => {
			if (selectedOnly && !draft.has(sourcedId)) return false;
			const searchable = [givenName, familyName, sourcedId].join(' ').toLowerCase();
			return terms.every((term) => searchable.includes(term));
		});
	});
	const currentPage = $derived(
		Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1))
	);
	const start = $derived(currentPage * pageSize);
	const visibleUsers = $derived(matches.slice(start, start + pageSize));

	function openPicker() {
		draft.clear();
		for (const sourcedId of applied) draft.add(sourcedId);
		search = '';
		selectedOnly = false;
		drawer.showModal();
		goToPage(0);
	}

	function goToPage(index: number) {
		page = index;
		results.scrollTop = 0;
	}

	function toggleUser(sourcedId: string, checked: boolean) {
		if (checked) draft.add(sourcedId);
		else draft.delete(sourcedId);
	}

	function applySelection() {
		if (applied.size !== draft.size || [...draft].some((sourcedId) => !applied.has(sourcedId))) {
			applied = new Set(draft);
			onedit();
		}
		drawer.close();
	}
</script>

<div class="mt-4 grid gap-4 sm:grid-cols-2">
	<div>
		<p class="text-sm font-semibold">Users</p>
		<div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
			<button
				type="button"
				class="secondary-button"
				aria-haspopup="dialog"
				aria-describedby={id + '-summary'}
				onclick={openPicker}
			>
				Select users
			</button>
			<p id={id + '-summary'} class="text-sm text-slate-600" aria-live="polite">
				{applied.size}
				{applied.size === 1 ? 'user' : 'users'} selected
			</p>
		</div>
		{#each applied as sourcedId (sourcedId)}
			<input type="hidden" name="access.userId" value={sourcedId} />
		{/each}
	</div>
	<label class="text-sm font-semibold">
		Access after the change
		<select name="access.enabledUser" class="form-input" value={enabledUser}>
			<option value="false">Disabled</option>
			<option value="true">Enabled</option>
		</select>
	</label>
</div>

<dialog
	bind:this={drawer}
	aria-labelledby={id + '-title'}
	aria-describedby={id + '-hint'}
	oninput={(event) => event.stopPropagation()}
	class="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-2xl border-0 bg-white p-0 text-slate-950 shadow-xl backdrop:bg-slate-950/40"
>
	<div class="flex h-full flex-col">
		<header class="border-b border-slate-200 p-4 sm:p-6">
			<h3 id={id + '-title'} class="text-lg font-semibold">Select Users</h3>
			<p id={id + '-hint'} class="mt-1 text-sm text-slate-600">
				The same access setting will apply to every selected user. Choose users whose access will
				change.
			</p>
			<label class="mt-4 block text-sm font-semibold">
				Search users
				<input
					class="form-input"
					type="search"
					placeholder="Search by name or sourced ID"
					bind:value={search}
					oninput={() => goToPage(0)}
					onkeydown={(event) => {
						if (event.key === 'Enter') event.preventDefault();
						if (event.key === 'Escape') {
							event.preventDefault();
							drawer.close();
						}
					}}
				/>
			</label>
			<div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
				<label class="flex items-center gap-2">
					<input
						type="checkbox"
						class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
						bind:checked={selectedOnly}
						onchange={() => goToPage(0)}
					/>
					Show selected only
				</label>
				<p role="status" class="text-slate-600">
					{draft.size}
					{draft.size === 1 ? 'user' : 'users'} selected
				</p>
			</div>
		</header>
		<div bind:this={results} class="min-h-0 flex-1 overflow-auto overscroll-contain px-4 sm:px-6">
			{#if visibleUsers.length}
				<table aria-label="Roster users" class="w-full text-left text-sm">
					<thead class="sticky top-0 bg-white text-slate-600">
						<tr class="border-b border-slate-200">
							<th scope="col" class="w-10 py-3 pr-2"><span class="sr-only">Select</span></th>
							<th scope="col" class="py-3 pr-3">Name</th>
							<th scope="col" class="py-3 pr-3">Sourced ID</th>
							<th scope="col" class="py-3">Current access</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-slate-100">
						{#each visibleUsers as user (user.sourcedId)}
							{@const name =
								[user.givenName, user.familyName].filter(Boolean).join(' ') || 'Unnamed user'}
							<tr class:bg-teal-50={draft.has(user.sourcedId)}>
								<td class="py-3 pr-2">
									<input
										type="checkbox"
										aria-label={'Select ' + name + ' (' + user.sourcedId + ')'}
										class="rounded border-slate-400 text-teal-800 focus:ring-teal-700"
										checked={draft.has(user.sourcedId)}
										onchange={(event) => toggleUser(user.sourcedId, event.currentTarget.checked)}
									/>
								</td>
								<th scope="row" class="py-3 pr-3 font-medium wrap-anywhere">{name}</th>
								<td class="py-3 pr-3 font-mono text-xs wrap-anywhere text-slate-600">
									{user.sourcedId}
								</td>
								<td class="py-3">{user.enabledUser ? 'Enabled' : 'Disabled'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{:else}
				<p class="py-5 text-sm text-slate-600">
					{selectedOnly && !draft.size ? 'No users selected.' : 'No users match your search.'}
				</p>
			{/if}
		</div>
		{#if matches.length > pageSize}
			<nav
				aria-label="Roster user pages"
				class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2 text-sm sm:px-6"
			>
				<span aria-live="polite" class="text-slate-600">
					{start + 1}–{start + visibleUsers.length} of {matches.length}
				</span>
				<div class="flex gap-3">
					<button
						type="button"
						class="px-2 py-1 font-semibold text-teal-800 disabled:text-slate-400"
						disabled={currentPage === 0}
						onclick={() => goToPage(currentPage - 1)}
					>
						Previous
					</button>
					<button
						type="button"
						class="px-2 py-1 font-semibold text-teal-800 disabled:text-slate-400"
						disabled={start + visibleUsers.length >= matches.length}
						onclick={() => goToPage(currentPage + 1)}
					>
						Next
					</button>
				</div>
			</nav>
		{/if}
		<footer
			class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-4 sm:px-6"
		>
			<button
				type="button"
				class="text-sm font-semibold text-teal-800 enabled:hover:underline disabled:text-slate-400"
				disabled={!draft.size}
				onclick={() => draft.clear()}
			>
				Clear selection
			</button>
			<div class="ml-auto flex flex-wrap gap-2">
				<button type="button" class="secondary-button" onclick={() => drawer.close()}>
					Cancel
				</button>
				<button type="button" class="primary-button" onclick={applySelection}>
					Apply selection
				</button>
			</div>
		</footer>
	</div>
</dialog>
