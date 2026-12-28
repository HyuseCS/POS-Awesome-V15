// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useInvoiceStore } from "../src/posapp/stores/invoiceStore";
import { useInvoiceOffers } from "../src/posapp/composables/pos/invoice/useInvoiceOffers";

const createCartItem = () => ({
	item_code: "dis-water",
	item_name: "DIS WATER",
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	qty: 25,
	rate: 20,
	price_list_rate: 20,
	base_rate: 20,
	base_price_list_rate: 20,
	discount_amount: 0,
	base_discount_amount: 0,
	discount_percentage: 0,
	posa_row_id: "row-dis-water",
	posa_offers: "[]",
});

describe("useInvoiceOffers", () => {
	beforeEach(() => {
		(window as any).__ = (text: string) => text;
		(window as any).frappe = {
			datetime: {
				nowdate: () => "2026-05-13",
			},
		};
		(globalThis as any).frappe = (window as any).frappe;
		(globalThis as any).flt = vi.fn((value: any, precision = 2) => {
			const numeric = Number.parseFloat(String(value));
			return Number.isFinite(numeric) ? Number(numeric.toFixed(precision)) : 0;
		});
		setActivePinia(createPinia());
	});

	it("refreshes active sale totals when an item price offer changes the item rate", async () => {
		const invoiceStore = useInvoiceStore();
		const offers = useInvoiceOffers();
		invoiceStore.addItem(createCartItem());

		expect(invoiceStore.grossTotal).toBe(500);

		await offers.handleUpdateInvoiceOffers([
			{
				name: "DIS-WATER-QTY-25",
				row_id: "offer-dis-water",
				offer: "Item Price",
				apply_on: "Item Code",
				items: JSON.stringify(["row-dis-water"]),
				discount_type: "Rate",
				rate: 12.345,
				offer_applied: true,
			},
		]);

		expect(invoiceStore.items[0].rate).toBe(12.35);
		expect(invoiceStore.items[0].amount).toBe(308.75);
		expect(invoiceStore.grossTotal).toBe(308.75);
		expect((globalThis as any).flt).toHaveBeenCalled();
	});

	it("gives a free add-on on its own line, not on the cup of the paid add-on", async () => {
		const invoiceStore = useInvoiceStore();
		const offers = useInvoiceOffers();
		const paidAddon = {
			...createCartItem(),
			item_code: "ADD-ON-CHEESE",
			item_name: "Add-on: Cheese",
			qty: 3,
			posa_row_id: "row-addon",
			posa_addon_of: "row-cup",
		};
		invoiceStore.addItems([
			{ ...createCartItem(), item_code: "FRIES-R-BBQ", qty: 3, posa_row_id: "row-cup" },
			paidAddon,
		]);

		await offers.handleUpdateInvoiceOffers([
			{
				name: "FREE-ADD-ON",
				row_id: "offer-free-addon",
				offer: "Give Product",
				apply_on: "Item Code",
				items: JSON.stringify(["row-cup"]),
				give_item: "ADD-ON-CHEESE",
				given_qty: 1,
				discount_type: "Discount Percentage",
				discount_percentage: 100,
				offer_applied: true,
			},
		]);

		const freeLines = invoiceStore.items.filter((item: any) => item.is_free_item);
		expect(freeLines).toHaveLength(1);
		expect(freeLines[0].qty).toBe(1);
		expect(freeLines[0].posa_addon_of).toBeUndefined();
		expect(invoiceStore.itemsData.get("row-addon")).toMatchObject({
			qty: 3,
			posa_addon_of: "row-cup",
		});

		invoiceStore.removeItemByRowId("row-cup");
		expect(invoiceStore.items.map((item: any) => item.is_free_item)).toEqual([1]);
	});
});
