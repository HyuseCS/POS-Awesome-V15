// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { components, createVuetify, directives } from "vuetify/dist/vuetify.js";

import ItemsTable from "../src/posapp/components/pos/invoice/ItemsTable.vue";
import { useInvoiceStore } from "../src/posapp/stores/invoiceStore";

vi.mock("../src/posapp/components/pos/invoice/ItemSalesHistoryModal.vue", () => ({
	default: { name: "ItemSalesHistoryModal", render: () => null },
}));

const line = (rowId: string, name: string, qty: number, rate: number, extra = {}) => ({
	posa_row_id: rowId,
	item_code: rowId,
	item_name: name,
	qty,
	rate,
	amount: qty * rate,
	...extra,
});

const headers = [
	{ title: "Name", key: "item_name", align: "start", sortable: true, required: true },
	{ title: "QTY", key: "qty", align: "center", required: true },
	{ title: "Rate", key: "rate", align: "center", required: true },
	{ title: "Amount", key: "amount", align: "center", required: true },
];

let wrapper: any;

const rowOrder = () =>
	wrapper
		.findAll("tr.posa-cart-item-row")
		.map((row: any) => row.attributes("data-testid").replace("cart-row-", ""));

const header = (title: string) => wrapper.findAll("th").find((cell: any) => cell.text() === title);

describe("cart table order", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.stubGlobal("__", (text: string) => text);
		vi.stubGlobal("frappe", { datetime: { nowdate: () => "2026-12-28" } });
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				unobserve() {}
				disconnect() {}
			},
		);
		useInvoiceStore().setItems([
			line("CUP-B", "Regular Cheese Fries", 2, 119),
			line("ADD-B", "Add-on: BBQ", 2, 15, { posa_addon_of: "CUP-B" }),
			line("CUP-A", "Regular BBQ Fries", 1, 79),
			line("ADD-A", "Add-on: Sour Cream", 1, 20, { posa_addon_of: "CUP-A" }),
		]);
		const text = (value: unknown) => String(value ?? "");
		wrapper = mount(ItemsTable as any, {
			attachTo: document.body,
			props: { headers, formatFloat: text, formatCurrency: text, currencySymbol: () => "" },
			global: {
				plugins: [createVuetify({ components, directives })],
				mocks: { __: (value: string) => value },
			},
		});
	});

	afterEach(() => {
		wrapper.unmount();
		vi.unstubAllGlobals();
	});

	it.each(["Name", "QTY", "Rate", "Amount"])(
		"a tap on the header %s leaves each add-on after its cup",
		async (title) => {
			await flushPromises();
			const order = ["CUP-B", "ADD-B", "CUP-A", "ADD-A"];
			expect(rowOrder()).toEqual(order);

			for (let taps = 0; taps < 2; taps += 1) {
				await header(title).trigger("click");
				await flushPromises();
				expect(rowOrder()).toEqual(order);
			}
		},
	);
});
