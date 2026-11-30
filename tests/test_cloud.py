"""Acceptance checks for the Streamlit edition.  Run: python tests/test_cloud.py   (needs node on PATH)
Writes accrual_suite/release_evidence.json (shown in the app footer)."""
import ast, glob, hashlib, io, json, os, re, subprocess, sys, tempfile, zipfile
from datetime import datetime, timedelta, timezone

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


from accrual_suite import adapters, agents, engine, planner, release
from streamlit.testing.v1 import AppTest

DATA = adapters.get_adapter().datasets()
REC = engine.run_engine(DATA, "2026-11")["record"]
PAGES = sorted(os.path.basename(p)[:-3] for p in glob.glob(os.path.join(ROOT, "pages", "*.py")))

# 1. layering: pages never call the engine, Node or the filesystem directly
BAD_IMPORTS = {"subprocess", "os", "hashlib", "zipfile", "socket", "urllib", "requests", "http"}
viol = []
for p in PAGES:
    tree = ast.parse(open(os.path.join(ROOT, "pages", p + ".py"), encoding="utf-8").read())
    for n in ast.walk(tree):
        mods = [a.name.split(".")[0] for a in n.names] if isinstance(n, ast.Import) else ([n.module.split(".")[0]] if isinstance(n, ast.ImportFrom) and n.module else [])
        viol += [(p, m) for m in mods if m in BAD_IMPORTS]
ok(not viol, "layering: pages import no subprocess, os, network or file modules", viol)
net = [f for f in glob.glob(os.path.join(ROOT, "accrual_suite", "*.py")) + [os.path.join(ROOT, "streamlit_app.py")]
       if re.search(r"urllib|requests\.|http\.client|socket\.", open(f, encoding="utf-8").read())]
ok(not net, "cloud code has no network client (no SAP / Portkey calls)", net)

# 2. navigation structure (grouped menu) and every page file is registered
entry = open(os.path.join(ROOT, "streamlit_app.py"), encoding="utf-8").read()
for sec in ["Start", "Accrual journey", "Find", "Explore", "Architecture", "Evidence"]:
    ok('"%s":' % sec in entry, "menu section " + sec)
unreg = [p for p in PAGES if "pages/%s.py" % p not in entry]
ok(not unreg, "every page file is registered in the menu", unreg)
ok(len(PAGES) == 14, "14 pages", len(PAGES))

# 3. every page renders (journey pages with a run in session, others without)
for p in PAGES:
    at = AppTest.from_file(os.path.join(ROOT, "pages", p + ".py"), default_timeout=90)
    at.session_state["run"] = REC
    at.session_state["trace"] = [{"stage": "t", "agent": "a", "tool": "get_policy", "dataset": "policy", "rows": 1, "adapter": "synthetic"}]
    at.run()
    ok(not at.exception, "page %s renders" % p, [str(e.value)[:160] for e in at.exception])
at = AppTest.from_file(os.path.join(ROOT, "pages", "j1_gates.py"), default_timeout=60).run()
ok(not at.exception and any("no run yet" in (i.value or "").lower() for i in at.info), "journey page without a run offers to start one")

# 4. planner: deterministic and routes as documented
cases = {"Accrue the month for company code 1000": ("run", "Gates agent"), "Which gates passed?": ("gates", "Gates agent"),
         "Prepare the report for the approver": ("report", "Reporting agent"), "Which lines are blocked and why?": ("review", "Review agent"),
         "What if the threshold is 500?": ("explain", "Rules agent")}
for q, (intent, agent) in cases.items():
    r1, r2 = planner.route(q), planner.route(q)
    ok(r1 == r2 and r1["intent"] == intent and r1["agent"] == agent, "planner routes: " + q, r1)
ok(planner.route("zzz")["intent"] == "unknown", "planner has a defined fallback")
ok(len(agents.STAGES) == 6 and len(agents.agent_table()) == 6, "six stages, six agents")
tools = json.load(open(engine.path("data", "mcp_tools.json")))["datasetTools"].values()
ok(all(a["typed tools"] for a in agents.agent_table()) and all(t in set(tools) for a in agents.agent_table() for t in a["typed tools"].split(", ")), "agent tools are real MCP tool names")

# 5. adapters: synthetic works, live SAP is disabled in the cloud
try:
    adapters.get_adapter("sap").datasets(); live = True
except adapters.AdapterDisabled:
    live = False
ok(not live, "live SAP adapter is disabled in the cloud edition")

# 6. scenarios (A open, B closed, C year-end) run and behave as described
for k, sc in planner.SCENARIOS.items():
    r = engine.run_engine(DATA, sc["period"])["record"]
    print("INFO scenario", k, sc["period"], "gates", [g.get("ok") for g in r["gates"]], "lines", len(r["lines"]))
ra = engine.run_engine(DATA, "2026-11")["record"]; rb = engine.run_engine(DATA, "2026-10")["record"]
ok(all(g.get("ok") for g in ra["gates"]) and len(ra["lines"]) > 0, "scenario A: gates pass and lines are built")
rc = engine.run_engine(DATA, "2026-12")["record"]
ok(any(g["name"] == "Period is open" and not g["ok"] for g in rb["gates"]) and not rb["lines"], "scenario B: closed period stops at the period gate, no lines")
ok(any("Month-end only" in g["name"] and not g["ok"] for g in rc["gates"]) and not rc["lines"], "scenario C: year-end stops at the year-end gate, no lines")

# 7. reconciliation with the ORIGINAL engine (tools/run_engine.js of the UI5 project, same data)
if os.path.isdir(ORIGINAL):
    now2h = (datetime.now(timezone.utc) - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    res = json.loads(json.dumps(DATA).replace("@now-2h", now2h))
    for period in ["2026-11", "2026-10", "2026-12"]:
        tmp = tempfile.mkdtemp(); ds = os.path.join(tmp, "d.json"); out = os.path.join(tmp, "o.json")
        json.dump(res, open(ds, "w"))
        subprocess.run(["node", os.path.join(ORIGINAL, "tools", "run_engine.js"), ds, period, "Rules", out], check=True, capture_output=True)
        orig = json.load(open(out)); mine = engine.run_engine(DATA, period)["record"]
        same = orig["summary"] == mine["summary"] and [(l["id"], l["status"], l["amount_cc"]) for l in orig["lines"]] == [(l["id"], l["status"], l["amount_cc"]) for l in mine["lines"]] and orig["run_key"] == mine["run_key"]
        ok(same, "reconciles with original engine, period " + period, (orig["summary"], mine["summary"]))
        ok(orig["journals"] == mine["journals"], "journals identical, period " + period)
else:
    ok(False, "original UI5 project found for reconciliation", ORIGINAL)

# 8. workbook, report, assistant
rec = engine.run_engine(DATA, "2026-11", report="all")
import openpyxl
wbk = openpyxl.load_workbook(io.BytesIO(engine.workbook_bytes(rec["record"])))
ok(wbk.sheetnames == ["Summary", "Lines", "Gates", "Journals (simulated)"], "workbook has four sheets", wbk.sheetnames)
ok(wbk["Lines"].max_row - 1 == len(rec["record"]["lines"]), "workbook line count equals engine lines")
ok("<html" in rec["reportHtml"].lower() and len(rec["reportHtml"]) > 5000, "role report HTML generated")
a = engine.run_engine(DATA, "2026-11", question="what is blocked")["answer"]
ok(isinstance(a.get("answer"), str) and len(a["answer"]) > 10, "assistant answers")

# 9. ZIP: checksum, manifest, recursive inspection
rel = release.release()
data = open(engine.path("dist", rel["file"]), "rb").read()
ok(hashlib.sha256(data).hexdigest() == rel["sha256"] and len(data) == rel["bytes"], "zip checksum and size match manifest")
z = zipfile.ZipFile(io.BytesIO(data)); names = z.namelist()
ok(z.testzip() is None, "zip integrity")
bad = [n for n in names if n.lower().rsplit("/", 1)[-1] in (".env", "secrets.env") or n.lower().endswith((".db", ".zip", ".jsonl", ".pem", ".key")) or ("/api_definitions/" in n and not n.endswith("README.txt")) or "HANDOVER" in n.upper() or "DEFECTS" in n.upper()]
ok(not bad, "zip has no credentials, databases, nested archives, handovers", bad)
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

# 10. repo hygiene
tracked = [os.path.join(d, f) for d, ds, fs in os.walk(ROOT) if not any(x in d for x in (".git", "__pycache__")) for f in fs]
rp = [os.path.relpath(p, ROOT).replace(os.sep, "/") for p in tracked]
ok(not [p for p in rp if p.endswith((".env", ".db", ".pem")) or "secrets" in p.lower()], "repo holds no secret files")
ok("NOTICE.md" in rp, "NOTICE.md present")

# 11. session isolation: two sessions, no shared state
a1 = AppTest.from_file(os.path.join(ROOT, "pages", "j3_rules.py"), default_timeout=90); a1.run()
a2 = AppTest.from_file(os.path.join(ROOT, "pages", "j3_rules.py"), default_timeout=90); a2.run()
a1.button(key="inline_run").click().run()
a2.run()
ok("run" in a1.session_state and "run" not in a2.session_state, "session isolation: a run in one session is invisible to another")
ok(len(a1.session_state["history"]) == 1 and "history" not in a2.session_state, "run history is per session")
a1.number_input[0].set_value(5000); a1.button[0].click().run()
ok(a1.session_state["run"]["summary"] != REC["summary"], "what-if threshold changes only that session")

# evidence file for the footer
json.dump({"passed": ok_n, "failed": fail_n, "at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%MZ"), "suite": "tests/test_cloud.py"},
          open(engine.path("accrual_suite", "release_evidence.json"), "w"))
print("\n%d passed, %d failed" % (ok_n, fail_n))
sys.exit(1 if fail_n else 0)
