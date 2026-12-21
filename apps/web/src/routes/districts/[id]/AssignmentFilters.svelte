<script lang="ts">
	import { page } from '$app/state';
</script>

<fieldset class="flex flex-wrap gap-3 text-sm font-semibold">
	<legend class="mb-2">Current assignments</legend>
	<label>
		<input type="checkbox" name="ended" checked={page.url.searchParams.has('ended')} /> Include ended
	</label>
	<label>
		<input type="checkbox" name="upcoming" checked={page.url.searchParams.has('upcoming')} /> Include
		upcoming
	</label>
</fieldset>
