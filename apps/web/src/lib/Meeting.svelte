<script lang="ts">
	import type { Offering } from './offering-plan';
	import { parseCourseSubjects } from './district-profile';
	let {
		id,
		meeting = $bindable(),
		label
	}: { id?: string; meeting: Offering['meeting']; label: string } = $props();
	function change(key: 'weekdays' | 'cycleDays' | 'period', value: string) {
		const values = parseCourseSubjects(value);
		const next = {
			...meeting,
			[key]: !values.length
				? undefined
				: key === 'period'
					? value.trim()
					: key === 'weekdays'
						? values.map(Number)
						: values
		};
		meeting = Object.values(next).some(Boolean) ? next : undefined;
	}
</script>

<div class="grid gap-2 sm:grid-cols-3">
	<label>
		{label} period<input
			{id}
			class="form-input"
			value={meeting?.period ?? ''}
			onchange={(e) => change('period', e.currentTarget.value)}
		/>
	</label>
	<label>
		{label} weekdays<input
			class="form-input"
			placeholder="1, 2, 3, 4, 5"
			value={meeting?.weekdays?.join(', ') ?? ''}
			onchange={(e) => change('weekdays', e.currentTarget.value)}
		/>
	</label>
	<label>
		{label} cycle days<input
			class="form-input"
			placeholder="A, B"
			value={meeting?.cycleDays?.join(', ') ?? ''}
			onchange={(e) => change('cycleDays', e.currentTarget.value)}
		/>
	</label>
</div>
