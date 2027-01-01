<script lang="ts">
	import type { PageData } from './$types';
	type Browser = NonNullable<NonNullable<PageData['dashboard']>['browser']>;
	let { records }: { records: NonNullable<Browser['raw']> } = $props();
	let feedback = $state('');
	async function copy(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			feedback = 'Copied ' + value;
		} catch {
			feedback = 'Select the value to copy it manually.';
		}
	}
</script>

<div class="grid gap-4 text-sm wrap-anywhere">
	{#each records as record, index (index)}
		<section class="rounded-xl border border-slate-200 bg-white p-5">
			<h2 class="text-lg font-semibold">{record.file} · Record {index + 1}</h2>
			<dl class="mt-3 divide-y divide-slate-100">
				{#each Object.entries(record.row) as [field, value] (field)}
					<div class="grid gap-2 py-2 sm:grid-cols-[12rem_1fr]">
						<dt class="font-medium text-slate-600">{field}</dt>
						<dd class="flex flex-wrap items-center gap-3">
							<code class="whitespace-pre-wrap select-all">
								{typeof value === 'string' ? value : JSON.stringify(value)}
							</code>
							{#if /sourcedId$/i.test(field) && typeof value === 'string'}
								<button
									class="font-semibold text-teal-800 hover:underline"
									aria-label={'Copy ' + field}
									onclick={() => copy(value)}
								>
									Copy
								</button>
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/each}
	<p
		role="status"
		class="sticky bottom-4 w-fit rounded bg-slate-900 px-3 py-2 text-white empty:hidden"
	>
		{feedback}
	</p>
</div>
