// @vitest-environment jsdom

import { defineComponent, h, reactive } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useItemAddition } from "../src/posapp/composables/pos/items/useItemAddition";
import { useUIStore } from "../src/posapp/stores/uiStore";

const GET_VARIANTS = "posawesome.posawesome.api.items.get_item_variants";
const TEMPLATE = "FRIES";
const LARGE_BBQ = "FRIES-L-BBQ-NORMAL";
const REGULAR_PLAIN = "FRIES-R-PLAIN-NORMAL";

const serverAnswer = {
	variants: [
		{
			item_code: LARGE_BBQ,
			item_name: "Large BBQ Fries Normal",
			variant_of: TEMPLATE,
			rate: 79,
			price_list_rate: 79,
			item_attributes: [
				{ attribute: "Size", attribute_value: "Large" },
				{ attribute: "Flavor", attribute_value: "BBQ" },
				{ attribute: "Amount", attribute_value: "Normal" },
			],
		},
		{
			item_code: REGULAR_PLAIN,
			item_name: "Regular Plain Fries Normal",
			variant_of: TEMPLATE,
			rate: 79,
			price_list_rate: 79,
			item_attributes: [
				{ attribute: "Size", attribute_value: "Regular" },
				{ attribute: "Flavor", attribute_value: "Plain" },
				{ attribute: "Amount", attribute_value: "Normal" },
			],
		},
	],
	attributes_meta: {
		Size: ["Large", "Regular"],
		Flavor: ["BBQ", "Plain"],
		Amount: ["Normal"],
	},
};

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const templateRow = () => ({
	item_code: TEMPLATE,
	item_name: "Fries",
	has_variants: 1,
	attributes: [
		{ name: "Size", attribute_name: "Size" },
		{ name: "Flavor", attribute_name: "Flavor" },
		{ name: "Amount", attribute_name: "Amount" },
	],
});

const fakeServer = (reply: (call: number) => Promise<unknown>) => {
	let calls = 0;
	return vi.fn(async (request: { method: string; args: { parent_item_code: string } }) => {
		if (request.method !== GET_VARIANTS || request.args.parent_item_code !== TEMPLATE) {
			throw new Error(`unexpected server call ${request.method}`);
		}
		calls += 1;
		return reply(calls);
	});
};

const openPicker = (items: any[]) =>
	useItemAddition().handleVariantItem(templateRow(), {
		items,
		pos_profile: { name: "POS-1", currency: "PHP", warehouse: "Stores - JP" },
		active_price_list: "Standard Selling",
		customer: "Walk-in",
		uiStore: useUIStore(),
	});

const variantCodes = (items: any[]) =>
	items.filter((item) => item.variant_of === TEMPLATE).map((item) => item.item_code);

const stubComponent = (name: string) =>
	defineComponent({
		name,
		inheritAttrs: false,
		setup(_props, { slots }) {
			return () => h("div", { class: name }, slots.default?.());
		},
	});

const pickerComponents = Object.fromEntries(
	[
		"v-row",
		"v-dialog",
		"v-card",
		"v-card-title",
		"v-spacer",
		"v-btn",
		"v-card-text",
		"v-container",
		"v-chip-group",
		"v-chip",
		"v-divider",
		"v-col",
		"v-img",
		"v-icon",
	].map((name) => [name, stubComponent(name)]),
);

describe("picker variants on each opening", () => {
	beforeEach(() => {
		(globalThis as any).__ = (text: string) => text;
		(globalThis as any).frappe = {
			call: vi.fn(async () => ({ message: [] })),
			datetime: { nowdate: () => "2026-12-28" },
		};
		setActivePinia(createPinia());
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("asks the server on each opening and passes the attribute values each time", async () => {
		const server = fakeServer(() => Promise.resolve({ message: copyOf(serverAnswer) }));
		(globalThis as any).frappe.call = server;
		const openVariants = vi.spyOn(useUIStore(), "openVariants");
		const items = reactive([templateRow()]);

		for (let opening = 0; opening < 3; opening += 1) {
			await openPicker(items);
		}

		expect(server).toHaveBeenCalledTimes(3);
		expect(openVariants.mock.calls.map(([data]) => data.attrsMeta)).toEqual([
			serverAnswer.attributes_meta,
			serverAnswer.attributes_meta,
			serverAnswer.attributes_meta,
		]);
		expect(variantCodes(items)).toEqual([LARGE_BBQ, REGULAR_PLAIN]);
	});

	it("shows the same option chips on each opening", async () => {
		(globalThis as any).frappe.call = fakeServer(() =>
			Promise.resolve({ message: copyOf(serverAnswer) }),
		);
		const { default: Variants } = await import("../src/posapp/components/pos/items/Variants.vue");
		const picker = mount(Variants as any, {
			global: {
				components: pickerComponents,
				directives: { intersect: {} },
				mocks: { __: (text: string) => text },
			},
		});
		const items = reactive([templateRow()]);
		const chips: number[] = [];

		for (let opening = 0; opening < 3; opening += 1) {
			await openPicker(items);
			await flushPromises();
			chips.push(picker.findAll(".v-chip").length);
			useUIStore().closeVariants();
			await flushPromises();
		}
		picker.unmount();

		expect(chips[0]).toBeGreaterThan(0);
		expect(chips).toEqual([chips[0], chips[0], chips[0]]);
	});

	it.each([
		["is rejected", () => Promise.reject(new Error("offline"))],
		[
			"gives no variants",
			() => Promise.resolve({ message: { variants: [], attributes_meta: {} } }),
		],
	])(
		"when the second server call %s, the picker keeps the template variants with no attribute values",
		async (_outcome, secondReply) => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			(globalThis as any).frappe.call = fakeServer((call) =>
				call === 1 ? Promise.resolve({ message: copyOf(serverAnswer) }) : secondReply(),
			);
			const openVariants = vi.spyOn(useUIStore(), "openVariants");
			const items = reactive([templateRow()]);

			await openPicker(items);
			await openPicker(items);

			const secondOpening = openVariants.mock.calls[1][0];
			expect(secondOpening.items.map((item: any) => item.item_code)).toEqual([
				LARGE_BBQ,
				REGULAR_PLAIN,
			]);
			expect(secondOpening.attrsMeta).toEqual({});
		},
	);

	it.each([
		{ loaded: [LARGE_BBQ], limit: 5_000 },
		{ loaded: [], limit: 20_000 },
	])("opens after $limit ms when the server gives no answer, with the loaded variants $loaded", async ({ loaded, limit }) => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		vi.spyOn(console, "error").mockImplementation(() => {});
		const server = fakeServer((call) =>
			call === 1 ? new Promise(() => {}) : Promise.resolve({ message: copyOf(serverAnswer) }),
		);
		(globalThis as any).frappe.call = server;
		const openVariants = vi.spyOn(useUIStore(), "openVariants");
		const items = reactive([
			templateRow(),
			...loaded.map((item_code) => ({ item_code, variant_of: TEMPLATE })),
		]);

		void openPicker(items);
		await vi.advanceTimersByTimeAsync(limit - 1);
		expect(openVariants).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(openVariants).toHaveBeenCalledTimes(1);
		expect(openVariants.mock.calls[0][0].items.map((item: any) => item.item_code)).toEqual(loaded);

		await openPicker(items);
		expect(openVariants.mock.calls[1][0].attrsMeta).toEqual(serverAnswer.attributes_meta);
		vi.useRealTimers();
	});

	it("ignores a tap while a server call runs, and opens again after that call ends", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		let answerFirstCall = () => {};
		const firstAnswer = new Promise<void>((resolve) => {
			answerFirstCall = resolve;
		});
		const server = fakeServer(async (call) => {
			if (call === 1) await firstAnswer;
			if (call === 3) throw new Error("offline");
			return { message: copyOf(serverAnswer) };
		});
		(globalThis as any).frappe.call = server;
		const openVariants = vi.spyOn(useUIStore(), "openVariants");
		const items = reactive([templateRow()]);

		const overlappingTaps = [openPicker(items), openPicker(items)];
		answerFirstCall();
		await Promise.all(overlappingTaps);
		expect(server).toHaveBeenCalledTimes(1);
		expect(openVariants).toHaveBeenCalledTimes(1);

		await openPicker(items);
		expect(server).toHaveBeenCalledTimes(2);
		expect(openVariants).toHaveBeenCalledTimes(2);

		await openPicker(items);
		await openPicker(items);
		expect(server).toHaveBeenCalledTimes(4);
		expect(openVariants).toHaveBeenCalledTimes(4);
		expect(openVariants.mock.calls[3][0].attrsMeta).toEqual(serverAnswer.attributes_meta);
	});
});
