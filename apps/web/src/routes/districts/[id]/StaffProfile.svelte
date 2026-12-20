<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let {
		staff,
		id,
		selection
	}: { staff: NonNullable<Browser['staff']>; id: string; selection: (scope: string) => string } =
		$props();
</script>

<h2 class="text-2xl font-bold">{staff.user.givenName} {staff.user.familyName}</h2>
<div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-5 text-sm wrap-anywhere">
	<p>Email {staff.user.email || '—'}</p>
	<p>Username {staff.user.username}</p>
	<p>sourcedId <code>{staff.user.sourcedId}</code></p>
</div>
<h3 class="text-lg font-semibold">Staff roles and other responsibilities</h3>
{#each staff.roles as role (role.sourcedId)}
	<div class="grid gap-1 rounded-xl border border-slate-200 bg-white p-4 text-sm wrap-anywhere">
		{#if role.school}
			<a
				class="font-semibold text-teal-800 hover:underline"
				href={resolve(`/districts/[id]?${selection(role.orgSourcedId)}`, { id })}
			>
				{role.organization}
			</a>
		{:else}
			<strong>{role.organization}</strong>
		{/if}
		<p>{role.label} · {role.roleType}</p>
		<p>{role.status} · From {role.beginDate ?? 'unknown'} · Until {role.endDate ?? 'open'}</p>
	</div>
{/each}
