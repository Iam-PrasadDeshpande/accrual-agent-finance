"""Acceptance checks for the Streamlit edition.  Run: python tests/test_cloud.py   (needs node on PATH)"""
import hashlib, io, json, os, subprocess, sys, tempfile, zipfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
ORIGINAL = os.environ.get("ORIGINAL_UI5_DIR", os.path.join(os.path.dirname(ROOT), "accrual-ui5-agent"))
ok_n = fail_n = 0


def ok(cond, name, extra=""):
    global ok_n, fail_n
    if cond:
        ok_n += 1; print("PASS", name)
    else:
        fail_n += 1; print("FAIL", name, extra)


from app import lib
from streamlit.testing.v1 import AppTest

# 1. every page starts without an exception
PAGES = ["1_Accrual_Agent", "2_Business_Process", "3_Finance_Reports", "4_Architecture_MCP", "5_Validation_Governance", "6_Download_Installation"]
for p in PAGES:
    at = AppTest.from_file(os.path.join(ROOT, "pages", p + ".py"), default_timeout=60).run()
    ok(not at.exception, "page " + p + " renders", [str(e.value)[:200] for e in at.exception])

# 2. reconciliation with the ORIGINAL engine (tools/run_engine.js of the UI5 project, same data)
if os.path.isdir(ORIGINAL):
    d = lib.mock()
    for period in ["2026-11", "2026-10"]:
        tmp = tempfile.mkdtemp()
        ds = os.path.join(tmp, "d.json"); out = os.path.join(tmp, "o.json")
        # the original tool needs resolved timestamps like the app does
        from datetime import datetime, timedelta, timezone
        now2h = (datetime.now(timezone.utc) - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        res = json.loads(json.dumps(d).replace("@now-2h", now2h))
        json.dump(res, open(ds, "w"))
        subprocess.run(["node", os.path.join(ORIGINAL, "tools", "run_engine.js"), ds, period, "Rules", out], check=True, capture_output=True)
        orig = json.load(open(out))
        mine = lib.run_engine(period)["record"]
        same = (orig["summary"] == mine["summary"]) and ([(l["id"], l["status"], l["amount_cc"]) for l in orig["lines"]] == [(l["id"], l["status"], l["amount_cc"]) for l in mine["lines"]]) and orig["run_key"] == mine["run_key"]
        ok(same, "reconciles with original engine, period " + period, (orig["summary"], mine["summary"]))
        ok(orig["journals"] == mine["journals"], "journals identical, period " + period)
else:
    ok(False, "original UI5 project found for reconciliation", ORIGINAL)

# 3. workbook and report
rec = lib.run_engine("2026-11", report="all")
wb = lib.workbook_bytes(rec["record"])
import openpyxl
sheets = openpyxl.load_workbook(io.BytesIO(wb)).sheetnames
ok(sheets == ["Summary", "Lines", "Gates", "Journals (simulated)"], "workbook has four sheets", sheets)
n_lines = openpyxl.load_workbook(io.BytesIO(wb))["Lines"].max_row - 1
ok(n_lines == len(rec["record"]["lines"]), "workbook line count equals engine lines")
ok("<html" in rec["reportHtml"].lower() and len(rec["reportHtml"]) > 5000, "role report HTML generated")

# 4. assistant answers from the engine
a = lib.run_engine("2026-11", question="what is blocked")["answer"]
ok(isinstance(a.get("answer"), str) and len(a["answer"]) > 10, "assistant answers")

# 5. ZIP: checksum, manifest, recursive inspection
rel = lib.release()
zp = lib.path("dist", rel["file"])
data = open(zp, "rb").read()
ok(hashlib.sha256(data).hexdigest() == rel["sha256"] and len(data) == rel["bytes"], "zip checksum and size match manifest")
z = zipfile.ZipFile(io.BytesIO(data))
names = z.namelist()
ok(z.testzip() is None, "zip integrity")
bad = [n for n in names if n.lower().rsplit("/",1)[-1] in (".env","secrets.env") or n.lower().endswith((".db", ".zip", ".jsonl", ".pem", ".key")) or "/api_definitions/" in n and not n.endswith("README.txt") or "HANDOVER" in n.upper() or "DEFECTS" in n.upper()]
ok(not bad, "zip has no credentials, databases, nested archives, handovers", bad)
sys.path.insert(0, os.path.join(ROOT, "tools"))
import re
leak = []
for n in names:
    try:
        t = z.read(n).decode("utf-8")
    except UnicodeDecodeError:
        continue
    if re.search(r"[\w.+-]+@(?!evil\.example|s4\.example|example\.)[\w-]+\.[a-z]{2,}", t) or re.search(r"C:\\Users\\(?!<you>)[A-Za-z]", t) or re.search(r"(ghp_|gho_|github_pat_|sk-[A-Za-z0-9]{20,})", t):
        leak.append(n)
ok(not leak, "zip text files hold no e-mail, user path or token", leak)
ok(any(n.endswith("start.bat") for n in names) and any(n.endswith("server.py") for n in names), "zip holds the app")

# 6. repo hygiene: nothing secret or restricted in the repo itself
tracked = []
for d_, ds_, fs_ in os.walk(ROOT):
    ds_[:] = [x for x in ds_ if x not in (".git", "__pycache__")]
    tracked += [os.path.join(d_, f) for f in fs_]
rel_paths = [os.path.relpath(p, ROOT).replace(os.sep, "/") for p in tracked]
ok(not [p for p in rel_paths if p.endswith((".env", ".db", ".pem")) or "secrets" in p], "repo holds no secret files")
ok(not re.search(r"urllib|requests\.|http\.client|socket\.", "".join(open(os.path.join(ROOT, f), encoding="utf-8").read() for f in ["app/lib.py", "streamlit_app.py"] + ["pages/" + p + ".py" for p in PAGES])), "cloud code has no network client (no SAP / Portkey calls)")

# 7. session isolation: two sessions, different thresholds, no shared state
a1 = AppTest.from_file(os.path.join(ROOT, "pages", "1_Accrual_Agent.py"), default_timeout=60).run()
a2 = AppTest.from_file(os.path.join(ROOT, "pages", "1_Accrual_Agent.py"), default_timeout=60).run()
a1.button[0].click().run()
a2.run()
ok("run" in a1.session_state and "run" not in a2.session_state, "session isolation: run in one session is invisible to another")
a1.number_input[0].set_value(5000).run(); a1.button[0].click().run()
ok(a1.session_state["run"]["summary"] != lib.run_engine("2026-11")["record"]["summary"], "what-if threshold changes only that session")

print("\n%d passed, %d failed" % (ok_n, fail_n))
sys.exit(1 if fail_n else 0)
