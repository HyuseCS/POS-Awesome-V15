// @vitest-environment jsdom

import { defineComponent, h, inject, provide, reactive } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { components as vuetifyComponents, createVuetify } from "vuetify/dist/vuetify.js";

import Variants from "../src/posapp/components/pos/items/Variants.vue";
import { useItemAddition } from "../src/posapp/composables/pos/items/useItemAddition";
import { useUIStore } from "../src/posapp/stores/uiStore";

const GET_VARIANTS = "posawesome.posawesome.api.items.get_item_variants";
const GET_DETAIL = "posawesome.posawesome.api.items.get_item_detail";
const TEMPLATE = "FRIES";
const CHEESE = "ADD-ON-CHEESE";
const BBQ_ADDON = "ADD-ON-BBQ";
const SOUR = "ADD-ON-SOUR-CREAM";

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const attributes = (size: string, flavor: string) => [
	{ attribute: "Size", attribute_value: size },
	{ attribute: "Flavor", attribute_value: flavor },
	{ attribute: "Amount", attribute_value: "Normal" },
];

const variant = (
	code: string,
	name: string,
	size: string,
	flavor: string,
	allowedAddons: string[],
) => ({
	item_code: code,
	item_name: name,
	variant_of: TEMPLATE,
	rate: 79,
	price_list_rate: 79,
	item_attributes: attributes(size, flavor),
	allowed_addons: allowedAddons,
});

const addonRow = (code: string, name: string) => ({
	item_code: code,
	item_name: name,
	price_list_rate: 15,
	rate: 15,
	currency: "PHP",
});

const serverAnswer = (
	addons = [
		addonRow(CHEESE, "Add-on: Cheese"),
		addonRow(BBQ_ADDON, "Add-on: BBQ"),
		addonRow(SOUR, "Add-on: Sour Cream"),
	],
) => ({
	variants: [
		variant("FRIES-R-BBQ-NORMAL", "Regular BBQ Fries Normal", "Regular", "BBQ", [CHEESE, SOUR]),
		variant("FRIES-L-BBQ-NORMAL", "Large BBQ Fries Normal", "Large", "BBQ", [CHEESE]),
		variant("FRIES-R-CHEESE-NORMAL", "Regular Cheese Fries Normal", "Regular", "Cheese", [BBQ_ADDON, SOUR]),
		variant("FRIES-R-PLAIN-NORMAL", "Regular Plain Fries Normal", "Regular", "Plain", []),
	],
	attributes_meta: {
		Size: ["Large", "Regular"],
		Flavor: ["BBQ", "Cheese", "Plain"],
		Amount: ["Normal"],
	},
	addons,
});

let answer: any;

const installServer = () => {
	const call = vi.fn(async (request: { method: string; args: any }) => {
		if (request.method === GET_VARIANTS) {
			if (request.args.parent_item_code !== TEMPLATE) {
				throw new Error(`unexpected parent ${request.args.parent_item_code}`);
			}
			return { message: copyOf(answer) };
		}
		if (request.method === GET_DETAIL) {
			return { message: { price_list_rate: 79, rate: 79, currency: "PHP" } };
		}
		throw new Error(`unexpected server call ${request.method}`);
	});
	(globalThis as any).frappe = { call, datetime: { nowdate: () => "2026-12-28" } };
};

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

const openPicker = async (items: any[], template: any = templateRow()) => {
	await useItemAddition().handleVariantItem(template, {
		items,
		pos_profile: { name: "POS-1", currency: "PHP", warehouse: "Stores - JP", selling_price_list: "Standard Selling" },
		active_price_list: "Standard Selling",
		customer: "Walk-in",
		uiStore: useUIStore(),
	});
	await flushPromises();
};

const chipGroupKey = Symbol("chip-group");

const VChipGroup = defineComponent({
	name: "VChipGroup",
	props: { modelValue: { default: undefined } },
	emits: ["update:modelValue"],
	setup(props, { slots, emit }) {
		provide(chipGroupKey, {
			select(value: unknown) {
				if (Array.isArray(props.modelValue)) {
					emit(
						"update:modelValue",
						props.modelValue.includes(value)
							? props.modelValue.filter((entry) => entry !== value)
							: [...props.modelValue, value],
					);
					return;
				}
				emit("update:modelValue", props.modelValue === value ? undefined : value);
			},
		});
		return () => h("div", { class: "v-chip-group" }, slots.default?.());
	},
});

const VChip = defineComponent({
	name: "VChip",
	props: { value: { default: undefined } },
	setup(props, { slots }) {
		const group = inject<{ select: (value: unknown) => void } | null>(chipGroupKey, null);
		return () =>
			h("div", { class: "v-chip", onClick: () => group?.select(props.value) }, slots.default?.());
	},
});

const VDialog = defineComponent({
	name: "VDialog",
	props: { modelValue: { type: Boolean, default: false } },
	setup(props, { slots }) {
		return () =>
			props.modelValue
				? h("div", { class: "v-dialog" }, slots.default?.())
				: h("div", { class: "v-dialog-closed" });
	},
});

const plainStub = (name: string, tag = "div") =>
	defineComponent({
		name,
		setup(_props, { slots }) {
			return () => h(tag, { class: name }, slots.default?.());
		},
	});

const pickerComponents = {
	"v-row": plainStub("v-row"),
	"v-dialog": VDialog,
	"v-card": plainStub("v-card"),
	"v-card-title": plainStub("v-card-title"),
	"v-spacer": plainStub("v-spacer"),
	"v-btn": plainStub("v-btn", "button"),
	"v-card-text": plainStub("v-card-text"),
	"v-container": plainStub("v-container"),
	"v-chip-group": VChipGroup,
	"v-chip": VChip,
	"v-divider": plainStub("v-divider"),
	"v-col": plainStub("v-col"),
	"v-img": plainStub("v-img"),
	"v-icon": plainStub("v-icon", "i"),
};

const mounted: Array<{ unmount: () => void }> = [];

const mountPicker = (realComponents = {}, plugins: any[] = []) => {
	const eventBus = { emit: vi.fn() };
	const picker = mount(Variants as any, {
		global: {
			components: { ...pickerComponents, ...realComponents },
			plugins,
			directives: { intersect: {} },
			mocks: { __: (text: string) => text },
			config: { globalProperties: { eventBus } },
		},
	});
	mounted.push(picker);
	return { picker, eventBus };
};

const chips = (picker: any) => picker.findAll(".v-chip");

const chipLabels = (picker: any) => chips(picker).map((chip: any) => chip.text());

const addonChipLabels = (picker: any) =>
	chipLabels(picker).filter((label: string) => label.includes("Add-on:"));

const chipNamed = (picker: any, text: string) => {
	const found = chips(picker).find((chip: any) => chip.text() === text);
	expect(found, `chip "${text}"`).toBeDefined();
	return found as any;
};

const addonChip = (picker: any, name: string) => {
	const found = chips(picker).find((chip: any) => chip.text().includes(name));
	expect(found, `add-on chip "${name}"`).toBeDefined();
	return found as any;
};

const cardTitles = (picker: any) =>
	picker.findAll(".variant-card").map((card: any) => card.attributes("title"));

const cardNamed = (picker: any, title: string) => {
	const found = picker.findAll(".variant-card").find((card: any) => card.attributes("title") === title);
	expect(found, `card "${title}"`).toBeDefined();
	return found as any;
};

const closeButton = (picker: any) => {
	const found = picker.findAll("button").find((button: any) => button.text() === "Close");
	expect(found, "Close button").toBeDefined();
	return found as any;
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

const tap = async (element: any) => {
	await element.trigger("click");
	await settle();
	await flushPromises();
};

const addItemPayloads = (eventBus: { emit: ReturnType<typeof vi.fn> }) =>
	eventBus.emit.mock.calls
		.filter(([name]: [string]) => name === "add_item")
		.map(([, payload]: [string, any]) => payload);

const holdPrices = () => {
	const frappe = (globalThis as any).frappe;
	const answerNow = frappe.call;
	const held: Array<() => void> = [];
	frappe.call = vi.fn((request: { method: string; args: any }) =>
		request.method === GET_DETAIL
			? new Promise((resolve) => held.push(() => resolve(answerNow(request))))
			: answerNow(request),
	);
	return {
		release: async () => {
			held.splice(0).forEach((resolve) => resolve());
			await settle();
			await flushPromises();
		},
	};
};

const MAX_VARIANT_CALLS = 10;

const serveVariants = (reply: (calls: number) => Promise<any>) => {
	const frappe = (globalThis as any).frappe;
	const answerNow = frappe.call;
	let calls = 0;
	frappe.call = vi.fn((request: { method: string; args: any }) => {
		if (request.method !== GET_VARIANTS) return answerNow(request);
		calls += 1;
		return calls > MAX_VARIANT_CALLS ? new Promise(() => {}) : reply(calls);
	});
	return () => calls;
};

describe("picker add-on choices", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		(globalThis as any).__ = (text: string) => text;
		answer = serverAnswer();
		installServer();
	});

	afterEach(() => {
		mounted.splice(0).forEach((wrapper) => wrapper.unmount());
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("marks a chosen option chip and a chosen add-on chip, and no other chip", async () => {
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				unobserve() {}
				disconnect() {}
			},
		);
		const { VChip: RealChip, VChipGroup: RealChipGroup } = vuetifyComponents;
		const { picker } = mountPicker({ "v-chip": RealChip, "v-chip-group": RealChipGroup }, [
			createVuetify(),
		]);
		await openPicker(reactive([templateRow()]) as any[]);
		const selectedLabels = () =>
			picker.findAll(".v-chip--selected").map((chip: any) => chip.text());
		const checkedLabels = () =>
			chips(picker)
				.filter((chip: any) => {
					const mark = chip.find(".v-chip__filter");
					return mark.exists() && mark.element.style.display !== "none";
				})
				.map((chip: any) => chip.text());
		expect(selectedLabels()).toEqual([]);
		expect(checkedLabels()).toEqual([]);

		await tap(chipNamed(picker, "BBQ"));
		expect(selectedLabels()).toEqual(["BBQ"]);
		expect(checkedLabels()).toEqual(["BBQ"]);
		expect(chipNamed(picker, "Clear").find(".v-chip__filter").exists()).toBe(false);

		await tap(addonChip(picker, "Add-on: Cheese"));
		expect(selectedLabels()).toEqual(["BBQ", addonChip(picker, "Add-on: Cheese").text()]);
		expect(checkedLabels()).toEqual(selectedLabels());
	});

	it("shows the add-on chips on opening, after BBQ and after Plain", async () => {
		const { picker } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);

		expect(addonChipLabels(picker)).toHaveLength(3);
		expect(addonChip(picker, "Add-on: Cheese").text()).toBe("Add-on: Cheese +15 PHP");

		await tap(chipNamed(picker, "BBQ"));
		expect(addonChipLabels(picker)).toHaveLength(2);
		expect(addonChipLabels(picker).some((label: string) => label.includes("Add-on: BBQ"))).toBe(false);

		await tap(chipNamed(picker, "Plain"));
		expect(addonChipLabels(picker)).toHaveLength(0);
	});

	it("shows only the cards that allow every chosen add-on", async () => {
		const { picker } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);
		expect(cardTitles(picker)).toHaveLength(4);

		await tap(addonChip(picker, "Add-on: Cheese"));
		expect(cardTitles(picker)).toEqual(["Regular BBQ Fries Normal", "Large BBQ Fries Normal"]);

		await tap(addonChip(picker, "Add-on: Sour Cream"));
		expect(cardTitles(picker)).toEqual(["Regular BBQ Fries Normal"]);
	});

	it("sends the chosen add-ons in _addons with the tapped card", async () => {
		const { picker, eventBus } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);

		await tap(addonChip(picker, "Add-on: Cheese"));
		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));

		expect(addItemPayloads(eventBus)).toHaveLength(1);
		const [payload] = addItemPayloads(eventBus);
		expect(payload.code).toBe("FRIES-R-BBQ-NORMAL");
		expect(payload._addons.map((addon: any) => addon.item_code)).toEqual([CHEESE]);
	});

	it("drops a chosen add-on that the chosen flavor does not allow", async () => {
		const { picker, eventBus } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);

		await tap(addonChip(picker, "Add-on: Cheese"));
		await tap(chipNamed(picker, "Plain"));
		expect(addonChipLabels(picker)).toHaveLength(0);

		await tap(cardNamed(picker, "Regular Plain Fries Normal"));

		expect(addItemPayloads(eventBus)).toHaveLength(1);
		expect(addItemPayloads(eventBus)[0]).not.toHaveProperty("_addons");
	});

	it("a close adds nothing to the cart, and the next opening starts with no add-on chosen", async () => {
		const { picker, eventBus } = mountPicker();
		const items = reactive([templateRow()]) as any[];
		await openPicker(items);

		await tap(addonChip(picker, "Add-on: Cheese"));
		await tap(closeButton(picker));
		expect(addItemPayloads(eventBus)).toHaveLength(0);

		await openPicker(items);
		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));

		expect(addItemPayloads(eventBus)).toHaveLength(1);
		expect(addItemPayloads(eventBus)[0]).not.toHaveProperty("_addons");
	});

	it("with no add-ons on the server, no add-on chip shows and a tap sends no _addons", async () => {
		answer = serverAnswer([]);
		const { picker, eventBus } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);

		expect(addonChipLabels(picker)).toHaveLength(0);
		expect(cardTitles(picker)).toHaveLength(4);

		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));

		expect(addItemPayloads(eventBus)).toHaveLength(1);
		expect(addItemPayloads(eventBus)[0]).not.toHaveProperty("_addons");
	});

	it("two taps on the same add-on chip leave it not chosen", async () => {
		const { picker, eventBus } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);

		await tap(addonChip(picker, "Add-on: Cheese"));
		await tap(addonChip(picker, "Add-on: Cheese"));
		expect(cardTitles(picker)).toHaveLength(4);

		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));

		expect(addItemPayloads(eventBus)).toHaveLength(1);
		expect(addItemPayloads(eventBus)[0]).not.toHaveProperty("_addons");
	});

	it("two different add-ons that one card allows reach _addons one time each", async () => {
		const { picker, eventBus } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);

		await tap(addonChip(picker, "Add-on: Cheese"));
		await tap(addonChip(picker, "Add-on: Sour Cream"));
		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));

		expect(addItemPayloads(eventBus)).toHaveLength(1);
		const [payload] = addItemPayloads(eventBus);
		expect(payload._addons.map((addon: any) => addon.item_code).sort()).toEqual([CHEESE, SOUR]);
	});

	it("a double tap on a card sends one cup with its add-ons", async () => {
		const prices = holdPrices();
		const { picker, eventBus } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);
		await tap(addonChip(picker, "Add-on: Cheese"));

		const card = cardNamed(picker, "Regular BBQ Fries Normal");
		await card.trigger("click");
		await card.trigger("click");
		await prices.release();

		expect(addItemPayloads(eventBus)).toHaveLength(1);
		expect(addItemPayloads(eventBus)[0]._addons).toHaveLength(1);
	});

	it("a close during the price call adds nothing and leaves the next opening open", async () => {
		const prices = holdPrices();
		const { picker, eventBus } = mountPicker();
		const items = reactive([templateRow()]) as any[];
		await openPicker(items);

		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));
		await tap(closeButton(picker));
		await openPicker(items);
		await prices.release();

		expect(addItemPayloads(eventBus)).toHaveLength(0);
		expect(useUIStore().variantsDialog).toBe(true);
		expect(cardTitles(picker)).toHaveLength(4);
	});

	it("the same card can be added again from a new opening", async () => {
		const { picker, eventBus } = mountPicker();
		const items = reactive([templateRow()]) as any[];

		await openPicker(items);
		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));
		expect(useUIStore().variantsDialog).toBe(false);

		await openPicker(items);
		await tap(cardNamed(picker, "Regular BBQ Fries Normal"));

		expect(addItemPayloads(eventBus)).toHaveLength(2);
		expect(useUIStore().variantsDialog).toBe(false);
	});

	it("shows the cards and the add-ons after one failed call, with no flood of calls", async () => {
		const variantCalls = serveVariants(async (calls) => {
			if (calls === 1) throw new Error("no connection");
			return { message: copyOf(answer) };
		});
		const { picker } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);
		await settle();

		expect(variantCalls()).toBeLessThanOrEqual(3);
		expect(cardTitles(picker)).toHaveLength(4);
		expect(addonChipLabels(picker)).toHaveLength(3);
	});

	it("a late variants answer for a closed picker leaves the next picker as it is", async () => {
		let sendShirts: (answer: any) => void = () => {};
		serveVariants(async (calls) => {
			if (calls === 1) throw new Error("no connection");
			if (calls === 2) return new Promise((resolve) => (sendShirts = resolve));
			return { message: copyOf(answer) };
		});
		const { picker } = mountPicker();
		const items = reactive([templateRow()]) as any[];
		await openPicker(items, { item_code: "SHIRT", item_name: "Shirt", has_variants: 1 });
		await tap(closeButton(picker));
		await openPicker(items);
		await tap(chipNamed(picker, "BBQ"));
		const labels = chipLabels(picker);
		const cards = cardTitles(picker);
		expect(labels).toContain("Regular");
		expect(cards).toEqual(["Regular BBQ Fries Normal", "Large BBQ Fries Normal"]);

		sendShirts({
			message: {
				variants: [
					{ ...variant("SHIRT-RED", "Red Shirt", "Small", "None", []), variant_of: "SHIRT" },
				],
				attributes_meta: { Colour: ["Red"] },
				addons: [],
			},
		});
		await settle();
		await flushPromises();

		expect(chipLabels(picker)).toEqual(labels);
		expect(cardTitles(picker)).toEqual(cards);
	});

	it("late price answers for a closed picker add no cards to the next picker", async () => {
		serveVariants(async (calls) => {
			if (calls === 1) throw new Error("no connection");
			return { message: copyOf(answer) };
		});
		const prices = holdPrices();
		const { picker } = mountPicker();
		const items = reactive([templateRow()]) as any[];
		await openPicker(items);
		await tap(closeButton(picker));
		await openPicker(items);
		const labels = chipLabels(picker);
		expect(cardTitles(picker)).toHaveLength(4);

		await prices.release();

		expect(cardTitles(picker)).toHaveLength(4);
		expect(chipLabels(picker)).toEqual(labels);
	});

	it("does not ask again and again when the server has no variants", async () => {
		const variantCalls = serveVariants(async () => ({
			message: { variants: [], attributes_meta: {}, addons: [] },
		}));
		const { picker } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);
		await settle();

		expect(variantCalls()).toBeLessThanOrEqual(3);
		expect(cardTitles(picker)).toHaveLength(0);
	});

	it("a change in an item keeps the chosen option and its cards", async () => {
		const { picker } = mountPicker();
		await openPicker(reactive([templateRow()]) as any[]);
		await tap(chipNamed(picker, "BBQ"));
		const bbqCards = ["Regular BBQ Fries Normal", "Large BBQ Fries Normal"];
		expect(cardTitles(picker)).toEqual(bbqCards);

		useUIStore().variantsData.items[0].actual_qty = 5;
		await flushPromises();
		expect(cardTitles(picker)).toEqual(bbqCards);
		await settle();
		expect(cardTitles(picker)).toEqual(bbqCards);
	});

	it("gives each opening the add-ons of its own server answer", async () => {
		const openVariants = vi.spyOn(useUIStore(), "openVariants");
		const items = reactive([templateRow()]) as any[];
		const first = serverAnswer();
		answer = first;
		await openPicker(items);

		const second = serverAnswer([addonRow(SOUR, "Add-on: Sour Cream")]);
		answer = second;
		await openPicker(items);

		expect(openVariants.mock.calls[0][0].addons).toEqual(first.addons);
		expect(openVariants.mock.calls[1][0].addons).toEqual(second.addons);
	});
});
