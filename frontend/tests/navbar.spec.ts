// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import { enableAutoUnmount, flushPromises, shallowMount } from "@vue/test-utils";

vi.mock("../src/posapp/composables/core/useRtl", () => ({
	useRtl: () => ({
		isRtl: false,
		rtlStyles: {},
		rtlClasses: [],
	}),
}));

vi.mock("../src/offline/index", () => ({
	forceClearAllCache: vi.fn(async () => undefined),
	isOffline: vi.fn(() => false),
}));

vi.mock("../src/utils/clearAllCaches", () => ({
	clearAllCaches: vi.fn(async () => undefined),
}));

import Navbar from "../src/posapp/components/Navbar.vue";
import { useEmployeeStore } from "../src/posapp/stores/employeeStore";
import { clearAllCaches } from "../src/utils/clearAllCaches";
import { isOffline } from "../src/offline/index";
import { cacheOfflineCashiers } from "../src/posapp/utils/offlineCashier";

enableAutoUnmount(afterEach);

describe("Navbar supervisor access", () => {
	afterEach(() => {
		vi.mocked(isOffline).mockReturnValue(false);
		vi.useRealTimers();
	});

	beforeEach(() => {
		setActivePinia(createPinia());
		window.localStorage.clear();
		vi.stubGlobal("__", (value: string) => value);
		vi.stubGlobal("frappe", {
			datetime: { nowdate: () => "2026-11-07" },
			session: {
				user: "cashier@example.com",
				user_fullname: "Main Cashier",
			},
			boot: {
				sysdefaults: { company: "Test Co" },
				website_settings: {},
			},
			call: vi.fn(async ({ method }: { method: string }) => {
				if (method.endsWith("get_terminal_employees")) {
					return {
						message: [
							{
								user: "cashier@example.com",
								full_name: "Main Cashier",
								is_current: true,
								is_supervisor: false,
							},
						],
					};
				}
				return {
					message: {
						pos_profile: "Main POS",
						active_cashier: "cashier@example.com",
						locked: method.endsWith("lock_terminal"),
					},
				};
			}),
		});
	});

	it("restores prepared cashiers after an offline reload without cashier API requests", async () => {
		vi.mocked(isOffline).mockReturnValue(true);
		cacheOfflineCashiers("Main POS", [{ user: "backup@example.com", full_name: "Backup Cashier", offline_access: { version: 1, iterations: 600_000, salt: "cached", iv: "cached", ciphertext: "cached", expires_at: Date.now() / 1000 + 3600 } }]);
		const wrapper = shallowMount(Navbar, {
			props: { posProfile: { name: "Main POS" } },
			global: {
				mocks: { __: (value: string) => value },
				stubs: { NavbarAppBar: true, NavbarDrawer: true, NavbarMenu: true, NotificationBell: true, StatusIndicator: true, CacheUsageMeter: true, AboutDialog: true, EmployeeSwitchDialog: true, OfflineInvoicesDialog: true, ServerUsageGadget: true, DatabaseUsageGadget: true, VDialog: true, VCard: true, VCardTitle: true, VCardText: true, VSnackbar: true, VBtn: true, VProgressCircular: true },
			},
		});
		await (wrapper.vm as any).fetchTerminalEmployees();
		const store = useEmployeeStore();
		expect(store.terminalEmployees.map((row) => row.user)).toEqual(["backup@example.com"]);
		expect(store.isLocked).toBe(true);
		expect(store.currentCashier).toBeNull();
		expect(vi.mocked(frappe.call).mock.calls.filter(([args]) => args.method.includes("api.employees."))).toEqual([]);
		wrapper.unmount();
	});

	it.each([
		{ prepared: [], signedIn: false },
		{ prepared: ["backup@example.com"], signedIn: false },
		{ prepared: ["backup@example.com"], signedIn: true },
	])("asks the server for the cashier after an offline start only when nobody is signed in: %o", async ({ prepared, signedIn }) => {
		vi.mocked(isOffline).mockReturnValue(true);
		cacheOfflineCashiers("Main POS", prepared.map((user) => ({ user, full_name: "Backup Cashier", offline_access: { version: 1, iterations: 600_000, salt: "cached", iv: "cached", ciphertext: "cached", expires_at: Date.now() / 1000 + 3600 } })));
		const wrapper = shallowMount(Navbar, {
			props: { posProfile: { name: "Main POS" }, serverOnline: false },
			global: {
				mocks: { __: (value: string) => value },
				stubs: { NavbarAppBar: true, NavbarDrawer: true, NavbarMenu: true, NotificationBell: true, StatusIndicator: true, CacheUsageMeter: true, AboutDialog: true, EmployeeSwitchDialog: true, OfflineInvoicesDialog: true, ServerUsageGadget: true, DatabaseUsageGadget: true, VDialog: true, VCard: true, VCardTitle: true, VCardText: true, VSnackbar: true, VBtn: true, VProgressCircular: true },
			},
		});
		const store = useEmployeeStore();
		await vi.waitFor(() => expect(store.terminalEmployeesLoadStatus).toBe("ready"));
		expect(store.terminalEmployees.map((row) => row.user)).toEqual(prepared);
		expect(store.isLocked).toBe(true);
		if (signedIn) store.applyOfflineCashier({ user: "backup@example.com", full_name: "Backup Cashier", token: "offline" });

		vi.mocked(isOffline).mockReturnValue(false);
		await wrapper.setProps({ serverOnline: true });

		await vi.waitFor(() => expect(store.isLocked).toBe(false));
		expect(store.currentCashier?.user).toBe(signedIn ? "backup@example.com" : "cashier@example.com");
		wrapper.unmount();
	});

	it("shows the dashboard drawer item only for POS supervisors", async () => {
		const employeeStore = useEmployeeStore();
		employeeStore.setCurrentCashier({
			user: "cashier@example.com",
			full_name: "Main Cashier",
			is_supervisor: false,
		});

		const wrapper = shallowMount(Navbar, {
			props: {
				posProfile: { name: "Main POS" },
			},
			global: {
				mocks: {
					__: (value: string) => value,
				},
				stubs: {
					NavbarAppBar: true,
					NavbarDrawer: true,
					NavbarMenu: true,
					NotificationBell: true,
					StatusIndicator: true,
					CacheUsageMeter: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});

		await Promise.resolve();
		expect(
			(wrapper.vm as any).items.some(
				(item: any) => item.to === "/dashboard",
			),
		).toBe(false);

		employeeStore.setCurrentCashier({
			user: "cashier@example.com",
			full_name: "Main Cashier",
			is_supervisor: true,
		});
		await (wrapper.vm as any).$nextTick();

		expect(
			(wrapper.vm as any).items.some(
				(item: any) => item.to === "/dashboard",
			),
		).toBe(true);
	});

	it("shows the gift cards drawer item when gift cards are enabled on the POS profile", async () => {
		const employeeStore = useEmployeeStore();
		employeeStore.setCurrentCashier({
			user: "cashier@example.com",
			full_name: "Main Cashier",
			is_supervisor: true,
		});

		const wrapper = shallowMount(Navbar, {
			props: {
				posProfile: { name: "Main POS", posa_use_gift_cards: 1 },
			},
			global: {
				mocks: {
					__: (value: string) => value,
				},
				stubs: {
					NavbarAppBar: true,
					NavbarDrawer: true,
					NavbarMenu: true,
					NotificationBell: true,
					StatusIndicator: true,
					CacheUsageMeter: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});

		await Promise.resolve();
		expect(
			(wrapper.vm as any).items.some(
				(item: any) => item.to === "/gift-cards",
			),
		).toBe(true);
	});

	it("passes a footer settings launcher to the drawer and opens the settings panel from it", async () => {
		const employeeStore = useEmployeeStore();
		employeeStore.setCurrentCashier({
			user: "cashier@example.com",
			full_name: "Main Cashier",
			is_supervisor: true,
		});

		const wrapper = shallowMount(Navbar, {
			props: {
				posProfile: {
					name: "Main POS",
					posa_enable_customer_display: 1,
				},
				manualOffline: false,
				networkOnline: true,
				serverOnline: true,
			},
			global: {
				mocks: {
					__: (value: string) => value,
				},
				stubs: {
					NotificationBell: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});

		await Promise.resolve();
		(wrapper.vm as any).drawer = true;
		await nextTick();

		expect(
			wrapper.get('[data-test="drawer-footer-action"]').text(),
		).toContain("Settings");

		await wrapper
			.get('[data-test="drawer-footer-action"]')
			.trigger("click");
		await nextTick();

		expect((wrapper.vm as any).drawer).toBe(false);
		expect((wrapper.vm as any).settingsPanelOpen).toBe(true);
	});

	it("shows an error toast instead of a false success toast when cache clearing fails", async () => {
		const employeeStore = useEmployeeStore();
		employeeStore.setCurrentCashier({
			user: "cashier@example.com",
			full_name: "Main Cashier",
			is_supervisor: true,
		});

		(
			clearAllCaches as unknown as ReturnType<typeof vi.fn>
		).mockRejectedValueOnce(new Error("boom"));

		const wrapper = shallowMount(Navbar, {
			props: {
				posProfile: { name: "Main POS" },
			},
			global: {
				mocks: {
					__: (value: string) => value,
				},
				stubs: {
					NavbarAppBar: true,
					NavbarDrawer: true,
					NavbarMenu: true,
					NotificationBell: true,
					StatusIndicator: true,
					CacheUsageMeter: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});

		await (wrapper.vm as any).clearCache();

		const shownTitles = (wrapper.vm as any).toastStore.history.map(
			(entry: { title: string }) => entry.title,
		);
		expect(shownTitles).toContain("Failed to clear cache");
		expect(shownTitles).not.toContain("Cache cleared successfully");
	});

	it("fails closed and marks the server lock pending when lock persistence fails", async () => {
		const employeeStore = useEmployeeStore();
		employeeStore.setTerminalEmployees([
			{
				user: "cashier@example.com",
				full_name: "Main Cashier",
			},
		]);
		employeeStore.applyTerminalState({
			active_cashier: "cashier@example.com",
			locked: false,
		});

		const wrapper = shallowMount(Navbar, {
			props: { posProfile: { name: "Main POS" } },
			global: {
				mocks: { __: (value: string) => value },
				stubs: {
					NavbarAppBar: true,
					NavbarDrawer: true,
					NavbarMenu: true,
					NotificationBell: true,
					StatusIndicator: true,
					CacheUsageMeter: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});
		await (wrapper.vm as any).fetchTerminalEmployees();
		(frappe.call as ReturnType<typeof vi.fn>).mockClear();
		(frappe.call as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
			new Error("server unavailable"),
		);

		const result = await (wrapper.vm as any).lockPosScreen();

		expect(result).toBeUndefined();
		expect(employeeStore.isLocked).toBe(true);
		expect(employeeStore.terminalLockPending).toBe(true);
		expect(frappe.call).toHaveBeenLastCalledWith({
			method: "posawesome.posawesome.api.employees.lock_terminal",
			args: { pos_profile: "Main POS" },
		});
		expect((wrapper.vm as any).toastStore.history.at(-1)?.title).toContain(
			"Server lock pending",
		);
		wrapper.unmount();
	});

	it("surfaces cashier loading failures and recovers without retaining stale users", async () => {
		const employeeStore = useEmployeeStore();
		(frappe.call as ReturnType<typeof vi.fn>).mockImplementation(
			async ({ method }: { method: string }) => {
				if (method.endsWith("get_terminal_employees")) {
					throw new Error("temporary network failure");
				}
				return {
					message: {
						pos_profile: "Main POS",
						active_cashier: null,
						locked: true,
					},
				};
			},
		);

		const wrapper = shallowMount(Navbar, {
			props: { posProfile: { name: "Main POS" } },
			global: {
				mocks: { __: (value: string) => value },
				stubs: {
					NavbarAppBar: true,
					NavbarDrawer: true,
					NavbarMenu: true,
					NotificationBell: true,
					StatusIndicator: true,
					CacheUsageMeter: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});

		await vi.waitFor(() => {
			expect(employeeStore.terminalEmployeesLoadStatus).toBe("error");
		});
		expect(employeeStore.terminalEmployees).toEqual([]);
		expect(employeeStore.terminalEmployeesLoadError).toContain(
			"Unable to load cashiers",
		);
		expect(employeeStore.isLocked).toBe(true);

		(frappe.call as ReturnType<typeof vi.fn>).mockImplementation(
			async ({ method }: { method: string }) => {
				if (method.endsWith("get_terminal_employees")) {
					return {
						message: [
							{
								user: "cashier@example.com",
								full_name: "Main Cashier",
							},
						],
					};
				}
				return {
					message: {
						pos_profile: "Main POS",
						active_cashier: null,
						locked: true,
					},
				};
			},
		);

		await (wrapper.vm as any).fetchTerminalEmployees();

		expect(employeeStore.terminalEmployeesLoadStatus).toBe("ready");
		expect(
			employeeStore.terminalEmployees.map((cashier) => cashier.user),
		).toEqual(["cashier@example.com"]);
		expect(employeeStore.terminalEmployeesLoadError).toBe("");
		wrapper.unmount();
	});

	it("makes cashiers available before the terminal state request finishes", async () => {
		const employeeStore = useEmployeeStore();
		let resolveTerminalState: (value: any) => void = () => undefined;
		const terminalStateResponse = new Promise((resolve) => {
			resolveTerminalState = resolve;
		});
		(frappe.call as ReturnType<typeof vi.fn>).mockImplementation(
			async ({ method }: { method: string }) => {
				if (method.endsWith("get_terminal_employees")) {
					return {
						message: [
							{ user: "cashier@example.com", full_name: "Main Cashier" },
						],
					};
				}
				return terminalStateResponse;
			},
		);

		const wrapper = shallowMount(Navbar, {
			props: { posProfile: { name: "Main POS" } },
			global: {
				mocks: { __: (value: string) => value },
				stubs: {
					NavbarAppBar: true,
					NavbarDrawer: true,
					NavbarMenu: true,
					NotificationBell: true,
					StatusIndicator: true,
					CacheUsageMeter: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});

		await vi.waitFor(() => {
			expect(employeeStore.terminalEmployeesLoadStatus).toBe("ready");
		});
		expect(employeeStore.terminalStateLoaded).toBe(false);
		expect(employeeStore.terminalEmployees[0]?.user).toBe("cashier@example.com");

		resolveTerminalState({
			message: {
				pos_profile: "Main POS",
				active_cashier: null,
				locked: true,
			},
		});
		await vi.waitFor(() => expect(employeeStore.terminalStateLoaded).toBe(true));
		wrapper.unmount();
	});

	it("turns never-settling cashier requests into a recoverable load error", async () => {
		vi.useFakeTimers();
		const employeeStore = useEmployeeStore();
		(frappe.call as ReturnType<typeof vi.fn>).mockImplementation(
			() => new Promise(() => undefined),
		);

		const wrapper = shallowMount(Navbar, {
			props: { posProfile: { name: "Main POS" } },
			global: {
				mocks: { __: (value: string) => value },
				stubs: {
					NavbarAppBar: true,
					NavbarDrawer: true,
					NavbarMenu: true,
					NotificationBell: true,
					StatusIndicator: true,
					CacheUsageMeter: true,
					AboutDialog: true,
					EmployeeSwitchDialog: true,
					OfflineInvoicesDialog: true,
					ServerUsageGadget: true,
					DatabaseUsageGadget: true,
					VDialog: true,
					VCard: true,
					VCardTitle: true,
					VCardText: true,
					VSnackbar: true,
					VBtn: true,
					VProgressCircular: true,
				},
			},
		});

		expect(employeeStore.terminalEmployeesLoadStatus).toBe("loading");
		await vi.advanceTimersByTimeAsync(20_000);
		await nextTick();

		expect(employeeStore.terminalEmployeesLoadStatus).toBe("error");
		expect(employeeStore.terminalEmployeesLoadError).toContain(
			"server took too long",
		);
		expect(employeeStore.isLocked).toBe(true);
		wrapper.unmount();
		vi.useRealTimers();
	});

	describe("lock state across slow loads and reconnects", () => {
		const cashierA = { user: "a@example.com", full_name: "Cashier A" };
		const cashierB = { user: "b@example.com", full_name: "Cashier B" };
		let server: { pos_profile: string; active_cashier: string | null; locked: boolean };
		let mounted: ReturnType<typeof shallowMount>;

		beforeEach(() => {
			server = { pos_profile: "Main POS", active_cashier: null, locked: true };
			vi.mocked(frappe.call as any).mockImplementation(async ({ method }: { method: string }) => {
				if (method.endsWith("get_terminal_employees")) return { message: [cashierA, cashierB] };
				if (method.endsWith("lock_terminal")) server = { ...server, locked: true };
				return { message: { ...server } };
			});
			const offline_access = { version: 1, iterations: 600_000, salt: "cached", iv: "cached", ciphertext: "cached", expires_at: Date.now() / 1000 + 3600 };
			cacheOfflineCashiers("Main POS", [cashierA, cashierB].map((cashier) => ({ ...cashier, offline_access })));
		});

		const mountNavbar = async (serverOnline: boolean, profile = "Main POS") => {
			vi.mocked(isOffline).mockReturnValue(!serverOnline);
			const wrapper = shallowMount(Navbar, {
				props: { posProfile: { name: profile }, serverOnline },
				global: {
					mocks: { __: (value: string) => value },
					stubs: { NavbarAppBar: true, NavbarDrawer: true, NavbarMenu: true, NotificationBell: true, StatusIndicator: true, CacheUsageMeter: true, AboutDialog: true, EmployeeSwitchDialog: true, OfflineInvoicesDialog: true, ServerUsageGadget: true, DatabaseUsageGadget: true, VDialog: true, VCard: true, VCardTitle: true, VCardText: true, VSnackbar: true, VBtn: true, VProgressCircular: true },
				},
			});
			mounted = wrapper;
			await flushPromises();
			return wrapper;
		};

		const setServerOnline = async (wrapper: ReturnType<typeof shallowMount>, serverOnline: boolean) => {
			vi.mocked(isOffline).mockReturnValue(!serverOnline);
			await wrapper.setProps({ serverOnline } as any);
			await flushPromises();
		};

		const holdCashierAnswer = () => {
			let release: () => void = () => undefined;
			const held = new Promise<void>((resolve) => {
				release = resolve;
			});
			const answer = vi.mocked(frappe.call as any).getMockImplementation() as (request: any) => Promise<any>;
			vi.mocked(frappe.call as any).mockImplementation(async (request: any) => {
				const response = await answer(request);
				if (request.method.endsWith("get_terminal_employees")) await held;
				return response;
			});
			return async () => {
				release();
				await flushPromises();
			};
		};

		const requests = (name: string) =>
			vi.mocked(frappe.call as any).mock.calls.filter(([request]: any) => request.method.endsWith(name)).length;

		const signInOnServer = (cashier: typeof cashierA) => {
			server = { pos_profile: "Main POS", active_cashier: cashier.user, locked: false };
			useEmployeeStore().unlockTerminal({ ...cashier, terminal_state: { ...server } } as any);
		};

		const screen = () => {
			const store = useEmployeeStore();
			return { locked: store.isLocked, cashier: store.isLocked ? null : store.currentCashier?.user };
		};

		it.each([
			{ before: "locked", active_cashier: null, locked: true },
			{ before: "unlocked for cashier A", active_cashier: cashierA.user, locked: false },
		])("keeps a PIN sign-in made during the late load when the server was $before", async ({ active_cashier, locked }) => {
			server = { pos_profile: "Main POS", active_cashier, locked };
			const wrapper = await mountNavbar(false);
			const release = holdCashierAnswer();
			await setServerOnline(wrapper, true);
			signInOnServer(cashierB);
			await release();

			expect(screen()).toEqual({ locked: false, cashier: cashierB.user });
		});

		it("keeps an offline sign-in and its token made during the late load", async () => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(false);
			const release = holdCashierAnswer();
			await setServerOnline(wrapper, true);
			useEmployeeStore().applyOfflineCashier({ ...cashierB, token: "token-b" });
			await release();

			expect({ ...screen(), token: useEmployeeStore().offlineCashierToken }).toEqual({
				locked: false,
				cashier: cashierB.user,
				token: "token-b",
			});
		});

		it("keeps a PIN sign-in made during the first online load", async () => {
			const release = holdCashierAnswer();
			await mountNavbar(true);
			signInOnServer(cashierB);
			await release();

			expect(screen()).toEqual({ locked: false, cashier: cashierB.user });
		});

		const lockWhileOffline = async () => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			expect(screen()).toEqual({ locked: false, cashier: cashierA.user });
			await setServerOnline(wrapper, false);
			await (wrapper.vm as any).lockPosScreen();
			expect(useEmployeeStore().isLocked).toBe(true);
		};

		const reload = async (serverOnline: boolean) => {
			mounted.unmount();
			setActivePinia(createPinia());
			return mountNavbar(serverOnline);
		};

		const reloadOfflineThenReconnect = async () => {
			const wrapper = await reload(false);
			expect(useEmployeeStore().isLocked).toBe(true);
			await setServerOnline(wrapper, true);
		};

		it("stays locked and locks the server after an offline lock and an offline reload", async () => {
			await lockWhileOffline();
			await reloadOfflineThenReconnect();

			expect(screen()).toEqual({ locked: true, cashier: null });
			await vi.waitFor(() => expect(requests("lock_terminal")).toBe(1), { timeout: 3000 });
			expect(screen()).toEqual({ locked: true, cashier: null });
		});

		it("opens at a later online start once the server confirmed the offline lock", async () => {
			await lockWhileOffline();
			await reloadOfflineThenReconnect();
			await vi.waitFor(() => expect(useEmployeeStore().terminalLockPending).toBe(false), { timeout: 3000 });

			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			await reload(true);

			expect(screen()).toEqual({ locked: false, cashier: cashierA.user });
		});

		it("opens at a later online start after an offline PIN followed the offline lock", async () => {
			await lockWhileOffline();
			useEmployeeStore().applyOfflineCashier({ ...cashierA, token: "token-a" });
			await flushPromises();
			await reload(true);

			expect(screen()).toEqual({ locked: false, cashier: cashierA.user });
		});

		const holdLockRequest = () => {
			const request = { answer: (_response: any) => undefined as void, fail: (_error: Error) => undefined as void };
			vi.mocked(frappe.call as any).mockImplementationOnce(
				() =>
					new Promise((resolve, reject) => {
						request.answer = resolve;
						request.fail = reject;
					}),
			);
			return request;
		};

		it.each(["fails", "hangs"])("stays locked and locks the server after a reload when the lock request %s", async (outcome) => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			const request = holdLockRequest();
			const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
			void (wrapper.vm as any).lockPosScreen();
			await flushPromises();
			if (outcome === "fails") request.fail(new Error("502"));
			await flushPromises();
			consoleError.mockRestore();
			await reloadOfflineThenReconnect();

			expect(screen()).toEqual({ locked: true, cashier: null });
			await vi.waitFor(() => expect(server.locked).toBe(true), { timeout: 3000 });
		});

		it.each([
			{ before: "locked the screen", lockFirst: true },
			{ before: "stayed signed in", lockFirst: false },
		])("asks for a PIN after a reload when cashier B signed in offline and cashier A $before", async ({ lockFirst }) => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			await setServerOnline(wrapper, false);
			if (lockFirst) await (wrapper.vm as any).lockPosScreen();
			useEmployeeStore().applyOfflineCashier({ ...cashierB, token: "token-b" });
			await flushPromises();
			await reload(true);

			expect(screen()).toEqual({ locked: true, cashier: null });
			await vi.waitFor(() => expect(server.locked).toBe(true), { timeout: 3000 });
		});

		it("opens at a later online start after a server PIN replaced an offline sign-in", async () => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			await setServerOnline(wrapper, false);
			useEmployeeStore().applyOfflineCashier({ ...cashierB, token: "token-b" });
			await flushPromises();
			await setServerOnline(wrapper, true);
			signInOnServer(cashierA);
			await flushPromises();
			await reload(true);

			expect(screen()).toEqual({ locked: false, cashier: cashierA.user });
		});

		it("keeps an offline sign-in and its token when an older lock request fails late", async () => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			const request = holdLockRequest();
			void (wrapper.vm as any).lockPosScreen();
			await flushPromises();
			await setServerOnline(wrapper, false);
			useEmployeeStore().applyOfflineCashier({ ...cashierB, token: "token-b" });
			const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
			request.fail(new Error("502"));
			await flushPromises();
			consoleError.mockRestore();

			expect({ ...screen(), token: useEmployeeStore().offlineCashierToken }).toEqual({
				locked: false,
				cashier: cashierB.user,
				token: "token-b",
			});
			expect((wrapper.vm as any).toastStore.history).toEqual([]);
		});

		it("keeps a PIN sign-in when an older lock answer arrives late", async () => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			const request = holdLockRequest();
			void (wrapper.vm as any).lockPosScreen();
			await flushPromises();
			signInOnServer(cashierB);
			request.answer({ message: { pos_profile: "Main POS", active_cashier: null, locked: true } });
			await flushPromises();

			expect(screen()).toEqual({ locked: false, cashier: cashierB.user });
			expect((wrapper.vm as any).toastStore.history).toEqual([]);
		});

		it("locks the server when it is back after an offline lock, without a reload", async () => {
			await lockWhileOffline();
			await setServerOnline(mounted, true);
			await vi.waitFor(() => expect(requests("lock_terminal")).toBe(1), { timeout: 3000 });

			expect(server.locked).toBe(true);
			expect(useEmployeeStore().isLocked).toBe(true);
		});

		it("does not send a planned lock request after a PIN sign-in", async () => {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			const request = holdLockRequest();
			const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
			void (wrapper.vm as any).lockPosScreen();
			await flushPromises();
			request.fail(new Error("502"));
			await flushPromises();
			consoleError.mockRestore();
			expect(vi.getTimerCount()).toBeGreaterThan(0);
			signInOnServer(cashierB);
			await vi.advanceTimersByTimeAsync(60_000);

			expect(requests("lock_terminal")).toBe(1);
			expect(server.locked).toBe(false);
			expect(screen()).toEqual({ locked: false, cashier: cashierB.user });
		});

		it("does not send an old offline lock while a sale of the next cashier waits for the PIN", async () => {
			await lockWhileOffline();
			useEmployeeStore().applyOfflineCashier({ ...cashierB, token: "token-b" });
			await flushPromises();
			await setServerOnline(mounted, true);
			void useEmployeeStore().requestTerminalUnlock();
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			await setServerOnline(mounted, false);
			await setServerOnline(mounted, true);
			await vi.advanceTimersByTimeAsync(60_000);

			expect(requests("lock_terminal")).toBe(0);
			expect(useEmployeeStore().currentCashier?.user).toBe(cashierB.user);
		});

		it("does not send a planned lock retry while a sale of the next cashier waits for the PIN", async () => {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			const request = holdLockRequest();
			const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
			void (wrapper.vm as any).lockPosScreen();
			await flushPromises();
			request.fail(new Error("502"));
			await flushPromises();
			consoleError.mockRestore();
			await setServerOnline(wrapper, false);
			useEmployeeStore().applyOfflineCashier({ ...cashierB, token: "token-b" });
			await setServerOnline(wrapper, true);
			void useEmployeeStore().requestTerminalUnlock();
			await vi.advanceTimersByTimeAsync(60_000);

			expect(requests("lock_terminal")).toBe(1);
			expect(useEmployeeStore().currentCashier?.user).toBe(cashierB.user);
		});

		it("keeps the last cashier, who owns the open cart, when the server has lost its lock state", async () => {
			await lockWhileOffline();
			server = { pos_profile: "Main POS", active_cashier: null, locked: true };
			await setServerOnline(mounted, true);
			await vi.waitFor(() => expect(useEmployeeStore().terminalLockPending).toBe(false), { timeout: 3000 });

			expect(useEmployeeStore().isLocked).toBe(true);
			expect(useEmployeeStore().currentCashier?.user).toBe(cashierA.user);
		});

		it("locks the server later when the lock state cannot be read after an offline lock and a reload", async () => {
			await lockWhileOffline();
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			const wrapper = await reload(false);
			const answer = vi.mocked(frappe.call as any).getMockImplementation() as any;
			vi.mocked(frappe.call as any).mockRejectedValue(new Error("502"));
			const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
			await setServerOnline(wrapper, true);
			consoleError.mockRestore();
			vi.mocked(frappe.call as any).mockImplementation(answer);
			await vi.advanceTimersByTimeAsync(60_000);

			expect(server.locked).toBe(true);
			expect(useEmployeeStore().isLocked).toBe(true);
		});

		it.each(["arrives", "fails"])("opens a second POS Profile when a lock answer of the first one %s late", async (outcome) => {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			const request = holdLockRequest();
			const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
			void (wrapper.vm as any).lockPosScreen();
			await flushPromises();
			const release = holdCashierAnswer();
			server = { pos_profile: "Second POS", active_cashier: cashierA.user, locked: false };
			await wrapper.setProps({ posProfile: { name: "Second POS" } } as any);
			await flushPromises();
			if (outcome === "arrives") request.answer({ message: { pos_profile: "Main POS", active_cashier: cashierA.user, locked: true } });
			else request.fail(new Error("502"));
			await flushPromises();
			await release();
			await vi.advanceTimersByTimeAsync(60_000);
			consoleError.mockRestore();

			expect(screen()).toEqual({ locked: false, cashier: cashierA.user });
			expect(server.locked).toBe(false);
		});

		const signInOfflineDuringLateLoad = async (serverCashiers: object[]) => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(false);
			const answer = vi.mocked(frappe.call as any).getMockImplementation() as (request: any) => Promise<any>;
			vi.mocked(frappe.call as any).mockImplementation(async (request: any) =>
				request.method.endsWith("get_terminal_employees") ? { message: serverCashiers } : answer(request),
			);
			const release = holdCashierAnswer();
			await setServerOnline(wrapper, true);
			useEmployeeStore().applyOfflineCashier({ ...cashierB, token: "token-b" });
			await release();
		};

		it("gives no supervisor rights to an offline sign-in when the cashier list arrives", async () => {
			await signInOfflineDuringLateLoad([
				cashierA,
				{ ...cashierB, is_supervisor: true, can_override_below_cost: true },
			]);

			expect(useEmployeeStore().currentCashier).toMatchObject({
				user: cashierB.user,
				is_supervisor: false,
				can_override_below_cost: false,
			});
		});

		it("locks the screen when the cashier list no longer has the cashier who signed in offline", async () => {
			await signInOfflineDuringLateLoad([cashierA]);

			expect({ ...screen(), token: useEmployeeStore().offlineCashierToken }).toEqual({
				locked: true,
				cashier: null,
				token: "",
			});
		});

		it("keeps the offline lock when the cashier switch is opened on the locked screen", async () => {
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			const wrapper = await mountNavbar(true);
			await setServerOnline(wrapper, false);
			useEmployeeStore().applyOfflineCashier({ ...cashierA, token: "token-a" });
			await flushPromises();
			await (wrapper.vm as any).lockPosScreen();
			(wrapper.vm as any).openEmployeeSwitch();
			await flushPromises();
			await reload(true);

			expect(useEmployeeStore().isLocked).toBe(true);
			await vi.waitFor(() => expect(server.locked).toBe(true), { timeout: 3000 });
		});

		it("does not use the offline lock of another POS Profile", async () => {
			await lockWhileOffline();
			server = { pos_profile: "Second POS", active_cashier: cashierA.user, locked: false };
			mounted.unmount();
			setActivePinia(createPinia());
			await mountNavbar(true, "Second POS");

			expect(screen()).toEqual({ locked: false, cashier: cashierA.user });
		});

		it("sends one cashier request when the server goes and comes back during the load", async () => {
			const wrapper = await mountNavbar(false);
			const release = holdCashierAnswer();
			await setServerOnline(wrapper, true);
			await setServerOnline(wrapper, false);
			await setServerOnline(wrapper, true);
			await release();

			expect(requests("get_terminal_employees")).toBe(1);
		});

		it("tries a failed late load again at the next online", async () => {
			const wrapper = await mountNavbar(false);
			const answer = vi.mocked(frappe.call as any).getMockImplementation() as any;
			vi.mocked(frappe.call as any).mockRejectedValue(new Error("502"));
			const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
			await setServerOnline(wrapper, true);
			consoleError.mockRestore();
			expect(useEmployeeStore().terminalEmployeesLoadStatus).toBe("error");

			vi.mocked(frappe.call as any).mockImplementation(answer);
			server = { pos_profile: "Main POS", active_cashier: cashierA.user, locked: false };
			await setServerOnline(wrapper, false);
			await setServerOnline(wrapper, true);

			expect(requests("get_terminal_employees")).toBe(2);
			expect(screen()).toEqual({ locked: false, cashier: cashierA.user });
		});
	});
});
