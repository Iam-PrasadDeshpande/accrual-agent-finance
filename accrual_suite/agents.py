"""The five agents of the accrual journey and their typed tools (the read-only MCP tool names).
Agents here are deterministic functions of the engine result: no model, no network."""
import json

from . import engine

STAGES = [
    ("1", "Check gates", "Gates agent", "Is the period open, the data fresh and the ledger tied out?"),
    ("2", "Find candidates", "Candidates agent", "Which purchase orders, service entry sheets, contracts and estimates may need an accrual?"),
    ("3", "Apply rules", "Rules agent", "Received-not-invoiced, threshold, currency and GR/IR treatment, line by line."),
    ("4", "Review", "Review agent", "Which lines are proposed, need a human, are excluded or blocked, and why?"),
    ("5", "Approve and simulate", "Approval agent", "Escalation limit, approval, simulated posting and automatic reversal."),
    ("6", "Report", "Reporting agent", "Role reports, workbook and the audit record of the run."),
]

# which datasets (read through the typed MCP tools) each agent uses
AGENT_DATASETS = {
    "Gates agent": ["periodStatus", "policy", "glSummary"],
    "Candidates agent": ["poItems", "serviceEntrySheets", "grirItems", "contracts", "estimateScopes", "estimateHistory"],
    "Rules agent": ["policy", "accountMapping", "fxRates", "estimateAllowlist", "costCenters", "glAccounts"],
    "Review agent": ["history", "accrualEngineObjects"],
    "Approval agent": ["policy", "glSummary"],
    "Reporting agent": ["serviceInfo", "policyDocument"],
}


def tool_name(dataset):
    return json.load(open(engine.path("data", "mcp_tools.json"), encoding="utf-8"))["datasetTools"].get(dataset, dataset)


def agent_table():
    return [{"agent": a, "stages": ", ".join(s[0] for s in STAGES if s[2] == a), "typed tools": ", ".join(tool_name(d) for d in ds)} for a, ds in AGENT_DATASETS.items()]


def gates_answer(rec):
    bad = [g for g in rec["gates"] if not g.get("ok")]
    if not bad:
        return "All %d gates passed for %s." % (len(rec["gates"]), rec["parameters"]["period"])
    return "Blocked by: " + "; ".join("%s (%s)" % (g.get("name") or g.get("id"), g.get("text") or g.get("message") or g.get("detail") or "failed") for g in bad)


def status_answer(rec):
    if not rec["lines"]:
        return gates_answer(rec)
    s = rec["summary"]
    c = s["counts"]
    return "%s: %d proposed, %d for review, %d excluded, %d blocked. Accepted total %s %s%s." % (
        rec["parameters"]["period"], c.get("PROPOSED", 0), c.get("REVIEW", 0), c.get("EXCLUDED", 0), c.get("BLOCKED", 0),
        "{:,.2f}".format(s["accepted_total_cc"]), s["ccy"], ", above the escalation limit (second approver)" if s.get("escalate") else "")
