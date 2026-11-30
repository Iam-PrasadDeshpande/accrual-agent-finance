"""Data access behind one interface. The cloud edition ships only the synthetic adapter."""
import json
import os

from . import engine


class AdapterDisabled(RuntimeError):
    pass


class SyntheticAdapter:
    name = "synthetic"
    live = False

    def datasets(self):
        return json.load(open(engine.path("data", "mock.json"), encoding="utf-8"))

    def rows(self, dataset):
        return self.datasets().get(dataset, [])


class SapReadOnlyAdapter:
    """Placeholder for the Windows app's read-only S/4HANA adapter (GET only, owner login). Disabled here on purpose."""
    name = "sap_odata (read only)"
    live = True

    def datasets(self):
        raise AdapterDisabled("Live SAP access is disabled in the cloud edition. Use the Windows app after the owner logs in.")

    rows = datasets


def get_adapter(kind="synthetic"):
    if kind == "synthetic":
        return SyntheticAdapter()
    if kind in ("sap", "sap_odata"):
        return SapReadOnlyAdapter()
    raise ValueError("unknown adapter " + kind)
