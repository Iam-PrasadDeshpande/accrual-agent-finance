"""Shared helpers. Business logic is NOT re-implemented: every number comes from engine/ (the unchanged
UI5 engine files), run through Node. No SAP, no Portkey, no network: synthetic data only."""
import hashlib, io, json, os, subprocess
import streamlit as st

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NODE_TIMEOUT = 30
VERSION = "15.0.0"


def path(*p):
    return os.path.join(ROOT, *p)


@st.cache_data
def mock():
    return json.load(open(path("data", "mock.json"), encoding="utf-8"))


@st.cache_data
def mcp_tools():
    return json.load(open(path("data", "mcp_tools.json"), encoding="utf-8"))


@st.cache_data
def release():
    return json.load(open(path("dist", "release.json"), encoding="utf-8"))


def run_engine(period, mode="Rules", question=None, overrides=None, report=None, datasets=None):
    """One engine run in a fresh Node process. State lives only in the caller's st.session_state."""
    req = {"datasets": datasets or mock(), "period": period, "mode": mode}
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
    """Excel workbook of one run: summary, lines, gates, simulated journals. Built from the engine record."""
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


def sha256_file(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def header(title, sub=None):
    st.title(title)
    if sub:
        st.caption(sub)
    st.info("Synthetic data only. Nothing here connects to SAP, Portkey or any posting service; posting is simulated.")
