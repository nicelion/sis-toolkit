<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	let template = $state('');
	let profile = $derived(data.saved.find((item) => item.id === template)?.profile);
	function mapping(labels?: Record<string, string> | false) {
		return Object.entries(labels || {})
			.map(([key, value]) => key + '=' + value)
			.join('\n');
	}
	const references: Record<string, string> = {
		userSourcedId: 'users.csv',
		agentSourcedIds: 'users.csv',
		orgSourcedId: 'orgs.csv',
		primaryOrgSourcedId: 'orgs.csv',
		schoolSourcedId: 'orgs.csv',
		courseSourcedId: 'courses.csv',
		classSourcedId: 'classes.csv',
		termSourcedIds: 'academicSessions.csv',
		schoolYearSourcedId: 'academicSessions.csv'
	};
</script>

<svelte:head><title>Exchange profiles | OneRoster</title></svelte:head>
<a
	class="text-teal-800"
	href={resolve(`/districts/[id]/exports?revision=${data.revision}`, { id: data.id })}
>
	← Roster exports
</a>
<h1 class="mt-4 text-3xl font-bold">Exchange profiles</h1>
<p class="my-3">
	Revision {data.revision} · Each save creates a separate bulk ZIP from the same roster.
</p>
<form method="POST" class="grid gap-4 rounded-xl border border-slate-200 bg-white p-5">
	<div class="grid gap-4 sm:grid-cols-3">
		<label>
			Start from<select class="form-input" bind:value={template}>
				<option value="">Default settings</option>
				{#each data.saved as item (item.id)}<option value={item.id}>
						{item.name} · r{item.revision} · {item.id.slice(0, 8)}
					</option>{/each}
			</select>
		</label>
		<label>Profile name<input class="form-input" required name="name" /></label>
		<label>
			Elementary classes<select name="elementary" class="form-input">
				{#each ['both', 'subjects', 'homeroom'] as choice (choice)}<option
						value={choice}
						selected={(profile?.elementary ?? 'both') === choice}
					>
						{choice}
					</option>{/each}
			</select>
		</label>
	</div>
	{#key template}
		<div class="grid gap-3 text-sm sm:grid-cols-3">
			<label>
				<input type="checkbox" name="dates" checked={profile?.dates !== false} /> Include dates
			</label>
			<label>
				<input type="checkbox" name="periods" checked={profile?.periods !== false} /> Include periods
			</label>
			<label>
				<input type="checkbox" name="specials" checked={profile?.specials !== false} /> Related arts
			</label>
			<label>
				<input type="checkbox" name="district" checked={profile?.courseOwner === 'district'} /> District-owned
				courses
			</label>
			<label>
				<input
					type="checkbox"
					name="persistent"
					checked={profile?.courseIdentity === 'persistent'}
				/> Persistent courses
			</label>
			<label>
				<input type="checkbox" name="metadata" checked={profile?.metadata} /> Include metadata
			</label>
		</div>
		<p class="text-sm">
			Enter one source=receiver pair per line. Leave blank to keep the original labels.
		</p>
		<div class="grid gap-3 text-sm sm:grid-cols-3">
			<label>
				Period labels<textarea
					class="form-input"
					name="labels"
					placeholder="1=Morning"
					value={mapping(profile?.periods)}></textarea>
			</label>
			<label>
				Organization roles<textarea
					class="form-input"
					name="roles"
					placeholder="siteAdministrator=principal"
					value={mapping(profile?.roles)}></textarea>
			</label>
			<label>
				Enrollment roles<textarea
					class="form-input"
					name="enrollmentRoles"
					placeholder="teacher=proctor"
					value={mapping(profile?.enrollmentRoles)}></textarea>
			</label>
		</div>
	{/key}
	<button class="primary-button justify-self-start">Save profile and ZIP</button>
	{#if form?.error}<p role="alert">{form.error}</p>{/if}
</form>
{#if data.current.length > 2}
	<form class="my-4 flex flex-wrap items-end gap-3">
		<input type="hidden" name="revision" value={data.revision} />
		{#if data.person}<input type="hidden" name="person" value={data.person} />{/if}
		{#if data.section}<input type="hidden" name="section" value={data.section} />{/if}
		{#each ['left', 'right'] as side, index (side)}
			<label>
				Profile {index + 1}<select class="form-input" name={side}>
					{#each data.current as item (item.id)}<option
							value={item.id}
							selected={data.comparison[index]?.id === item.id}
						>
							{item.name} · {item.id.slice(0, 8)}
						</option>{/each}
				</select>
			</label>
		{/each}
		<button class="secondary-button">Compare</button>
	</form>
{/if}
{#if data.records.length}
	<h2 class="mt-5 font-bold">
		Internal {data.person ? 'person' : 'section'} · {data.person ?? data.section}
	</h2>
	<details>
		<summary>Snapshot records ({data.records.length})</summary>
		<pre class="overflow-auto text-xs">{JSON.stringify(
				data.records.map((r) => r.source),
				null,
				2
			)}</pre>
	</details>
{:else}
	<p class="mt-4">
		Open a person or section on the <a
			class="text-teal-800 underline"
			href={resolve(`/districts/[id]?revision=${data.revision}`, { id: data.id })}
		>
			dashboard
		</a> and choose Inspect exchange to compare records.
	</p>
{/if}
<div class="mt-4 grid gap-4 md:grid-cols-2">
	{#each data.comparison as item (item.id)}
		{@const params = { id: data.id, exportId: item.id }}
		<section
			aria-label={item.name}
			class="min-w-0 rounded-xl border border-slate-200 bg-white p-4 text-sm wrap-anywhere"
		>
			<h2 class="text-lg font-bold">{item.name}</h2>
			<div class="my-3 flex flex-wrap gap-4 text-teal-800 underline">
				<a href={resolve('/districts/[id]/exports/[exportId]', params)}>CSV preview</a>
				<a href={resolve('/districts/[id]/exports/[exportId]/download', params)}>
					Download {item.name}
				</a>
			</div>
			<details>
				<summary>Saved settings</summary>
				<pre class="overflow-auto text-xs">{JSON.stringify(item.profile, null, 2)}</pre>
			</details>
			{#each item.records as record (record.file + record.sourcedId)}
				<div class="mt-4 border-t border-slate-200 pt-3">
					<h3 class="font-semibold">{record.file} · {record.sourcedId}</h3>
					{#if record.omissions.length}<p class="text-amber-800">
							Omitted {record.omissions.join(', ')}
						</p>{/if}
					{#each record.rows as row (row.sourcedId)}
						<a
							class="text-teal-800 underline"
							href={resolve(
								`/districts/[id]/exports/[exportId]?file=${record.file}&q=${encodeURIComponent(row.sourcedId)}`,
								params
							)}
						>
							View {row.sourcedId} in CSV
						</a>
						<dl class="grid grid-cols-2 text-xs">
							{#each Object.entries(row) as [field, value] (field)}
								<dt class="text-slate-600">{field}</dt>
								<dd class="font-mono whitespace-pre-wrap">
									{#if value && references[field]}{#each value.split(',') as ref, i (i)}{i
												? ','
												: ''}<a
												class="text-teal-800 underline"
												href={resolve(
													`/districts/[id]/exports/[exportId]?file=${references[field]}&q=${encodeURIComponent(ref)}`,
													params
												)}
											>
												{ref}
											</a>{/each}{:else}{value}{/if}
								</dd>
							{/each}
						</dl>
					{/each}
				</div>
			{/each}
		</section>
	{/each}
</div>
