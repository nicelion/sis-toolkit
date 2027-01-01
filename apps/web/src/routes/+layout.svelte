<script lang="ts">
	import './layout.css';
	import { resolve } from '$app/paths';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<header class="border-b border-slate-200 bg-white">
	<div class="mx-auto flex min-h-16 max-w-5xl items-center gap-4 px-5 sm:px-8">
		<a class="font-semibold tracking-tight text-slate-950 hover:text-teal-800" href={resolve('/')}>
			OneRoster
		</a>
		<span class="border-l border-slate-200 pl-4 text-sm text-slate-600">
			Local ingestion harness
		</span>
	</div>
</header>

<main class="mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
	{@render children()}
</main>
