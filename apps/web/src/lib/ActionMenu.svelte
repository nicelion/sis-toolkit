<script lang="ts">
	import { tick } from 'svelte';

	type Action = {
		label: string;
		onSelect: () => void | Promise<void>;
		destructive?: boolean;
		opensDialog?: boolean;
	};

	let { label, actions }: { label: string; actions: readonly Action[] } = $props();
	const menuId = $props.id();
	let container = $state<HTMLDivElement>();
	let trigger = $state<HTMLButtonElement>();
	let menu = $state<HTMLDivElement>();
	let open = $state(false);

	function menuItems() {
		return Array.from(menu?.querySelectorAll('button') ?? []);
	}

	async function openMenu(focusLast = false) {
		open = true;
		await tick();
		const items = menuItems();
		(focusLast ? items.at(-1) : items[0])?.focus();
	}

	function closeMenu(restoreFocus = false) {
		open = false;
		if (restoreFocus) trigger?.focus();
	}

	function handleMenuKeys(event: KeyboardEvent) {
		if (event.key === 'Escape' || event.key === 'Tab') {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
			}
			closeMenu(true);
			return;
		}

		const items = menuItems();
		const index = items.findIndex((item) => item === event.target);
		if (index < 0) return;
		let next: number;
		switch (event.key) {
			case 'ArrowDown':
				next = (index + 1) % items.length;
				break;
			case 'ArrowUp':
				next = (index + items.length - 1) % items.length;
				break;
			case 'Home':
				next = 0;
				break;
			case 'End':
				next = items.length - 1;
				break;
			default:
				return;
		}
		event.preventDefault();
		items[next]?.focus();
	}
</script>

<svelte:window
	onpointerdown={(event: PointerEvent) => {
		if (open && event.target instanceof Node && !container?.contains(event.target)) closeMenu();
	}}
/>

<div
	class="relative shrink-0"
	bind:this={container}
	onfocusout={(event) => {
		if (open && !container?.contains(event.relatedTarget as Node | null)) closeMenu();
	}}
>
	<button
		type="button"
		class="inline-flex size-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-950 aria-expanded:bg-slate-100"
		bind:this={trigger}
		aria-label={label}
		aria-haspopup="menu"
		aria-expanded={open}
		aria-controls={open ? menuId : undefined}
		onclick={() => (open ? closeMenu(true) : openMenu())}
		onkeydown={(event) => {
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				void openMenu(event.key === 'ArrowUp');
			}
		}}
	>
		<span aria-hidden="true" class="flex flex-col gap-0.5">
			<span class="size-[3px] rounded-full bg-current"></span>
			<span class="size-[3px] rounded-full bg-current"></span>
			<span class="size-[3px] rounded-full bg-current"></span>
		</span>
	</button>
	{#if open}
		<div
			id={menuId}
			class="absolute top-full right-0 z-10 mt-1 min-w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
			role="menu"
			aria-label={label}
			bind:this={menu}
		>
			{#each actions as action (action.label)}
				<button
					type="button"
					role="menuitem"
					tabindex="-1"
					aria-haspopup={action.opensDialog ? 'dialog' : undefined}
					class="block w-full rounded-md px-3 py-2 text-left text-sm font-medium focus-visible:-outline-offset-2 {action.destructive
						? 'text-red-800 hover:bg-red-50 focus-visible:bg-red-50'
						: 'text-slate-800 hover:bg-slate-100 focus-visible:bg-slate-100'}"
					onkeydown={handleMenuKeys}
					onclick={() => {
						closeMenu(true);
						return action.onSelect();
					}}
				>
					{action.label}
				</button>
			{/each}
		</div>
	{/if}
</div>
