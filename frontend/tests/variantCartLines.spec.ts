// @vitest-environment jsdom

import { defineComponent, h } from "vue";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { add_item } from "../src/posapp/components/pos/invoice_utils/actions";
import { useInvoiceStore } from "../src/posapp/stores/invoiceStore";

const cup = (code: string) => ({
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

const quantities = (lines: any[]) =>
	Object.fromEntries(lines.map((line) => [line.item_code, line.qty]));

describe("picker taps on the cart", () => {
	beforeEach(() => {
		(globalThis as any).__ = (text: string) => text;
		(globalThis as any).frappe = {
			call: vi.fn(async () => ({ message: [] })),
			datetime: { nowdate: () => "2026-12-28" },
		};
		setActivePinia(createPinia());
	});

	for (const pause of [0, 120]) {
		it(`keeps one cart line per choice after Cheese, BBQ, Cheese, BBQ with a ${pause} ms pause`, async () => {
			const invoice = mountInvoice();

			for (const code of ["CHEESE", "BBQ", "CHEESE", "BBQ"]) {
				await invoice.onAddItem(cup(code));
				if (pause > 0) {
					await new Promise((resolve) => setTimeout(resolve, pause));
				}
			}

			expect(invoice.items).toHaveLength(2);
			expect(quantities(invoice.items)).toEqual({ CHEESE: 2, BBQ: 2 });
		});
	}
});
