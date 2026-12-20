<script lang="ts">
	import { rosterQuery } from '#lib/roster-navigation.js';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';
	import ScenarioChanges from '#lib/ScenarioChanges.svelte';
	let { data, form }: PageProps = $props();
	let contextQuery = $derived(rosterQuery(page.url.searchParams));
	let browser = $derived(data.browser);
	let family = $derived(browser?.selected);
	let person = $derived(family?.person);

	function href(
		familyId?: string,
		personId?: string,
		offset = browser?.offset,
		revision = data.revision
	) {
		const query = new SvelteURLSearchParams(contextQuery);
		query.set('revision', String(revision));
		if (revision !== data.revision) query.delete('asOf');
		if (browser?.school) query.set('school', browser.school.id);
		if (browser?.query) query.set('q', browser.query);
		for (const key of browser?.active ?? []) query.set(key, 'on');
		if (offset) query.set('offset', String(offset));
		if (familyId) query.set('family', familyId);
		if (personId) query.set('person', personId);
		return query.toString();
	}
	function linkSummary(link?: { relationship?: string; guardian?: boolean; role?: string }) {
		return link
			? [
					label(link.relationship),
					link.guardian === undefined
						? 'Guardianship unknown'
						: link.guardian
							? 'Guardian'
							: 'Non-guardian',
					label(link.role) + ' role'
				].join(' · ')
			: 'No direct contact';
	}
	function label(value?: string) {
		return (
			value?.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (s) => s.toUpperCase()) ??
			'Unspecified'
		);
	}
</script>

<svelte:head><title>Families | {data.name}</title></svelte:head>
<div class="flex flex-wrap justify-between gap-3">
	<a
		class="text-sm font-semibold text-teal-800 hover:underline"
		href={resolve(`/districts/[id]?settings&${contextQuery}`, { id: data.id })}
	>
		← District settings
	</a>
	<a
		class="text-sm font-semibold text-teal-800 hover:underline"
		href={resolve(`/districts/[id]?${contextQuery}`, { id: data.id })}
	>
		Dashboard
	</a>
	<a
		class="text-sm font-semibold text-teal-800 hover:underline"
		href={resolve(`/districts/[id]/exports?${contextQuery}`, {
			id: data.id
		})}
	>
		Roster exports →
	</a>
</div>
<h1 class="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Families</h1>
<p class="mt-1 text-slate-600">
	{data.name}{#if data.revision}
		· Revision {data.revision}{/if}
</p>
<nav aria-label="Roster history" class="mt-4 flex flex-wrap gap-2">
	{#each data.revisions as item (item.revision)}
		<a
			class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-teal-800 hover:border-teal-700 aria-current:bg-teal-100"
			aria-current={item.revision === data.revision ? 'page' : undefined}
			href={resolve(
				`/districts/[id]/families?${href(family?.id, person?.id, browser?.offset, item.revision)}`,
				{ id: data.id }
			)}
		>
			Revision {item.revision} · {item.date ?? 'Baseline'}
		</a>
	{/each}
</nav>
{#if !browser}
	<p class="mt-6 rounded-xl border border-slate-200 bg-white p-4 wrap-anywhere sm:p-5">
		{data.revision
			? 'No family memberships were recorded in this revision.'
			: 'Generate a baseline from Roster exports to browse families.'}
	</p>
{:else if !family}
	<form
		method="GET"
		class="mt-6 rounded-xl border border-slate-200 bg-white p-4 wrap-anywhere sm:p-5"
	>
		{#if browser.school}<h2 class="mb-3 font-semibold">{browser.school.name} · School families</h2>
			<input type="hidden" name="school" value={browser.school.id} />{/if}
		<input type="hidden" name="revision" value={data.revision} />
		{#each ['scope', 'asOf'] as key (key)}
			{#if contextQuery.has(key)}<input
					type="hidden"
					name={key}
					value={contextQuery.get(key)}
				/>{/if}
		{/each}
		<div class="flex items-end gap-3">
			<label class="grow text-sm font-medium">
				Find a family
				<input
					class="form-input"
					name="q"
					placeholder="Name, ID, email or school"
					value={browser.query}
				/>
			</label>
			<button class="primary-button">Search</button>
			<a
				class="mb-2 text-sm font-semibold text-teal-800 hover:underline"
				href={resolve(`/districts/[id]/families?${contextQuery}`, { id: data.id })}
			>
				Clear
			</a>
		</div>
		<div class="mt-4 flex flex-wrap gap-4 text-sm">
			{#each Object.entries(browser.filters) as [key, title] (key)}
				<label class="flex items-center gap-2">
					<input
						type="checkbox"
						name={key}
						checked={browser.active.includes(key)}
						class="rounded border-slate-300 text-teal-800 focus:ring-teal-700"
					/>{title}
				</label>
			{/each}
		</div>
	</form>
	<h2 class="my-4 font-semibold">
		{browser.total}
		{browser.total === 1 ? 'family' : 'families'} found
	</h2>
	<div class="grid gap-3 sm:grid-cols-2">
		{#each browser.matches as match (match.id)}
			<a
				class="rounded-xl border border-slate-200 bg-white p-4 wrap-anywhere hover:border-teal-700 sm:p-5"
				href={resolve(`/districts/[id]/families?${href(match.id)}`, { id: data.id })}
			>
				<div class="flex justify-between gap-2">
					<strong class="text-teal-800">Family {match.id} →</strong><span
						class="text-sm text-slate-600"
					>
						{label(match.composition)}
					</span>
				</div>
				<p class="mt-2">{match.names.join(', ')}</p>
				<p class="mt-1 text-sm text-slate-600">{match.schools.join(' · ')}</p>
			</a>
		{/each}
	</div>
	<div class="mt-4 flex justify-between">
		{#if browser.offset > 0}<a
				class="text-sm font-semibold text-teal-800 hover:underline"
				href={resolve(
					`/districts/[id]/families?${href(undefined, undefined, browser.offset - browser.limit)}`,
					{ id: data.id }
				)}
			>
				← Previous
			</a>{/if}
		{#if browser.offset + browser.limit < browser.total}<a
				class="ml-auto text-sm font-semibold text-teal-800 hover:underline"
				href={resolve(
					`/districts/[id]/families?${href(undefined, undefined, browser.offset + browser.limit)}`,
					{ id: data.id }
				)}
			>
				Next →
			</a>{/if}
	</div>
{:else}
	<div class="mt-6 flex flex-wrap items-center gap-3">
		<a
			class="text-sm font-semibold text-teal-800 hover:underline"
			href={resolve(`/districts/[id]/families?${href()}`, { id: data.id })}
		>
			← Results
		</a>
		<h2 class="text-xl font-bold wrap-anywhere">Family {family.id}</h2>
		<span class="rounded-full bg-teal-100 px-3 py-1 text-xs font-semibold text-teal-900">
			{label(family.composition)}
		</span>
	</div>
	<div class="mt-4 grid items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
		<section
			class="rounded-xl border border-slate-200 bg-white p-4 wrap-anywhere sm:p-5"
			aria-label="Relationship diagram"
		>
			<h3 class="font-semibold">Direct relationships</h3>
			<p class="mt-1 mb-4 text-sm text-slate-600">
				Students share a primary family. Lines show individual adult contacts.
			</p>
			{#each family.students as student (student.id)}
				<div
					class="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-2 border-t border-slate-200 py-3"
				>
					{@render node(student)}
					<div class="grid gap-2">
						{#each student.contacts as contact (contact.adultId)}
							<div class="grid grid-cols-2 items-center gap-2">
								<div class="text-center text-xs text-slate-700">
									{label(contact.relationship)}
									<div class="my-1 h-px bg-teal-600"></div>
									{contact.guardian === undefined
										? 'Guardianship unknown'
										: contact.guardian
											? 'Guardian'
											: 'Non-guardian'}
								</div>
								{@render node(contact.adult)}
							</div>
						{:else}
							<p class="pl-4 text-sm text-slate-500">No direct contacts</p>
						{/each}
					</div>
				</div>
			{/each}
			<h3 class="border-t border-slate-200 pt-4 font-semibold">Adult members</h3>
			<div class="mt-2 flex flex-wrap gap-3">
				{#each family.adults as adult (adult.id)}
					<a
						class="text-sm font-semibold text-teal-800 hover:underline"
						href={resolve(`/districts/[id]/families?${href(family.id, adult.id)}`, { id: data.id })}
					>
						{adult.name}
					</a>
				{:else}None{/each}
			</div>
		</section>
		<aside
			id="profile"
			class="rounded-xl border border-slate-200 bg-white p-4 wrap-anywhere sm:p-5"
			aria-label="Member profile"
		>
			{#if person}
				{@const student = family.students.find((s) => s.id === person?.id)}
				<p class="text-xs font-bold tracking-wider text-teal-800 uppercase">
					{student ? 'Student' : 'Adult'} profile
				</p>
				<h3 class="mt-2 text-lg font-bold">{person.name}</h3>
				<p class="text-sm text-slate-600">
					{person.id}{person.grades?.length ? ' · Grade ' + person.grades.join(', ') : ''}
				</p>
				<p class="text-sm">{person.email ?? ''}</p>
				<h4 class="mt-5 font-semibold">School roles</h4>
				{#each person.roles as role (role.sourcedId)}
					<div class="mt-2 border-t border-slate-200 pt-2 text-sm">
						<a
							class="text-sm font-semibold text-teal-800 hover:underline"
							href={resolve(
								`/districts/[id]/families?${contextQuery}&school=${encodeURIComponent(role.orgSourcedId)}`,
								{ id: data.id }
							)}
						>
							{role.school}
						</a>
						<p>{label(role.role)} · {role.roleType}</p>
						{#if role.beginDate || role.endDate}<p class="text-xs text-slate-600">
								{role.beginDate ?? '…'} – {role.endDate ?? 'present'}
							</p>{/if}
					</div>
				{:else}None{/each}
				<h4 class="mt-5 font-semibold">
					{student ? 'Siblings' : 'Linked students in this family'}
				</h4>
				{#each family.students.filter( (s) => (student ? s.id !== student.id : s.contacts.some((c) => c.adultId === person?.id)) ) as child (child.id)}
					<a
						class="mt-1 block text-sm font-semibold text-teal-800 hover:underline"
						href={resolve(`/districts/[id]/families?${href(family.id, child.id)}`, { id: data.id })}
					>
						{child.name}
					</a>
				{:else}None{/each}
				{#if family.memberships.length > 1}
					<h4 class="mt-5 font-semibold">Other families</h4>
					{#each family.memberships.filter((id) => id !== family?.id) as id (id)}
						<a
							class="block text-sm font-semibold text-teal-800 hover:underline"
							href={resolve(`/districts/[id]/families?${href(id, person.id)}`, { id: data.id })}
						>
							Family {id}
						</a>
					{/each}
				{/if}
			{:else}
				<h3 class="font-semibold">Member profile</h3>
				<p class="mt-2 text-sm text-slate-600">
					Select a student or adult to inspect their school roles and family connections.
				</p>
			{/if}
		</aside>
	</div>
	{#if form?.error}<p class="mt-4 text-red-800" role="alert">{form.error}</p>{/if}
	{#if data.revisions[0]?.revision === data.revision && data.schools.length && family.students.length}
		<section class="mt-4 rounded-xl border border-slate-200 bg-white p-5">
			{#if form?.preview}
				<section aria-label="Scenario preview">
					<h3 class="font-semibold">Scenario preview · {form.preview.effectiveDate}</h3>
					{#if form.preview.pair}
						{@const pair = form.preview.pair}
						{@const student = family.students.find((s) => s.id === pair.studentId)}
						{@const adult = family.adults.find((a) => a.id === pair.adultId)}
						{@const before = student?.contacts.find((c) => c.adultId === pair.adultId)}
						<p class="mt-3 font-semibold">{adult?.name} · {student?.name}</p>
						<p class="text-sm">{linkSummary(before)} → {linkSummary(pair.after)}</p>
						{#if !form.preview.changes.length}<p class="text-sm text-slate-600">
								No exported rows change.
							</p>{/if}
					{:else}
						<p class="mt-3 text-sm">
							The new student shares {family.students[0]?.name}’s surname and contacts, including
							their relationship labels and guardianship settings.
						</p>
					{/if}
					<ScenarioChanges changes={form.preview.changes} />
					<form method="POST" class="mt-4 flex gap-3">
						<input type="hidden" name="token" value={form.preview.token} />
						<button class="primary-button">Save roster scenario</button>
						<a
							class="secondary-button"
							href={resolve(`/districts/[id]/families?${href(family.id, person?.id)}`, {
								id: data.id
							})}
						>
							Cancel
						</a>
					</form>
				</section>
			{:else}
				<form method="POST">
					<input type="hidden" name="revision" value={data.revision} />
					<h3 class="font-semibold">Family scenario</h3>
					<label class="mt-3 block max-w-xs text-sm font-medium">
						Effective date<input class="form-input" type="date" name="effectiveDate" required />
					</label>
					<h4 class="mt-4 font-semibold">Sibling arrival</h4>
					<p class="text-sm text-slate-600">
						The new student shares {family.students[0]?.name}’s surname and contacts.
					</p>
					<div class="mt-3 flex flex-wrap items-end gap-3">
						<label class="text-sm font-medium">
							School and grade<select name="placement" class="form-input">
								{#each data.schools as school (school.grade + ':' + school.schoolId)}<option
										value={school.grade + ':' + school.schoolId}
									>
										{school.name} · Grade {school.grade}
									</option>{/each}
							</select>
						</label>
						<button class="primary-button" name="action" value="arrival">
							Preview sibling arrival
						</button>
					</div>
					{#if family.adults.length}
						<h4 class="mt-5 border-t border-slate-200 pt-4 font-semibold">Relationship change</h4>
						<div class="mt-3 flex flex-wrap items-end gap-3 text-sm font-medium">
							<label>
								Student<select class="form-input" name="studentId">
									{#each family.students as child (child.id)}<option value={child.id}>
											{child.name} · {child.id}
										</option>{/each}
								</select>
							</label>
							<label>
								Adult<select class="form-input" name="adultId">
									{#each family.adults as adult (adult.id)}<option value={adult.id}>
											{adult.name} · {adult.id}
										</option>{/each}
								</select>
							</label>
							<label>
								Relationship<select class="form-input" name="relationship">
									{#each ['parent', 'mother', 'father', 'adoptiveParent', 'stepmother', 'stepfather', 'stepparent', 'legalGuardian', 'fosterParent', 'grandmother', 'grandfather', 'grandparent', 'aunt', 'uncle', 'adultSibling', 'otherRelative', 'otherAdult', 'unknown'] as option (option)}<option
											value={option}
										>
											{label(option)}
										</option>{/each}
									<option value="remove">Remove contact</option>
								</select>
							</label>
							<label class="flex items-center gap-2 py-2">
								<input type="checkbox" name="guardian" />Guardian
							</label>
							<button class="primary-button" name="action" value="relationship">
								Preview relationship change
							</button>
						</div>
					{/if}
				</form>
			{/if}
		</section>
	{/if}
{/if}
{#snippet node(member: { id: string; name: string; schools: string[][] })}
	<a
		class="rounded-lg border border-slate-200 bg-slate-50 p-2 text-teal-900 hover:border-teal-700 aria-current:border-teal-700 aria-current:bg-teal-50"
		aria-current={person?.id === member.id ? 'true' : undefined}
		href={resolve(`/districts/[id]/families?${href(family?.id, member.id)}#profile`, {
			id: data.id
		})}
	>
		<strong class="block text-sm">{member.name}</strong>
		<span class="text-xs">{member.schools.map(([, name]) => name).join(' · ')}</span>
	</a>
{/snippet}
