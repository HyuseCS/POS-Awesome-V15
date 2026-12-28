// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";

import { useInvoiceItems } from "../src/posapp/composables/pos/invoice/useInvoiceItems";
import { useInvoiceStore } from "../src/posapp/stores/invoiceStore";
import { useUIStore } from "../src/posapp/stores/uiStore";

vi.mock("../src/offline/index", () => ({
	getCachedDeliveryCharges: vi.fn(() => []),
	saveDeliveryChargesCache: vi.fn(),
}));

const CUP_RATE = 79;
const ADDON_RATE = 15;

const cupLine = (rowId: string, qty: number, extra: Record<string, unknown> = {}) => ({
	posa_row_id: rowId,
	item_code: "FRIES-R-BBQ-NORMAL",
	item_name: "Regular BBQ Fries Normal",
	qty,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	rate: CUP_RATE,
	price_list_rate: CUP_RATE,
	base_rate: CUP_RATE,
	base_price_list_rate: CUP_RATE,
	is_stock_item: 0,
	item_uoms: [{ uom: "Nos", conversion_factor: 1 }],
	...extra,
});

const plainLine = (rowId: string) =>
	cupLine(rowId, 1, {
		item_code: "FRIES-R-PLAIN-NORMAL",
		item_name: "Regular Plain Fries Normal",
	});

const addonLine = (rowId: string, cupRowId: string, qty: number) => ({
	posa_row_id: rowId,
	posa_addon_of: cupRowId,
	item_code: "ADD-ON-CHEESE",
	item_name: "Add-on: Cheese",
	qty,
	uom: "Nos",
	stock_uom: "Nos",
	conversion_factor: 1,
	rate: ADDON_RATE,
	price_list_rate: ADDON_RATE,
	base_rate: ADDON_RATE,
	base_price_list_rate: ADDON_RATE,
	is_stock_item: 0,
	item_uoms: [{ uom: "Nos", conversion_factor: 1 }],
});

const setupCart = (lines: unknown[]) => {
	const store = useInvoiceStore();
	store.setItems(lines as any[]);
	const invoice = useInvoiceItems(ref("Invoice"));
	const line = (rowId: string) => store.itemsData.get(rowId) as any;
	const rowIds = () => store.items.map((item) => item.posa_row_id);
	return { store, invoice, line, rowIds };
};

const expectPair = (store: ReturnType<typeof useInvoiceStore>, qty: number) => {
	const cup = store.itemsData.get("CUP") as any;
	const addon = store.itemsData.get("ADD") as any;
	expect(cup.qty).toBe(qty);
	expect(addon.qty).toBe(qty);
	expect(store.grossTotal).toBe(qty * CUP_RATE + qty * ADDON_RATE);
};

describe("cup and add-on lines in the cart", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		(globalThis as any).__ = (text: string) => text;
		(globalThis as any).flt = (value: unknown, precision = 2) => {
			const numeric = Number(value || 0);
			return Number(numeric.toFixed(precision));
		};
		(globalThis as any).frappe = {
			call: vi.fn(async () => ({ message: [] })),
			datetime: { nowdate: () => "2026-12-28" },
			defaults: { get_default: () => "2" },
		};
		useUIStore().setPosProfile({
			name: "POS-1",
			currency: "PHP",
			posa_validate_stock: 0,
			posa_block_sale_beyond_available_qty: 0,
		} as any);
		useUIStore().setStockSettings({ allow_negative_stock: 0 } as any);
	});

	it("add_one takes the cup and its add-on from 1 to 2, with the add-on stock and amount", () => {
		const { store, invoice, line } = setupCart([
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD", "CUP", 1),
		]);
		expect(store.grossTotal).toBe(94);

		invoice.add_one(line("CUP"));

		expect(line("ADD")).toMatchObject({ qty: 2, stock_qty: 2, amount: 30 });
		expectPair(store, 2);
	});

	it("subtract_one takes the cup and its add-on from 2 to 1", () => {
		const { store, invoice, line } = setupCart([
			cupLine("CUP", 2, { _has_addons: true }),
			addonLine("ADD", "CUP", 2),
		]);

		invoice.subtract_one(line("CUP"));

		expectPair(store, 1);
	});

	it("setFormatedQty takes the cup and its add-on from 1 to 2", () => {
		const { store, invoice, line } = setupCart([
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD", "CUP", 1),
		]);

		invoice.setFormatedQty(line("CUP"), "qty", null, false, 2);

		expectPair(store, 2);
	});

	it("updateItemWithTotals takes the cup and its add-on from 1 to 2", () => {
		const { store } = setupCart([
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD", "CUP", 1),
		]);

		store.updateItemWithTotals("CUP", (cup: any) => {
			cup.qty = 2;
			cup.amount = 2 * CUP_RATE;
		});

		expectPair(store, 2);
	});

	it("a changed add-on quantity goes back to the quantity of its cup", () => {
		const { store, invoice, line } = setupCart([
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD", "CUP", 1),
		]);

		invoice.setFormatedQty(line("ADD"), "qty", null, false, 3);

		expectPair(store, 1);
	});

	it("removing the cup removes its add-on and keeps the other lines", () => {
		const { store, rowIds } = setupCart([
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD", "CUP", 1),
			plainLine("PLAIN"),
		]);

		store.removeItemByRowId("CUP");

		expect(rowIds()).toEqual(["PLAIN"]);
		expect(store.grossTotal).toBe(CUP_RATE);
	});

	it("removing the add-on keeps the cup and clears its add-on mark", () => {
		const { store, line, rowIds } = setupCart([
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD", "CUP", 1),
		]);

		store.removeItemByRowId("ADD");

		expect(rowIds()).toEqual(["CUP"]);
		expect(line("CUP").qty).toBe(1);
		expect(line("CUP")._has_addons).toBeFalsy();
		expect(store.grossTotal).toBe(CUP_RATE);
	});

	it("moving the cup to the top moves its add-on directly after it", () => {
		const { store, rowIds } = setupCart([
			plainLine("PLAIN"),
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD", "CUP", 1),
		]);

		store.moveRowToTop("CUP");

		expect(rowIds()).toEqual(["CUP", "ADD", "PLAIN"]);
		expect(store.grossTotal).toBe(CUP_RATE + ADDON_RATE + CUP_RATE);
	});

	it("a draft list keeps each add-on with its cup, drops an orphan, and sets the cup mark", () => {
		const { store, line, rowIds } = setupCart([
			addonLine("ADD", "CUP", 1),
			cupLine("CUP", 2),
			addonLine("ORPHAN", "GONE", 1),
		]);

		expect(rowIds()).toEqual(["CUP", "ADD"]);
		expect(line("ADD").qty).toBe(2);
		expect(line("CUP")._has_addons).toBe(true);
		expect(store.grossTotal).toBe(2 * CUP_RATE + 2 * ADDON_RATE);
	});

	it("moving the cup with two add-ons to the top keeps both after it, and a quantity change takes both to 3", () => {
		const { store, line, rowIds } = setupCart([
			plainLine("PLAIN"),
			cupLine("CUP", 1, { _has_addons: true }),
			addonLine("ADD-1", "CUP", 1),
			{ ...addonLine("ADD-2", "CUP", 1), item_code: "ADD-ON-SOUR-CREAM", item_name: "Add-on: Sour Cream" },
		]);

		store.moveRowToTop("CUP");

		expect(rowIds()).toEqual(["CUP", "ADD-1", "ADD-2", "PLAIN"]);
		expect(store.grossTotal).toBe(CUP_RATE + ADDON_RATE + ADDON_RATE + CUP_RATE);

		store.updateItemWithTotals("CUP", (cup: any) => {
			cup.qty = 3;
			cup.amount = 3 * CUP_RATE;
		});

		expect(line("ADD-1").qty).toBe(3);
		expect(line("ADD-2").qty).toBe(3);
		expect(store.grossTotal).toBe(3 * CUP_RATE + 3 * ADDON_RATE + 3 * ADDON_RATE + CUP_RATE);
	});

	it("negative lines of a return do not change", () => {
		const { store, line, rowIds } = setupCart([
			cupLine("CUP", -1, { _has_addons: true }),
			addonLine("ADD", "CUP", -1),
		]);

		store.touch();

		expect(rowIds()).toEqual(["CUP", "ADD"]);
		expect(line("CUP").qty).toBe(-1);
		expect(line("ADD").qty).toBe(-1);
		expect(store.grossTotal).toBe(-CUP_RATE - ADDON_RATE);

		store.updateItemWithTotals("CUP", (cup: any) => {
			cup.qty = -2;
			cup.amount = -2 * CUP_RATE;
		});

		expect(line("CUP").qty).toBe(-2);
		expect(line("ADD").qty).toBe(-1);
		expect(store.grossTotal).toBe(-2 * CUP_RATE - ADDON_RATE);
	});
});
