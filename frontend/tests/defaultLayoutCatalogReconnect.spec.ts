// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { flushPromises, shallowMount } from "@vue/test-utils";

const network = vi.hoisted(() => {
	(globalThis as any).__ = (value: string) => value;
	(globalThis as any).frappe = {
		datetime: { nowdate: () => "2026-11-07" },
		session: { user: "cashier@example.com" },
		boot: { sysdefaults: {}, website_settings: {} },
		call: async () => ({ message: null }),
	};
	return { serverOnline: null as null | { value: boolean } };
});

vi.mock("../src/posapp/composables/runtime/useNetworkLifecycle", () => ({
	useNetworkLifecycle: ({ serverOnline }: { serverOnline: { value: boolean } }) => {
		network.serverOnline = serverOnline;
		return { start: () => undefined, stop: () => undefined, retry: async () => undefined };
	},
}));

vi.mock("../src/posapp/composables/core/useRtl", () => ({
	useRtl: () => ({ isRtl: false, rtlStyles: {}, rtlClasses: [] }),
}));

vi.mock("../src/posapp/components/Navbar.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/pos/shell/ClosingDialog.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/ui/LoadingOverlay.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/ui/UpdatePrompt.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/ui/SafeRefreshDialog.vue", () => ({ default: { render: () => null } }));

// The .cts query lets Vite 5 resolve the layout's ".js" imports of .ts files, drop it when Vitest uses Vite 6
import DefaultLayout from "../src/posapp/layouts/DefaultLayout.vue?resolve-as.cts";
import { useItemsStore } from "../src/posapp/stores/itemsStore";

describe("DefaultLayout item catalog after a reconnect", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("loads the missing catalog when the server comes online, not when it goes away", async () => {
		const pinia = createPinia();
		setActivePinia(pinia);
		const load = vi.spyOn(useItemsStore(), "loadMissingCatalog").mockResolvedValue(undefined as any);
		const wrapper = shallowMount(DefaultLayout, {
			global: { plugins: [pinia], mocks: { __: (value: string) => value } },
		});
		await flushPromises();
		expect(load).not.toHaveBeenCalled();

		network.serverOnline!.value = true;
		await flushPromises();
		expect(load).toHaveBeenCalledTimes(1);

		network.serverOnline!.value = false;
		await flushPromises();
		expect(load).toHaveBeenCalledTimes(1);
		wrapper.unmount();
	});
});
