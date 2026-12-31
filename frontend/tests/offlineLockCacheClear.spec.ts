// @vitest-environment jsdom

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { forceClearAllCache, initPromise } from "../src/offline/db";
import { clearAllCaches } from "../src/utils/clearAllCaches";

const lockKey = "posa_offline_lock_v1:Main%20POS";

describe("offline terminal lock when the cache is cleared", () => {
	beforeEach(async () => {
		await initPromise;
		vi.spyOn(console, "log").mockImplementation(() => undefined);
		localStorage.clear();
		localStorage.setItem(lockKey, "true");
		localStorage.setItem("posa_items_cache", "old");
	});

	it.each([
		{ path: "the browser shortcut", clear: () => clearAllCaches({ confirmBeforeClear: false }) },
		{ path: "the Clear Cache button", clear: () => forceClearAllCache() },
	])("stays after $path", async ({ clear }) => {
		await clear();

		expect(localStorage.getItem(lockKey)).toBe("true");
		expect(localStorage.getItem("posa_items_cache")).toBeNull();
	});
});
