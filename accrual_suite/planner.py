"""Deterministic planner: routes a typed question to one agent. Same question, same route, every time.
A language-model planner could replace route() behind the same return shape; it is not part of the cloud edition."""
import re

SCENARIOS = {
    "A": {"label": "A - open month-end (2026-11)", "period": "2026-11", "note": "Normal close: all gates pass."},
    "B": {"label": "B - closed period (2026-10)", "period": "2026-10", "note": "Period already closed: the \"Period is open\" gate stops this run."},
    "C": {"label": "C - year-end (2026-12)", "period": "2026-12", "note": "Year-end month: the engine puts accruals on hold unless finance confirms year-end is handled like month-end, so the year-end gate stops this run."},
}

EXAMPLES = [
    "Accrue the month for company code 1000",
    "Which gates passed or failed?",
    "Give me the status of the run",
    "Why is a purchase order accrued? (use a PO number from the run)",
    "Which lines are blocked and why?",
    "What if the threshold is 500?",
    "Explain the review lines",
    "Prepare the report for the approver",
]

_RULES = [
    ("run", "Gates agent", re.compile(r"\b(accrue|run|prepare accruals?|start)\b", re.I)),
    ("gates", "Gates agent", re.compile(r"\bgates?\b|\bperiod (open|closed)\b|\btie.?out\b|\bfresh", re.I)),
    ("report", "Reporting agent", re.compile(r"\breport|workbook|excel|audit record", re.I)),
    ("approve", "Approval agent", re.compile(r"\bapprov|escalat|post(ing)?\b|journal|revers", re.I)),
    ("review", "Review agent", re.compile(r"\bblocked|review|exclud|status|summary|how many", re.I)),
    ("explain", "Rules agent", re.compile(r"\bwhy\b|\bwhat if\b|threshold|\bbasis\b|explain|exclude line|accept line", re.I)),
    ("find", "Candidates agent", re.compile(r"\b(po|purchase order|service entry|contract|ses)\b|\d{6,}", re.I)),
]


def route(question):
    q = (question or "").strip()
    for intent, agent, rx in _RULES:
        if rx.search(q):
            return {"intent": intent, "agent": agent, "reason": "matched the %s rule" % intent}
    return {"intent": "unknown", "agent": "Review agent", "reason": "no rule matched; defaulting to the review agent"}
