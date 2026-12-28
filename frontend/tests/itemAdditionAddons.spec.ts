// @vitest-environment jsdom

import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { add_item } from "../src/posapp/components/pos/invoice_utils/actions";
import { useInvoiceStore } from "../src/posapp/stores/invoiceStore";

const BBQ = "FRIES-R-BBQ-NORMAL";
const PLAIN = "FRIES-R-PLAIN-NORMAL";
const CHEESE = "ADD-ON-CHEESE";
const SOUR = "ADD-ON-SOUR-CREAM";

const cup = (code: string, addons?: unknown[]) => ({
	item_code: code,
	item_name: code,
	code,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	qty: 1,
	rate: 79,
	price_list_rate: 79,
	base_rate: 79,
	base_price_list_rate: 79,
	actual_qty: 0,
	is_stock_item: 0,
	has_batch_no: 0,
	has_serial_no: 0,
	item_uoms: [{ uom: "Nos", conversion_factor: 1 }],
	...(addons ? { _addons: addons } : {}),
});

const addon = (code: string) => ({
	...cup(code),
	rate: 15,
	price_list_rate: 15,
	base_rate: 15,
	base_price_list_rate: 15,
});

const mountInvoice = () =>
	mount(
		defineComponent({
			setup() {
				return { invoiceStore: useInvoiceStore() };
			},
			data: () => ({
				new_line: false,
				packed_items: [],
				expanded: [],
				isReturnInvoice: false,
				stock_settings: {},
				invoiceType: "Invoice",
				pos_profile: { name: "POS-1", warehouse: "Stores - JP", currency: "PHP" },
			}),
			computed: {
				items: {
					get(this: any) {
						return this.invoiceStore.items;
					},
					set(this: any, value: any[]) {
						this.invoiceStore.setItems(value);
					},
				},
			},
			methods: {
				onAddItem(this: any, item: any) {
					return add_item(this, item);
				},
			},
			render: () => h("div"),
		}),
	).vm as any;

const lines = (invoice: any) => invoice.items.map((row: any) => `${row.item_code}x${row.qty}`);

const cupRows = (invoice: any) => invoice.items.filter((row: any) => !row.posa_addon_of);

const expectAddonLinesAfterTheirCup = (rows: any[]) => {
	rows.forEach((row, index) => {
		if (!row.posa_addon_of) return;
		const cupRow = rows[index - 1];
		expect(cupRow?.posa_row_id).toBe(row.posa_addon_of);
		expect(row.qty).toBe(cupRow.qty);
	});
};

describe("cups with add-ons in the cart", () => {
	beforeEach(() => {
		(globalThis as any).__ = (text: string) => text;
		(globalThis as any).frappe = {
			call: vi.fn(async () => ({ message: [] })),
			datetime: { nowdate: () => "2026-12-28" },
		};
		setActivePinia(createPinia());
	});

	it("a cup with two add-ons makes three lines in order, with the add-on lines after the cup", async () => {
		const invoice = mountInvoice();

		await invoice.onAddItem(cup(BBQ, [addon(CHEESE), addon(SOUR)]));

		expect(lines(invoice)).toEqual([`${BBQ}x1`, `${CHEESE}x1`, `${SOUR}x1`]);
		const [cupRow, cheese, sour] = invoice.items;
		expect(cupRow).not.toHaveProperty("_addons");
		expect(cheese.posa_addon_of).toBe(cupRow.posa_row_id);
		expect(sour.posa_addon_of).toBe(cupRow.posa_row_id);
		expect(new Set(invoice.items.map((row: any) => row.posa_row_id)).size).toBe(3);
	});

	it("a cup with an add-on stays on its own line after a plain cup of the same item", async () => {
		const invoice = mountInvoice();

		await invoice.onAddItem(cup(BBQ));
		await invoice.onAddItem(cup(BBQ, [addon(CHEESE)]));

		expect(invoice.items).toHaveLength(3);
		expect(cupRows(invoice).map((row: any) => row.qty)).toEqual([1, 1]);
		expectAddonLinesAfterTheirCup(invoice.items);
	});

	it("a cup with an add-on stays on its own line before a plain cup of the same item", async () => {
		const invoice = mountInvoice();

		await invoice.onAddItem(cup(BBQ, [addon(CHEESE)]));
		await invoice.onAddItem(cup(BBQ));

		expect(invoice.items).toHaveLength(3);
		expect(cupRows(invoice).map((row: any) => row.qty)).toEqual([1, 1]);
		expectAddonLinesAfterTheirCup(invoice.items);
	});

	it("a cup with an add-on stays on its own line in the same tick as a plain cup", async () => {
		const invoice = mountInvoice();

		await Promise.all([
			invoice.onAddItem(cup(BBQ)),
			invoice.onAddItem(cup(BBQ, [addon(CHEESE)])),
			invoice.onAddItem(cup(BBQ)),
		]);

		expect(invoice.items).toHaveLength(3);
		expect(cupRows(invoice).map((row: any) => row.qty).sort()).toEqual([1, 2]);
		expectAddonLinesAfterTheirCup(invoice.items);
	});

	it("two cups with the same add-on stay on separate lines", async () => {
		const invoice = mountInvoice();

		await invoice.onAddItem(cup(BBQ, [addon(CHEESE)]));
		await invoice.onAddItem(cup(BBQ, [addon(CHEESE)]));

		expect(invoice.items).toHaveLength(4);
		expect(cupRows(invoice).map((row: any) => row.qty)).toEqual([1, 1]);
		expectAddonLinesAfterTheirCup(invoice.items);
		const cheeseRows = invoice.items.filter((row: any) => row.item_code === CHEESE);
		expect(new Set(cheeseRows.map((row: any) => row.posa_addon_of)).size).toBe(2);
	});

	it("two cups with no add-ons still merge into one line", async () => {
		const invoice = mountInvoice();

		await invoice.onAddItem(cup(PLAIN));
		await invoice.onAddItem(cup(PLAIN));

		expect(lines(invoice)).toEqual([`${PLAIN}x2`]);
	});

	it("a plain cup, a cup with an add-on and a plain cup again make two cup lines", async () => {
		const invoice = mountInvoice();

		await invoice.onAddItem(cup(BBQ));
		await invoice.onAddItem(cup(BBQ, [addon(CHEESE)]));
		await invoice.onAddItem(cup(BBQ));

		expect(invoice.items).toHaveLength(3);
		const plainRow = cupRows(invoice).find(
			(row: any) => !invoice.items.some((other: any) => other.posa_addon_of === row.posa_row_id),
		);
		expect(plainRow?.qty).toBe(2);
		expect(cupRows(invoice).map((row: any) => row.qty).sort()).toEqual([1, 2]);
		expectAddonLinesAfterTheirCup(invoice.items);
	});
});
