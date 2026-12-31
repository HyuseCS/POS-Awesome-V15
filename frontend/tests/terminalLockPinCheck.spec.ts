// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { defineComponent, h } from "vue";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";

vi.mock("../src/posapp/composables/core/useRtl", () => ({
	useRtl: () => ({ isRtl: false, rtlStyles: {}, rtlClasses: [] }),
}));

vi.mock("../src/offline/index", () => ({
	forceClearAllCache: vi.fn(async () => undefined),
	isOffline: vi.fn(() => false),
}));

vi.mock("../src/utils/clearAllCaches", () => ({
	clearAllCaches: vi.fn(async () => undefined),
}));

vi.mock("../src/posapp/components/navbar/NavbarAppBar.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/navbar/NavbarDrawer.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/navbar/NavbarSettingsPanel.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/navbar/OfflineStatusPanel.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/navbar/AboutDialog.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/OfflineInvoices.vue", () => ({ default: { render: () => null } }));
vi.mock("../src/posapp/components/pos/employee/CashierHandoverSummary.vue", () => ({ default: { render: () => null } }));

vi.mock("../src/posapp/utils/offlineCashier", async (importActual) => ({
	...(await importActual<object>()),
	unlockOfflineCashier: vi.fn(),
}));

import Navbar from "../src/posapp/components/Navbar.vue";
import EmployeeSwitchDialog from "../src/posapp/components/pos/employee/EmployeeSwitchDialog.vue";
import { useEmployeeStore } from "../src/posapp/stores/employeeStore";
import { useUIStore } from "../src/posapp/stores/uiStore";
import { isOffline } from "../src/offline/index";
import { cacheOfflineCashiers, unlockOfflineCashier } from "../src/posapp/utils/offlineCashier";

enableAutoUnmount(afterEach);

const offline_access = { version: 1, iterations: 600_000, salt: "s", iv: "i", ciphertext: "c", expires_at: Date.now() / 1000 + 3600 };
const cashierA = { user: "a@example.com", full_name: "Cashier A", pin_length: 6, offline_access };
const cashierB = { user: "b@example.com", full_name: "Cashier B", pin_length: 6, offline_access };
type ServerState = { pos_profile: string; active_cashier: string | null; locked: boolean };

const BoxStub = defineComponent({
	setup: (_, { attrs, slots }) => () => h("div", attrs, slots.default?.()),
});
const VDialogStub = defineComponent({
	props: { modelValue: Boolean },
	setup: (props, { slots }) => () => (props.modelValue ? h("div", slots.default?.()) : null),
});
const VTextFieldStub = defineComponent({
	props: { modelValue: { type: String, default: "" } },
	emits: ["update:modelValue"],
	setup: (props, { attrs, emit }) => () =>
		h("input", {
			value: props.modelValue,
			"data-test": attrs["data-test"],
			onInput: (event: Event) => emit("update:modelValue", (event.target as HTMLInputElement).value),
		}),
});

const gate = () => {
	let open: () => void = () => undefined;
	const passed = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { passed, open };
};

describe("cashier PIN check next to a terminal load or lock", () => {
	let server: Record<string, ServerState>;
	let held: Record<string, Promise<void>>;
	let mounted: ReturnType<typeof mount>;

	const setServer = (pos_profile: string, active_cashier: string | null, locked: boolean) => {
		server[pos_profile] = { pos_profile, active_cashier, locked };
	};

	beforeEach(() => {
		setActivePinia(createPinia());
		vi.mocked(isOffline).mockReturnValue(false);
		vi.mocked(unlockOfflineCashier).mockReset();
		window.localStorage.clear();
		vi.stubGlobal("__", (value: string) => value);
		server = {};
		held = {};
		const call = vi.fn(async ({ method, args }: any) => {
			const name = method.split(".").pop();
			const profile = args?.pos_profile;
			let message: any = null;
			if (name === "get_terminal_employees") message = [cashierA, cashierB];
			if (name === "get_terminal_state") message = { ...server[profile] };
			if (name === "lock_terminal") {
				server[profile].locked = true;
				message = { ...server[profile] };
			}
			if (name === "verify_terminal_employee_pin") {
				if (args.pin !== "123456") {
					await held[name];
					throw new Error("Invalid cashier PIN.");
				}
				setServer(profile, args.user, false);
				message = { user: args.user, terminal_state: { ...server[profile] } };
			}
			await held[name];
			return { message };
		});
		vi.stubGlobal("frappe", {
			datetime: { nowdate: () => "2026-11-07" },
			session: { user: "cashier@example.com" },
			boot: { sysdefaults: {}, website_settings: {} },
			call,
		});
		window.frappe = globalThis.frappe;
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
	});

	const mountPos = async (profile: string, serverOnline = true) => {
		vi.mocked(isOffline).mockReturnValue(!serverOnline);
		useUIStore().setPosProfile({ name: profile } as any);
		mounted = mount(Navbar, {
			props: { posProfile: { name: profile }, serverOnline },
			global: {
				mocks: { __: (value: string) => value },
				components: { VDialog: VDialogStub, VCard: BoxStub, VCardTitle: BoxStub, VCardText: BoxStub, VCardActions: BoxStub, VAlert: BoxStub, VTextField: VTextFieldStub, VSnackbar: { render: () => null }, VBtn: { render: () => null }, VIcon: { render: () => null }, VProgressCircular: { render: () => null } },
			},
		});
		await flushPromises();
	};

	const setServerOnline = async (serverOnline: boolean) => {
		vi.mocked(isOffline).mockReturnValue(!serverOnline);
		await mounted.setProps({ serverOnline } as any);
		await flushPromises();
	};

	const changeProfile = async (profile: string) => {
		useUIStore().setPosProfile({ name: profile } as any);
		await mounted.setProps({ posProfile: { name: profile } } as any);
		await flushPromises();
	};

	const typePin = async (user: string, pin: string, form = "unlock") => {
		const dialog = mounted.findComponent(EmployeeSwitchDialog);
		const isSwitch = form === "switch";
		await dialog.get(`[data-test="${isSwitch ? "employee-option" : "terminal-unlock-cashier"}-${user}"]`).trigger("click");
		const field = dialog.get(`[data-test="${isSwitch ? "cashier-pin-input" : "terminal-unlock-pin"}"]`);
		await field.setValue(pin);
		await field.trigger("keyup.enter");
		await flushPromises();
	};

	const pressEnterWithNoNewPin = async () => {
		const field = mounted.findComponent(EmployeeSwitchDialog).get('[data-test="terminal-unlock-pin"]');
		await field.trigger("keyup.enter");
		await flushPromises();
	};

	const screen = () => {
		const store = useEmployeeStore();
		return { locked: store.isLocked, cashier: store.isLocked ? null : store.currentCashier?.user };
	};

	it("opens the screen when nothing else changes", async () => {
		setServer("Kiosk One", cashierA.user, true);
		await mountPos("Kiosk One");
		await typePin(cashierB.user, "123456");

		expect(screen()).toEqual({ locked: false, cashier: cashierB.user });
	});

	it.each([
		{ state: "locked", locked: true, expected: { locked: true, cashier: null } },
		{ state: "open for cashier A", locked: false, expected: { locked: false, cashier: cashierA.user } },
	])("does not open a second POS Profile that is $state on the server", async ({ locked, expected }) => {
		setServer("Kiosk One", cashierA.user, true);
		setServer("Kiosk Two", cashierA.user, locked);
		await mountPos("Kiosk One");
		const pinAnswer = gate();
		held.verify_terminal_employee_pin = pinAnswer.passed;
		await typePin(cashierB.user, "123456");
		const cashierList = gate();
		held.get_terminal_employees = cashierList.passed;
		await changeProfile("Kiosk Two");
		pinAnswer.open();
		await flushPromises();
		cashierList.open();
		await flushPromises();

		expect(screen()).toEqual(expected);
	});

	it.each([
		{ serverOnline: false, when: "with an offline PIN" },
		{ serverOnline: true, when: "while the offline access of an accepted PIN is prepared" },
	])("does not open a second POS Profile $when", async ({ serverOnline }) => {
		cacheOfflineCashiers("Kiosk One", [cashierA, cashierB]);
		cacheOfflineCashiers("Kiosk Two", [cashierA, cashierB]);
		setServer("Kiosk One", cashierA.user, true);
		setServer("Kiosk Two", cashierA.user, true);
		await mountPos("Kiosk One", serverOnline);
		const offlineAccess = gate();
		vi.mocked(unlockOfflineCashier).mockImplementation(async (_profile, user) => {
			await offlineAccess.passed;
			return { user, full_name: "Cashier B", token: "token-b" };
		});
		await typePin(cashierB.user, "123456");
		expect(unlockOfflineCashier).toHaveBeenCalledTimes(1);
		const cashierList = gate();
		held.get_terminal_employees = cashierList.passed;
		await changeProfile("Kiosk Two");
		offlineAccess.open();
		await flushPromises();
		cashierList.open();
		await flushPromises();
		await pressEnterWithNoNewPin();

		expect(screen()).toEqual({ locked: true, cashier: null });
	});

	describe("when the POS is locked while a PIN is checked", () => {
		const lockDuringPinCheck = async (form: string) => {
			setServer("Kiosk One", cashierA.user, form === "unlock");
			await mountPos("Kiosk One");
			if (form === "switch") (mounted.vm as any).openEmployeeSwitch();
			await flushPromises();
			const pinAnswer = gate();
			held.verify_terminal_employee_pin = pinAnswer.passed;
			await typePin(cashierB.user, "123456", form);
			return pinAnswer;
		};

		it.each(["switch", "unlock"])("keeps the lock on the screen and the server (%s form)", async (form) => {
			const pinAnswer = await lockDuringPinCheck(form);
			const lockAnswer = gate();
			held.lock_terminal = lockAnswer.passed;
			void (mounted.vm as any).lockPosScreen();
			await flushPromises();
			pinAnswer.open();
			await flushPromises();
			lockAnswer.open();
			await flushPromises();
			await pressEnterWithNoNewPin();

			expect(screen()).toEqual({ locked: true, cashier: null });
			expect(server["Kiosk One"].locked).toBe(true);
		});

		it("locks the server again when it handles the lock before the PIN", async () => {
			const pinAnswer = await lockDuringPinCheck("switch");
			await (mounted.vm as any).lockPosScreen();
			setServer("Kiosk One", cashierB.user, false);
			pinAnswer.open();
			await flushPromises();

			expect(screen()).toEqual({ locked: true, cashier: null });
			expect(server["Kiosk One"].locked).toBe(true);
		});

		it("keeps the lock when the server is away", async () => {
			setServer("Kiosk One", cashierA.user, false);
			await mountPos("Kiosk One");
			await setServerOnline(false);
			(mounted.vm as any).openEmployeeSwitch();
			await flushPromises();
			const offlineAccess = gate();
			vi.mocked(unlockOfflineCashier).mockImplementation(async (_profile, user) => {
				await offlineAccess.passed;
				return { user, full_name: "Cashier B", token: "token-b" };
			});
			await typePin(cashierB.user, "123456", "switch");
			await (mounted.vm as any).lockPosScreen();
			offlineAccess.open();
			await flushPromises();

			expect(screen()).toEqual({ locked: true, cashier: null });
		});
	});

	const lockWhileServerIsAway = async () => {
		setServer("Kiosk One", cashierA.user, false);
		await mountPos("Kiosk One");
		await setServerOnline(false);
		await (mounted.vm as any).lockPosScreen();
	};

	const reloadWhileServerIsAway = async () => {
		mounted.unmount();
		setActivePinia(createPinia());
		await mountPos("Kiosk One", false);
	};

	describe.each([
		{ start: "after a reload", reload: true },
		{ start: "without a reload", reload: false },
	])("when the server is back after an offline lock, $start", ({ reload }) => {
		const reconnectWhilePinIsChecked = async (pin: string) => {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			await lockWhileServerIsAway();
			if (reload) await reloadWhileServerIsAway();
			const cashierList = gate();
			held.get_terminal_employees = cashierList.passed;
			const pinAnswer = gate();
			held.verify_terminal_employee_pin = pinAnswer.passed;
			vi.mocked(isOffline).mockReturnValue(false);
			if (reload) {
				await setServerOnline(true);
				await typePin(cashierB.user, pin);
				cashierList.open();
			} else {
				await typePin(cashierB.user, pin);
				await setServerOnline(true);
			}
			await flushPromises();
			await vi.advanceTimersByTimeAsync(1500);
			return pinAnswer;
		};

		it("does not lock the server after it accepted the PIN", async () => {
			const pinAnswer = await reconnectWhilePinIsChecked("123456");
			pinAnswer.open();
			await flushPromises();
			await vi.advanceTimersByTimeAsync(60_000);

			expect(screen()).toEqual({ locked: false, cashier: cashierB.user });
			expect(server["Kiosk One"]).toMatchObject({ active_cashier: cashierB.user, locked: false });
		});

		it("locks the server after a wrong PIN", async () => {
			const pinAnswer = await reconnectWhilePinIsChecked("654321");
			pinAnswer.open();
			await flushPromises();
			await vi.advanceTimersByTimeAsync(60_000);

			expect(screen()).toEqual({ locked: true, cashier: null });
			expect(server["Kiosk One"].locked).toBe(true);
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});
});
