import importlib.util
import pathlib
import sys
import types
import unittest


REPO_ROOT = pathlib.Path(__file__).resolve().parents[4]
_ORIGINAL_MODULES = dict(sys.modules)


def tearDownModule():
    managed_prefixes = ("frappe", "posawesome")
    for name in list(sys.modules):
        if name.startswith(managed_prefixes) and name not in _ORIGINAL_MODULES:
            sys.modules.pop(name, None)
    for name, module in _ORIGINAL_MODULES.items():
        if name.startswith(managed_prefixes):
            sys.modules[name] = module


def _load_returns_module():
    frappe_module = types.ModuleType("frappe")
    frappe_utils = types.ModuleType("frappe.utils")
    frappe_module._ = lambda text: text
    frappe_module.whitelist = lambda *args, **kwargs: (lambda fn: fn)
    frappe_module.db = types.SimpleNamespace(get_value=lambda *args, **kwargs: None)
    frappe_module.get_all = lambda *args, **kwargs: []
    frappe_utils.cint = lambda value: int(value or 0)
    frappe_utils.flt = lambda value, precision=None: (
        float(value or 0) if precision is None else round(float(value or 0), precision)
    )
    frappe_utils.getdate = lambda value: value
    frappe_utils.nowdate = lambda: "2026-09-19"
    sys.modules["frappe"] = frappe_module
    sys.modules["frappe.utils"] = frappe_utils

    processing_utils = types.ModuleType("posawesome.posawesome.api.invoice_processing.utils")
    processing_utils._get_return_validity_settings = lambda *args, **kwargs: (False, 0)
    sys.modules["posawesome.posawesome.api.invoice_processing.utils"] = processing_utils

    api_utils = types.ModuleType("posawesome.posawesome.api.utils")
    api_utils.log_perf_event = lambda *args, **kwargs: None
    sys.modules["posawesome.posawesome.api.utils"] = api_utils

    module_name = "posawesome.posawesome.api.invoice_processing.returns"
    module_path = REPO_ROOT / "posawesome" / "posawesome" / "api" / "invoice_processing" / "returns.py"
    spec = importlib.util.spec_from_file_location(module_name, module_path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return module


class TestRefundableCash(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.returns = _load_returns_module()

    def test_sums_prior_returns_without_sql_function_fields(self):
        captured = {}
        self.returns.frappe.db.get_value = lambda *args, **kwargs: {
            "grand_total": 100,
            "outstanding_amount": 20,
        }

        def fake_get_all(doctype, **kwargs):
            captured["doctype"] = doctype
            captured["kwargs"] = kwargs
            return [{"grand_total": -10}, {"grand_total": -15}]

        self.returns.frappe.get_all = fake_get_all

        refundable = self.returns.compute_original_refundable_cash("Sales Invoice", "SINV-0001")

        self.assertEqual(refundable, 55)
        self.assertEqual(captured["doctype"], "Sales Invoice")
        self.assertEqual(captured["kwargs"]["fields"], ["grand_total"])
        self.assertEqual(
            captured["kwargs"]["filters"],
            {
                "return_against": "SINV-0001",
                "docstatus": 1,
                "is_return": 1,
            },
        )


class FakeRow(types.SimpleNamespace):
    def get(self, key, default=None):
        return getattr(self, key, default)


class TestReturnableItems(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.returns = _load_returns_module()

    def _invoice_for_return(self, sold, returned, doctype="Sales Invoice"):
        invoice = FakeRow(
            name="SINV-0001",
            customer="Walk-in",
            customer_name="Walk-in",
            grand_total=100,
            total=100,
            net_total=100,
            currency="PHP",
            discount_amount=0,
            additional_discount_percentage=0,
            items=[FakeRow(name=name, item_code=code, qty=qty) for name, code, qty in sold],
        )
        link_field = "pos_invoice_item" if doctype == "POS Invoice" else "sales_invoice_item"
        returned_rows = [
            {"parent": "RET-0001", "item_code": code, "qty": -qty, link_field: original_row}
            for original_row, code, qty in returned
        ]

        def fake_get_all(queried_doctype, filters, fields):
            if queried_doctype == doctype:
                self.assertEqual(filters["return_against"], "SINV-0001")
                rows = [{"name": "RET-0001", "grand_total": -10}]
            else:
                self.assertEqual(queried_doctype, f"{doctype} Item")
                self.assertEqual(filters["parenttype"], doctype)
                rows = [row for row in returned_rows if row["parent"] in filters["parent"][1]]
            return [FakeRow(**{field: row.get(field) for field in fields}) for row in rows]

        frappe = self.returns.frappe
        frappe.get_cached_doc = lambda *_args: invoice
        frappe.get_meta = lambda _doctype: types.SimpleNamespace(
            get_field=lambda _fieldname: types.SimpleNamespace(options=f"{doctype} Item")
        )
        frappe.get_all = fake_get_all

        result = self.returns.get_invoice_for_return("SINV-0001", doctype=doctype)
        offered = [(item["name"], item["item_code"], item["qty"]) for item in result["items"]]
        return offered, result["is_fully_returned"]

    def test_offers_the_second_line_of_an_item_after_the_first_is_returned(self):
        for doctype in ("Sales Invoice", "POS Invoice"):
            with self.subTest(doctype):
                offered, fully_returned = self._invoice_for_return(
                    [("row-1", "A", 1), ("row-2", "ADDON", 1), ("row-3", "A", 1)],
                    [("row-1", "A", 1), ("row-2", "ADDON", 1)],
                    doctype,
                )

                self.assertEqual(offered, [("row-3", "A", 1)])
                self.assertEqual(fully_returned, 0)

    def test_offers_the_second_addon_after_the_first_is_returned(self):
        offered, fully_returned = self._invoice_for_return(
            [("row-1", "A", 1), ("row-2", "ADDON", 1), ("row-3", "B", 1), ("row-4", "ADDON", 1)],
            [("row-1", "A", 1), ("row-2", "ADDON", 1)],
        )

        self.assertEqual(offered, [("row-3", "B", 1), ("row-4", "ADDON", 1)])
        self.assertEqual(fully_returned, 0)

    def test_subtracts_from_the_returned_line_and_not_from_the_first(self):
        offered, _ = self._invoice_for_return(
            [("row-1", "A", 1), ("row-2", "A", 1)],
            [("row-2", "A", 1)],
        )

        self.assertEqual(offered, [("row-1", "A", 1)])

    def test_offers_the_rest_of_a_single_line(self):
        offered, fully_returned = self._invoice_for_return([("row-1", "A", 2)], [("row-1", "A", 1)])

        self.assertEqual(offered, [("row-1", "A", 1)])
        self.assertEqual(fully_returned, 0)

    def test_counts_a_returned_quantity_without_a_link_one_time(self):
        offered, fully_returned = self._invoice_for_return(
            [("row-1", "A", 2), ("row-2", "B", 1), ("row-3", "A", 2)],
            [(None, "A", 3)],
        )

        self.assertEqual(offered, [("row-2", "B", 1), ("row-3", "A", 1)])
        self.assertEqual(fully_returned, 0)

    def test_never_offers_more_than_the_unreturned_quantity(self):
        cases = {
            "more than the linked line": [("row-1", "A", 2)],
            "link to an unknown line": [("row-1", "A", 1), ("other-row", "A", 1)],
        }
        for name, returned in cases.items():
            with self.subTest(name):
                offered, _ = self._invoice_for_return(
                    [("row-1", "A", 1), ("row-2", "A", 2)],
                    returned,
                )

                self.assertEqual(offered, [("row-2", "A", 1)])

    def test_reports_a_full_return_of_a_decimal_quantity_in_parts(self):
        for sold, parts in ((0.8, (0.2, 0.6)), (0.8, (0.6, 0.2)), (0.3, (0.1, 0.2))):
            for original_row in ("row-1", None):
                with self.subTest(sold=sold, parts=parts, original_row=original_row):
                    offered, fully_returned = self._invoice_for_return(
                        [("row-1", "A", sold)],
                        [(original_row, "A", part) for part in parts],
                    )

                    self.assertEqual(offered, [])
                    self.assertEqual(fully_returned, 1)

    def test_offers_the_exact_decimal_quantity_of_the_next_line(self):
        for sold, parts in ((0.8, (0.2, 0.6)), (0.8, (0.6, 0.2)), (0.3, (0.1, 0.2))):
            for original_row in ("row-1", None):
                with self.subTest(sold=sold, parts=parts, original_row=original_row):
                    offered, fully_returned = self._invoice_for_return(
                        [("row-1", "A", sold), ("row-2", "A", sold)],
                        [(original_row, "A", part) for part in parts],
                    )

                    self.assertEqual(offered, [("row-2", "A", sold)])
                    self.assertEqual(fully_returned, 0)

    def test_reports_a_full_return(self):
        offered, fully_returned = self._invoice_for_return(
            [("row-1", "A", 1), ("row-2", "A", 1)],
            [("row-1", "A", 1), (None, "A", 1)],
        )

        self.assertEqual(offered, [])
        self.assertEqual(fully_returned, 1)


class TestReturnQuantityCheck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.returns = _load_returns_module()

    def _is_valid(self, sold, already_returned, return_lines):
        rows_by_parent = {"SINV-0001": sold, "RET-0001": already_returned}

        def fake_get_all(doctype, filters, fields):
            if doctype == "Sales Invoice":
                self.assertEqual(filters, {"return_against": "SINV-0001", "docstatus": 1, "is_return": 1})
                return [FakeRow(name="RET-0001")] if already_returned else []
            self.assertEqual(doctype, "Sales Invoice Item")
            parent = filters["parent"]
            parents = parent[1] if isinstance(parent, list) else [parent]
            return [FakeRow(item_code=code, qty=qty) for name in parents for code, qty in rows_by_parent[name]]

        frappe = self.returns.frappe
        frappe.get_meta = lambda _doctype: types.SimpleNamespace(
            get_field=lambda _fieldname: types.SimpleNamespace(options="Sales Invoice Item")
        )
        frappe.get_all = fake_get_all
        lines = [{"item_code": code, "qty": qty} for code, qty in return_lines]
        return self.returns.validate_return_items("SINV-0001", lines)["valid"]

    def test_refuses_lines_that_are_together_more_than_the_sold_quantity(self):
        sold = [("CUP", 1), ("ADDON", 1), ("LARGE", 1)]
        self.assertFalse(self._is_valid(sold, [], [("CUP", -1), ("ADDON", -1), ("CUP", -1), ("ADDON", -1)]))
        self.assertFalse(self._is_valid([("CUP", 3)], [("CUP", -1)], [("CUP", -1), ("CUP", -2)]))

    def test_accepts_lines_up_to_the_quantity_that_is_left(self):
        self.assertTrue(self._is_valid([("CUP", 1), ("CUP", 1)], [], [("CUP", -1), ("CUP", -1)]))
        self.assertTrue(self._is_valid([("CUP", 3)], [("CUP", -1)], [("CUP", -1), ("CUP", -1)]))
        self.assertTrue(self._is_valid([("LOOSE", 0.3)], [], [("LOOSE", -0.1), ("LOOSE", -0.2)]))
        self.assertTrue(self._is_valid([("LOOSE", 0.8)], [("LOOSE", -0.2)], [("LOOSE", -0.6)]))

    def test_refuses_one_line_above_the_sold_quantity(self):
        self.assertFalse(self._is_valid([("CUP", 1)], [], [("CUP", -2)]))


if __name__ == "__main__":
    unittest.main()
