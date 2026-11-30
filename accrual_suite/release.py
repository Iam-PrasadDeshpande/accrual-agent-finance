"""Release manifest and test evidence (both are files, written by the build and the tests)."""
import json
import os

from . import engine


def release():
    return json.load(open(engine.path("dist", "release.json"), encoding="utf-8"))


def evidence():
    p = engine.path("accrual_suite", "release_evidence.json")
    try:
        return json.load(open(p, encoding="utf-8"))
    except (OSError, ValueError):
        return None
