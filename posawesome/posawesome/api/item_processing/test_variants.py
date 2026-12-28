import ast
import importlib.util
import json
import pathlib
import sys
import types
import unittest
from unittest.mock import patch

REPO_ROOT = pathlib.Path(__file__).resolve().parents[4]


class AttrDict(dict):
    __getattr__ = dict.get
    __setattr__ = dict.__setitem__


def _install_stubs():
    frappe_module = types.ModuleType("frappe")
    frappe_module._ = lambda text: text
    frappe_module.as_json = json.dumps
    frappe_module.whitelist = lambda *args, **kwargs: (lambda fn: fn)
    frappe_module.get_all = lambda *args, **kwargs: []
    frappe_module.db = types.SimpleNamespace(get_value=lambda *args, **kwargs: 0)

    frappe_utils = types.ModuleType("frappe.utils")
    frappe_utils.nowdate = lambda: "2026-12-28"

    item_fetchers = types.ModuleType("posawesome.posawesome.api.item_fetchers")
    item_fetchers.ItemDetailAggregator = object
    item_fetchers.get_batches = lambda *args, **kwargs: []

    stock = types.ModuleType("posawesome.posawesome.api.item_processing.stock")
    stock.get_stock_availability = lambda *args, **kwargs: 0

    utils = types.ModuleType("posawesome.posawesome.api.utils")
    utils._ensure_pos_profile = lambda raw: (json.loads(raw), raw)
    utils.log_perf_event = lambda *args, **kwargs: None

    packages = {
        "posawesome": REPO_ROOT / "posawesome",
        "posawesome.posawesome": REPO_ROOT / "posawesome" / "posawesome",
        "posawesome.posawesome.api": REPO_ROOT / "posawesome" / "posawesome" / "api",
        "posawesome.posawesome.api.item_processing": (
            REPO_ROOT / "posawesome" / "posawesome" / "api" / "item_processing"
        ),
    }
    modules = {
        "frappe": frappe_module,
        "frappe.utils": frappe_utils,
        "posawesome.posawesome.api.item_fetchers": item_fetchers,
        "posawesome.posawesome.api.item_processing.stock": stock,
        "posawesome.posawesome.api.utils": utils,
    }
    for name, path in packages.items():
        module = types.ModuleType(name)
        module.__path__ = [str(path)]
        modules[name] = module
    return modules


def _load_details():
    module_name = "posawesome.posawesome.api.item_processing.details"
    file_path = REPO_ROOT / "posawesome" / "posawesome" / "api" / "item_processing" / "details.py"
    spec = importlib.util.spec_from_file_location(module_name, file_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


PRICES = {
    "FRIES-R-BBQ-NORMAL": 79,
    "FRIES-R-CHEESE-NORMAL": 79,
    "FRIES-R-PLAIN-NORMAL": 79,
    "ADD-ON-CHEESE": 15,
    "ADD-ON-BBQ": 15,
    "ADD-ON-SOUR-CREAM": 15,
    "ADD-ON-OLD-CHEESE": 15,
    "ADD-ON-FREE": 0,
    "ADD-ON-INTERNAL": 15,
    "ADD-ON-TEMPLATE": 15,
    "SODA-330": 20,
}

VARIANT_CODES = ["FRIES-R-BBQ-NORMAL", "FRIES-R-CHEESE-NORMAL", "FRIES-R-PLAIN-NORMAL"]


def _matches(row, filters):
    for key, condition in (filters or {}).items():
        value = row.get(key)
        if isinstance(condition, list):
            operator, operand = condition
            if operator != "in":
                raise AssertionError(f"unexpected operator {operator}")
            if value not in operand:
                return False
        elif value != condition:
            return False
    return True


def _project(row, fields):
    projected = AttrDict()
    for spec in fields or []:
        source, _, alias = spec.partition(" as ")
        projected[alias or source] = row.get(source)
    return projected


def _fake_get_all(items, attributes, bundles):
    tables = {
        "Item": items,
        "Item Variant Attribute": attributes,
        "Product Bundle Item": bundles,
    }

    def get_all(doctype, filters=None, fields=None, order_by=None, **kwargs):
        if doctype not in tables:
            raise AssertionError(f"unexpected doctype {doctype}")
        rows = [row for row in tables[doctype] if _matches(row, filters)]
        if order_by == "idx asc":
            rows = sorted(rows, key=lambda row: row.get("idx") or 0)
        return [_project(row, fields) for row in rows]

    return get_all


def _item(name, **values):
    row = AttrDict(
        name=name,
        item_name=name,
        variant_of=None,
        disabled=0,
        item_group="Kiosk Menu",
        is_sales_item=1,
        has_variants=0,
        posa_allow_addons=0,
    )
    row.update(values)
    return row


def _addon(code, name, **values):
    return _item(code, item_name=name, item_group="Add-ons", **values)


def _attributes(code, size, flavor):
    return [
        AttrDict(parent=code, attribute="Size", attribute_value=size, idx=1),
        AttrDict(parent=code, attribute="Flavor", attribute_value=flavor, idx=2),
        AttrDict(parent=code, attribute="Amount", attribute_value="Normal", idx=3),
    ]


def _recipe(parent, *ingredients):
    return [AttrDict(parent=parent, item_code=code) for code in ingredients]


def _menu(template_allows=1, add_ons=True):
    items = [
        _item("FRIES", item_name="Fries", has_variants=1, posa_allow_addons=template_allows),
        _item("FRIES-R-BBQ-NORMAL", item_name="Regular BBQ Fries Normal", variant_of="FRIES"),
        _item("FRIES-R-CHEESE-NORMAL", item_name="Regular Cheese Fries Normal", variant_of="FRIES"),
        _item("FRIES-R-PLAIN-NORMAL", item_name="Regular Plain Fries Normal", variant_of="FRIES"),
        _item("SODA-330", item_name="Soda 330", item_group="Drinks"),
    ]
    attributes = [
        *_attributes("FRIES-R-BBQ-NORMAL", "Regular", "BBQ"),
        *_attributes("FRIES-R-CHEESE-NORMAL", "Regular", "Cheese"),
        *_attributes("FRIES-R-PLAIN-NORMAL", "Regular", "Plain"),
    ]
    bundles = [
        *_recipe("FRIES-R-BBQ-NORMAL", "BATTERED-FRIES", "BBQ-POWDER", "CUP-REGULAR"),
        *_recipe("FRIES-R-CHEESE-NORMAL", "BATTERED-FRIES", "CHEESE-POWDER", "CUP-REGULAR"),
        *_recipe("FRIES-R-PLAIN-NORMAL", "BATTERED-FRIES", "CUP-REGULAR"),
        *_recipe("SODA-330", "SODA-SYRUP"),
    ]
    if add_ons:
        items += [
            _addon("ADD-ON-CHEESE", "Add-on: Cheese"),
            _addon("ADD-ON-BBQ", "Add-on: BBQ"),
            _addon("ADD-ON-SOUR-CREAM", "Add-on: Sour Cream"),
            _addon("ADD-ON-OLD-CHEESE", "Add-on: Old Cheese", disabled=1),
            _addon("ADD-ON-FREE", "Add-on: Free"),
            _addon("ADD-ON-INTERNAL", "Add-on: Internal", is_sales_item=0),
            _addon("ADD-ON-TEMPLATE", "Add-on: Template", has_variants=1),
        ]
        bundles += [
            *_recipe("ADD-ON-CHEESE", "CHEESE-POWDER"),
            *_recipe("ADD-ON-BBQ", "BBQ-POWDER"),
            *_recipe("ADD-ON-SOUR-CREAM", "SOUR-CREAM-POWDER"),
            *_recipe("ADD-ON-OLD-CHEESE", "CHEESE-POWDER"),
            *_recipe("ADD-ON-FREE", "CHEESE-POWDER"),
            *_recipe("ADD-ON-INTERNAL", "CHEESE-POWDER"),
            *_recipe("ADD-ON-TEMPLATE", "SOUR-CREAM-POWDER"),
        ]
    return items, attributes, bundles


def _details_for(pos_profile, items_data, price_list=None, customer=None):
    return [
        {"item_code": row["item_code"], "price_list_rate": PRICES.get(row["item_code"], 0)}
        for row in json.loads(items_data)
    ]


class TestRowOrder(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        modules = patch.dict(sys.modules, _install_stubs())
        modules.start()
        cls.addClassCleanup(modules.stop)
        cls.details = _load_details()

    def test_attribute_keys_follow_the_template_order(self):
        items = [
            {
                "item_code": "FRIES-R-BBQ-NORMAL",
                "item_name": "Regular BBQ Fries Normal",
                "variant_of": "FRIES",
                "disabled": 0,
            }
        ]
        attribute_rows = [
            AttrDict(parent="FRIES-R-BBQ-NORMAL", attribute="Size", attribute_value="Regular", idx=1),
            AttrDict(parent="FRIES-R-BBQ-NORMAL", attribute="Flavor", attribute_value="BBQ", idx=2),
            AttrDict(parent="FRIES-R-BBQ-NORMAL", attribute="Amount", attribute_value="Normal", idx=3),
        ]

        def fake_get_all(doctype, filters=None, fields=None, order_by=None, **kwargs):
            if doctype == "Item":
                return [dict(row) for row in items if _matches(row, filters)]
            if doctype == "Product Bundle Item":
                return []
            if doctype == "Item Variant Attribute":
                parents = filters["parent"][1]
                rows = [row for row in attribute_rows if row.parent in parents]
                if order_by == "idx asc":
                    return sorted(rows, key=lambda row: row.idx)
                return list(reversed(rows))
            raise AssertionError(f"unexpected doctype {doctype}")

        pos_profile = json.dumps({"name": "POS-1", "selling_price_list": "Standard Selling"})
        with (
            patch.object(self.details.frappe, "get_all", side_effect=fake_get_all),
            patch.object(self.details, "get_items_details", return_value=[]),
        ):
            result = self.details.get_item_variants(pos_profile, "FRIES")

        self.assertEqual(list(result["attributes_meta"]), ["Size", "Flavor", "Amount"])


class TestAddonAnswer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        modules = patch.dict(sys.modules, _install_stubs())
        modules.start()
        cls.addClassCleanup(modules.stop)
        cls.details = _load_details()

    def _run(self, template_allows=1, add_ons=True):
        items, attributes, bundles = _menu(template_allows, add_ons)

        def get_value(doctype, name, fieldname=None, *args, **kwargs):
            if doctype != "Item":
                raise AssertionError(f"unexpected doctype {doctype}")
            row = next((row for row in items if row["name"] == name), None)
            return row.get(fieldname, 0) if row else 0

        pos_profile = json.dumps({"name": "POS-1", "selling_price_list": "Standard Selling"})
        with (
            patch.object(self.details.frappe, "get_all", side_effect=_fake_get_all(items, attributes, bundles)),
            patch.object(self.details.frappe.db, "get_value", side_effect=get_value),
            patch.object(self.details, "get_items_details", side_effect=_details_for) as details_mock,
        ):
            result = self.details.get_item_variants(pos_profile, "FRIES")
        return result, details_mock

    def test_offers_only_enabled_priced_sales_add_ons_of_the_group(self):
        result, _ = self._run()

        addons = {addon["item_code"]: addon for addon in result["addons"]}
        self.assertEqual(sorted(addons), ["ADD-ON-BBQ", "ADD-ON-CHEESE", "ADD-ON-SOUR-CREAM"])
        self.assertEqual(addons["ADD-ON-CHEESE"]["item_name"], "Add-on: Cheese")
        self.assertEqual(addons["ADD-ON-CHEESE"]["price_list_rate"], 15)

    def test_no_add_ons_when_the_template_does_not_allow_them(self):
        result, _ = self._run(template_allows=0)

        self.assertEqual(result["addons"], [])

    def test_plain_cup_allows_no_add_on(self):
        result, _ = self._run()

        allowed = {variant["item_code"]: variant["allowed_addons"] for variant in result["variants"]}
        self.assertEqual(allowed["FRIES-R-PLAIN-NORMAL"], [])
        self.assertEqual(sorted(allowed["FRIES-R-BBQ-NORMAL"]), ["ADD-ON-CHEESE", "ADD-ON-SOUR-CREAM"])

    def test_cup_does_not_allow_an_add_on_with_its_own_powder(self):
        result, _ = self._run()

        allowed = {variant["item_code"]: variant["allowed_addons"] for variant in result["variants"]}
        self.assertEqual(sorted(allowed["FRIES-R-BBQ-NORMAL"]), ["ADD-ON-CHEESE", "ADD-ON-SOUR-CREAM"])
        self.assertEqual(sorted(allowed["FRIES-R-CHEESE-NORMAL"]), ["ADD-ON-BBQ", "ADD-ON-SOUR-CREAM"])

    def test_empty_add_ons_group_gives_no_add_ons_and_no_error(self):
        result, _ = self._run(add_ons=False)

        self.assertEqual(result["addons"], [])
        self.assertEqual(sorted(v["item_code"] for v in result["variants"]), VARIANT_CODES)
        self.assertTrue(all(variant["allowed_addons"] == [] for variant in result["variants"]))

    def test_one_details_call_prices_the_variants_and_the_add_ons(self):
        result, details_mock = self._run()

        self.assertEqual(details_mock.call_count, 1)
        sent = {row["item_code"] for row in json.loads(details_mock.call_args.args[1])}
        self.assertTrue(set(VARIANT_CODES) <= sent, "the variants are not in the get_items_details call")
        self.assertTrue(
            {"ADD-ON-CHEESE", "ADD-ON-BBQ", "ADD-ON-SOUR-CREAM"} <= sent,
            "the add-ons are not in the get_items_details call",
        )
        self.assertEqual(sorted(v["item_code"] for v in result["variants"]), VARIANT_CODES)


class TestAddonFields(unittest.TestCase):
    app_root = REPO_ROOT / "posawesome"

    def _custom_field(self, dt, fieldname):
        fields = json.loads((self.app_root / "fixtures" / "custom_field.json").read_text())
        matches = [field for field in fields if field.get("dt") == dt and field.get("fieldname") == fieldname]
        self.assertEqual(len(matches), 1, f"{dt}.{fieldname} is not a custom field")
        return matches[0]

    def test_allow_addons_is_an_off_check_that_shows_for_templates(self):
        field = self._custom_field("Item", "posa_allow_addons")

        self.assertEqual(field["fieldtype"], "Check")
        self.assertEqual(field["default"], "0")
        self.assertEqual(field["depends_on"], "has_variants")

    def test_addon_of_is_a_read_only_data_field_hidden_from_print_and_copy(self):
        field = self._custom_field("Sales Invoice Item", "posa_addon_of")

        self.assertEqual(field["fieldtype"], "Data")
        self.assertEqual(field["read_only"], 1)
        self.assertEqual(field["print_hide"], 1)
        self.assertEqual(field["no_copy"], 1)

    def test_hooks_exports_both_fields(self):
        tree = ast.parse((self.app_root / "hooks.py").read_text())
        fixtures = next(
            node.value
            for node in tree.body
            if isinstance(node, ast.Assign)
            and any(isinstance(target, ast.Name) and target.id == "fixtures" for target in node.targets)
        )
        names = {
            node.value
            for node in ast.walk(fixtures)
            if isinstance(node, ast.Constant) and isinstance(node.value, str)
        }

        self.assertTrue("Item-posa_allow_addons" in names, "hooks.py fixtures lack Item-posa_allow_addons")
        self.assertTrue("Sales Invoice Item-posa_addon_of" in names, "hooks.py fixtures lack Sales Invoice Item-posa_addon_of")


if __name__ == "__main__":
    unittest.main()
