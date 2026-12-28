// @vitest-environment jsdom

import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CartItemRow from "../src/posapp/components/pos/invoice/CartItemRow.vue";

const VTextFieldStub = defineComponent({
	name: "VTextField",
	props: {
		modelValue: { type: [String, Number], default: "" },
		disabled: { type: Boolean, default: false },
	},
	setup(props, { attrs }) {
		return () =>
			h("input", {
				...attrs,
				value: props.modelValue,
				disabled: props.disabled,
			});
	},
});

const VBtnStub = defineComponent({
	name: "VBtn",
	props: {
		disabled: { type: Boolean, default: false },
	},
	emits: ["click"],
	setup(props, { slots, emit }) {
		return () =>
			h(
				"button",
				{
					type: "button",
					disabled: props.disabled,
					onClick: (event: Event) => {
						if (!props.disabled) emit("click", event);
					},
				},
				slots.default?.(),
			);
	},
});

const cupItem = {
	item_code: "FRIES-R-BBQ-NORMAL",
	item_name: "Regular BBQ Fries Normal",
	qty: 1,
	rate: 79,
	discount_percentage: 0,
	discount_amount: 0,
	price_list_rate: 79,
	item_uoms: [{ uom: "Nos" }],
	uom: "Nos",
};

const addonItem = {
	item_code: "ADD-ON-CHEESE",
	item_name: "Add-on: Cheese",
	posa_addon_of: "ROW-CUP",
	qty: 1,
	rate: 15,
	discount_percentage: 0,
	discount_amount: 0,
	price_list_rate: 15,
	item_uoms: [{ uom: "Nos" }],
	uom: "Nos",
};

const mountRow = (item: Record<string, unknown>, propsOverrides: Record<string, unknown> = {}) =>
	mount(CartItemRow, {
		props: {
			item,
			visibleColumns: [{ key: "qty" }, { key: "actions" }],
			posProfile: { posa_allow_user_to_edit_item_discount: true },
			formatFloat: (value: unknown) => String(value ?? ""),
			formatCurrency: (value: unknown) => String(value ?? ""),
			currencySymbol: () => "Rs",
			isNumber: () => true,
			isNegative: (value: unknown) => Number(value) < 0,
			rowIndex: 0,
			...propsOverrides,
		},
		global: {
			components: {
				"v-text-field": VTextFieldStub,
				VTextField: VTextFieldStub,
				"v-btn": VBtnStub,
				VBtn: VBtnStub,
			},
			stubs: {
				"v-icon": true,
				VIcon: true,
				"v-select": true,
				VSelect: true,
				"v-chip": true,
				VChip: true,
			},
		},
	});

describe("CartItemRow add-on line", () => {
	beforeEach(() => {
		vi.stubGlobal("__", (value: string) => value);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("gives an add-on row the add-on class", () => {
		const wrapper = mountRow(addonItem);

		expect(wrapper.classes()).toContain("posa-cart-item-row--addon");
	});

	it("disables the quantity field of an add-on row", () => {
		const wrapper = mountRow(addonItem);

		const input = wrapper.get<HTMLInputElement>('input[inputmode="decimal"]');
		expect(input.element.disabled).toBe(true);
	});

	it("says in the name cell that an add-on row belongs to the item above", () => {
		const nameColumn = { visibleColumns: [{ key: "item_name" }] };
		const hiddenText = (item: Record<string, unknown>, props = {}) =>
			mountRow(item, { ...nameColumn, ...props })
				.findAll('[data-column-key="item_name"] .d-sr-only')
				.map((element) => element.text());

		expect(hiddenText(addonItem)).toEqual(["Add-on for the item above"]);
		expect(hiddenText(cupItem)).toEqual([]);
		expect(hiddenText({ ...addonItem, posa_addon_of: "" })).toEqual([]);
		expect(hiddenText({ ...addonItem, qty: -1 }, { isReturnInvoice: true })).toEqual([]);
	});

	it("sends remove-item from the delete button of an add-on row", async () => {
		const onRemoveItem = vi.fn();
		const wrapper = mountRow(addonItem, { onRemoveItem });

		await wrapper.get(".posa-cart-table__delete-btn").trigger("click");

		expect(onRemoveItem).toHaveBeenCalledTimes(1);
		expect(onRemoveItem).toHaveBeenCalledWith(addonItem);
	});

	it("keeps a normal row without the add-on class, with an enabled quantity field and a working delete button", async () => {
		const onRemoveItem = vi.fn();
		const wrapper = mountRow(cupItem, { onRemoveItem });

		expect(wrapper.classes()).not.toContain("posa-cart-item-row--addon");
		const input = wrapper.get<HTMLInputElement>('input[inputmode="decimal"]');
		expect(input.element.disabled).toBe(false);

		await wrapper.get(".posa-cart-table__delete-btn").trigger("click");

		expect(onRemoveItem).toHaveBeenCalledTimes(1);
		expect(onRemoveItem).toHaveBeenCalledWith(cupItem);
	});
});
