<script lang="ts">
	import RawData from './RawData.svelte';
	import Schedule from './Schedule.svelte';
	import Assignments from './Assignments.svelte';
	import Offering from './Offering.svelte';
	import { page } from '$app/state';
	import FamilyConnections from './FamilyConnections.svelte';
	import Directory from './Directory.svelte';
	import StaffProfile from './StaffProfile.svelte';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import type { PageData } from './$types';

	let { dashboard }: { dashboard: NonNullable<PageData['dashboard']> } = $props();
	let { id, name, browser, revision } = $derived(dashboard);
	let school = $derived(browser?.school);

	let asOf = $derived(browser?.asOf);

	function selection(scope?: string, date = asOf, selected = revision) {
		const query = new SvelteURLSearchParams();
		if (selected) query.set('revision', String(selected));
		if (date) query.set('asOf', date);
		if (scope) query.set('scope', scope);
		return query.toString();
	}
	let query = $derived(selection(school?.sourcedId));
	function overview(scope?: string, date?: string, selected?: number) {
		return resolve(`/districts/[id]?${selection(scope, date, selected)}`, { id });
	}
	let active = $derived(
		browser?.counts.find((item) => item.key === page.url.searchParams.get('directory'))
	);
	function directoryLink(key: string, scope?: string, condition?: string) {
		const filter = condition ? '&condition=' + encodeURIComponent(condition) : '';
		return resolve(`/districts/[id]?${selection(scope)}&directory=${key}${filter}`, { id });
	}
	function changeSelection(scope?: string, date?: string, selected?: number) {
		const next = new SvelteURLSearchParams(selection(scope, date, selected));
		if (active) {
			for (const [key, value] of page.url.searchParams)
				if (!['scope', 'revision', 'asOf', 'page'].includes(key) && !(key === 'school' && scope))
					next.set(key, value);
		}
		if ((scope || undefined) !== school?.sourcedId)
			for (const key of ['record', 'sectionId', 'raw']) next.delete(key);
		return resolve(`/districts/[id]?${next}`, { id });
	}
	let raw = $derived(page.url.searchParams.has('raw'));
	function switchTab(showRaw: boolean) {
		const next = new SvelteURLSearchParams(page.url.search);
		if (showRaw) next.set('raw', '1');
		else next.delete('raw');
		return goto(resolve(`/districts/[id]?${next}`, { id }), { reset: false });
	}
</script>

<nav aria-label="Breadcrumb" class="mb-6 flex flex-wrap gap-2 text-sm text-slate-600">
	<a class="font-semibold text-teal-800 hover:underline" href={resolve('/')}>All districts</a> /
	{#if school}
		<a class="font-semibold text-teal-800 hover:underline" href={overview()}>{name}</a> / {school.name}
	{:else}
		{name}
	{/if}
	{#if active}
		/ {active.label}
	{/if}
</nav>
<div class="grid items-start gap-8 md:grid-cols-[13rem_minmax(0,1fr)]">
	<aside class="grid gap-4 text-sm font-semibold">
		<label>
			Switch district
			<select
				class="form-input"
				onchange={(e) => goto(resolve('/districts/[id]', { id: e.currentTarget.value }))}
			>
				{#each dashboard.districts as district (district.id)}
					<option value={district.id} selected={district.id === id}>{district.name}</option>
				{/each}
			</select>
		</label>
		{#if browser}
			<label>
				Switch school
				<select class="form-input" onchange={(e) => goto(changeSelection(e.currentTarget.value))}>
					<option value="" selected={!school}>All schools</option>
					{#each browser.schools as item (item.sourcedId)}
						<option value={item.sourcedId} selected={item === school}>{item.name}</option>
					{/each}
				</select>
			</label>
		{/if}
		<nav
			aria-label="District navigation"
			class="grid grid-cols-2 gap-1 text-slate-700 md:grid-cols-1"
		>
			<a
				class="rounded-lg px-3 py-2 aria-[current=page]:bg-teal-100"
				aria-current={!active ? 'page' : undefined}
				href={overview(school?.sourcedId)}
			>
				Dashboard
			</a>
			{#each browser?.counts ?? [] as count (count.key)}
				<a
					class="rounded-lg px-3 py-2 hover:bg-slate-200 aria-[current=page]:bg-teal-100"
					aria-current={active === count ? 'page' : undefined}
					href={directoryLink(count.key, school?.sourcedId)}
				>
					{count.label}
				</a>
			{/each}
			<a
				class="rounded-lg px-3 py-2 hover:bg-slate-200"
				href={resolve(`/districts/[id]/families?${query}`, { id })}
			>
				Families
			</a>
			<a
				class="rounded-lg px-3 py-2 hover:bg-slate-200"
				href={resolve(`/districts/[id]/scenarios?${query}`, { id })}
			>
				Roster changes
			</a>
			<a
				class="rounded-lg px-3 py-2 hover:bg-slate-200"
				href={resolve(`/districts/[id]/exports?${query}`, { id })}
			>
				Roster exports
			</a>
			<a
				class="rounded-lg px-3 py-2 hover:bg-slate-200"
				href={resolve(`/districts/[id]?settings&${query}`, { id })}
			>
				District settings
			</a>
		</nav>
	</aside>
	<section class="grid min-w-0 gap-6">
		<header>
			<p class="mb-1 text-sm font-semibold text-teal-800">
				{school ? 'School' : 'District'} overview
			</p>
			<h1 class="text-3xl font-bold tracking-tight wrap-anywhere">{school?.name ?? name}</h1>
		</header>
		{#if browser}
			<div
				class="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 text-sm font-semibold sm:grid-cols-2"
			>
				<label>
					Revision
					<select
						class="form-input"
						onchange={(e) =>
							goto(changeSelection(school?.sourcedId, '', Number(e.currentTarget.value)))}
					>
						{#each dashboard.revisions as item (item.revision)}
							<option value={item.revision} selected={item.revision === revision}>
								{item.revision} · {item.date ?? 'Baseline'}
							</option>
						{/each}
					</select>
				</label>
				<label>
					As of
					<input
						class="form-input"
						type="date"
						bind:value={asOf}
						onchange={(e) => goto(changeSelection(school?.sourcedId, e.currentTarget.value))}
					/>
				</label>
			</div>
			{@const person =
				browser.student?.user.sourcedId ??
				browser.staff?.user.sourcedId ??
				browser.connections?.person.id}
			{#if person || browser.section}
				{@const target = person
					? 'person=' + encodeURIComponent(person)
					: 'section=' + encodeURIComponent(browser.section!.row.sourcedId)}
				<a
					class="secondary-button justify-self-start"
					href={resolve(`/districts/[id]/exports/exchange?revision=${revision}&${target}`, { id })}
				>
					Inspect exchange
				</a>
			{/if}
			{#if browser.raw}
				<div role="tablist" aria-label="Record view" class="flex border-b border-slate-200">
					{#each ['Details', 'Raw data'] as label, index (label)}
						<button
							role="tab"
							aria-selected={raw === Boolean(index)}
							tabindex={raw === Boolean(index) ? 0 : -1}
							class="border-b-2 border-transparent px-4 py-2 text-sm font-semibold aria-selected:border-teal-700 aria-selected:text-teal-800"
							onclick={() => switchTab(Boolean(index))}
							onkeydown={(event) => {
								if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
									event.preventDefault();
									event.currentTarget.parentElement
										?.querySelector<HTMLButtonElement>('[aria-selected=false]')
										?.focus();
									void switchTab(!raw);
								}
							}}
						>
							{label}
						</button>
					{/each}
				</div>
			{/if}
			{#if browser.raw && raw}
				{#key browser.raw}<RawData records={browser.raw} />{/key}
			{:else if active && browser.directory}
				{#if browser.student}
					{@const student = browser.student}
					<h2 class="text-2xl font-bold">{student.user.name}</h2>
					<div
						class="grid gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm wrap-anywhere"
					>
						<p>Grade {student.user.grades.join(', ') || 'unknown'}</p>
						<p>Email {student.user.email || '—'}</p>
						<p>Username {student.user.username}</p>
						<p>sourcedId <code>{student.user.sourcedId}</code></p>
					</div>
					<h3 class="text-lg font-semibold">School memberships</h3>
					{#each student.roles as role, i (i)}
						<div class="rounded-xl border border-slate-200 bg-white p-4 text-sm">
							<a
								class="font-semibold text-teal-800 hover:underline"
								href={overview(role.orgSourcedId)}
							>
								{role.school}
							</a>
							<p>
								{role.current
									? 'Current'
									: role.beginDate && role.beginDate > browser.asOf
										? 'Upcoming'
										: 'Ended'} · From {role.beginDate ?? 'unknown'} · Until {role.endDate ?? 'open'}
							</p>
						</div>
					{/each}
					{#if browser.connections}<FamilyConnections
							connections={browser.connections}
							{id}
							{query}
						/>{/if}
				{:else if browser.connections}
					<FamilyConnections connections={browser.connections} {id} {query} />
				{:else if browser.course || browser.section}
					<Offering {browser} {query} />
					{#if browser.section}<Assignments {browser} {query} />{/if}
				{:else if browser.enrollment}
					<Assignments {browser} {query} />
				{:else if browser.staff}
					<StaffProfile staff={browser.staff} {id} {selection} />
				{:else}
					<h2 class="text-xl font-semibold">{active.label}</h2>
					<Directory
						directory={browser.directory}
						label={active.label}
						{query}
						schools={browser.schools}
					/>
				{/if}
				{#if browser.schedule}<Schedule schedule={browser.schedule} {query} />{/if}
			{:else}
				<div class="flex flex-wrap gap-3">
					{#each browser.counts as count (count.key)}
						<a class="secondary-button" href={directoryLink(count.key, school?.sourcedId)}>
							{count.label} ({school ? (count.schools[school.sourcedId] ?? 0) : count.total})
						</a>
					{/each}
				</div>
				<section class="grid gap-3">
					<h2 class="text-lg font-semibold">Roster checks</h2>
					<div class="grid gap-2 sm:grid-cols-2">
						{#each browser.indicators as indicator (indicator.key)}
							<a
								class="rounded-xl border border-slate-200 bg-white p-4 text-sm font-semibold hover:border-teal-700"
								href={directoryLink(indicator.directory, school?.sourcedId, indicator.key)}
							>
								<span
									class="mb-1 block text-xs"
									class:text-amber-800={!indicator.informational && indicator.total > 0}
									class:text-slate-600={indicator.informational || !indicator.total}
								>
									{indicator.informational ? 'Information' : indicator.total ? 'Review' : 'Clear'}
								</span>
								{indicator.label} ({indicator.total})
							</a>
						{/each}
					</div>
				</section>
				{#if school}
					<div class="rounded-xl border border-slate-200 bg-white p-5">
						<h2 class="font-semibold">School details</h2>
						<p class="mt-3 text-sm text-slate-600">
							sourcedId <code class="ml-2 text-slate-950">{school.sourcedId}</code>
						</p>
						{#if school.identifier}<p class="mt-2 text-sm text-slate-600">
								Identifier {school.identifier}
							</p>{/if}
					</div>
				{:else}
					<h2 class="text-lg font-semibold">Schools ({browser.schools.length})</h2>
					<div class="grid gap-3 sm:grid-cols-2">
						{#each browser.schools as item (item.sourcedId)}
							<div
								class="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 wrap-anywhere hover:border-teal-700"
							>
								<a class="grid gap-2" href={overview(item.sourcedId)}>
									<span class="font-semibold text-teal-800">
										{item.name} <span aria-hidden="true">→</span>
									</span>
									<code class="text-xs text-slate-600">{item.sourcedId}</code>
								</a>
								<div class="flex flex-wrap gap-3 text-sm text-teal-800">
									{#each browser.counts as count (count.key)}
										<a class="hover:underline" href={directoryLink(count.key, item.sourcedId)}>
											{count.label} ({count.schools[item.sourcedId] ?? 0})
										</a>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				{/if}
			{/if}
		{:else}
			<div class="rounded-xl border border-slate-200 bg-white p-6">
				<h2 class="text-lg font-semibold">No roster yet</h2>
				<p class="mt-2 mb-5 text-sm text-slate-600">
					Generate a baseline from district settings to browse the saved schools.
				</p>
				<a class="secondary-button mr-2 mb-2" href={resolve('/districts/[id]/preview', { id })}>
					Preview roster
				</a>
				<a class="primary-button" href={resolve('/districts/[id]/exports', { id })}>
					Generate baseline
				</a>
			</div>
		{/if}
	</section>
</div>
