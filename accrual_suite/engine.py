"""Bridge to the unchanged JavaScript accrual/report engine (engine/), run through Node.
No business rule is re-implemented here. No Streamlit and no network in this module."""
import hashlib
import io
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE_TIMEOUT = 30


def path(*p):
    return os.path.join(ROOT, *p)


def run_engine(datasets, period, mode="Rules", question=None, overrides=None, report=None):
    """One engine run in a fresh Node process; nothing is shared between calls."""
    req = {"datasets": datasets, "period": period, "mode": mode}
    if question:
        req["question"] = question
    if overrides:
        req["overrides"] = overrides
    if report:
        req["report"] = report
    p = subprocess.run(["node", path("engine", "tools", "session_run.js")], input=json.dumps(req),
                       capture_output=True, text=True, encoding="utf-8", timeout=NODE_TIMEOUT)
    if p.returncode != 0:
        raise RuntimeError("engine failed: " + p.stderr[-400:])
    return json.loads(p.stdout)


def flat(l):
    return {k: (", ".join(map(str, v)) if isinstance(v, list) else v) for k, v in l.items() if not isinstance(v, dict)}


def workbook_bytes(rec):
    """Excel workbook of one run (summary, lines, gates, simulated journals), built from the engine record."""
    import pandas as pd
    s = rec.get("summary") or {}
    lines = pd.DataFrame([flat(l) for l in rec["lines"]])
    gates = pd.DataFrame(rec["gates"])
    jr = []
    for j in rec.get("journals", []):
        for it in j.get("items", []):
            jr.append({"reference": j["header"].get("reference"), "ledger": j.get("ledger"), **flat(it)})
    summ = pd.DataFrame([{"item": k, "value": json.dumps(v) if isinstance(v, (dict, list)) else v} for k, v in s.items()] + [
        {"item": "run_key", "value": rec["run_key"]}, {"item": "rule_version", "value": rec["rule_version"]},
        {"item": "period", "value": rec["parameters"]["period"]}, {"item": "note", "value": rec["note"]}])
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as w:
        summ.to_excel(w, sheet_name="Summary", index=False)
        lines.to_excel(w, sheet_name="Lines", index=False)
        gates.to_excel(w, sheet_name="Gates", index=False)
        pd.DataFrame(jr).to_excel(w, sheet_name="Journals (simulated)", index=False)
    return buf.getvalue()


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def sha256_file(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()
