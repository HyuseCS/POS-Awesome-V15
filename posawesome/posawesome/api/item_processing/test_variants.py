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
                return [
                    dict(row)
                    for row in items
                    if row["variant_of"] == filters["variant_of"]
                    and row["disabled"] == filters["disabled"]
                ]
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


if __name__ == "__main__":
    unittest.main()
