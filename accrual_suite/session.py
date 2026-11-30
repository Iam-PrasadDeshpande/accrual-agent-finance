"""Per-viewer state (st.session_state): the current run, its tool trace and a run history.
Every browser session has its own copy; nothing is written to disk or shared."""
import time

import streamlit as st

from . import adapters, agents, engine, planner

S = st.session_state


def periods():
    return sorted({p["period"] for p in adapters.get_adapter().rows("periodStatus")})


def policy():
    return adapters.get_adapter().rows("policy")[0]


def current_run():
    return S.get("run")


def trace():
    return S.get("trace", [])


def history():
    return S.get("history", [])


def start_run(period, mode="Rules", threshold=None, scenario=None):
    """Read the datasets through the adapter (one traced tool call each) and run the engine."""
    ad = adapters.get_adapter()
    t0 = time.time()
    data = ad.datasets()
    steps = []
    for stage, title, agent, _ in agents.STAGES[:5]:
        for ds in agents.AGENT_DATASETS.get(agent, []):
            steps.append({"stage": "%s %s" % (stage, title), "agent": agent, "tool": agents.tool_name(ds), "dataset": ds, "rows": len(data.get(ds, [])), "adapter": ad.name})
    base = int(policy()["line_threshold"])
    ov = {"line_threshold": int(threshold)} if threshold is not None and int(threshold) != base else None
    rec = engine.run_engine(data, period, mode, overrides=ov)["record"]
    steps.append({"stage": "3 Apply rules", "agent": "Rules agent", "tool": "accrual engine (JavaScript, unchanged)", "dataset": "-", "rows": len(rec["lines"]), "adapter": "engine"})
    S["run"] = rec
    S["trace"] = steps
    S["approved"] = None
    S["scenario"] = scenario
    S["threshold"] = int(threshold) if threshold is not None else base
    S["history"] = (S.get("history", []) + [{"run_key": rec["run_key"], "period": period, "mode": mode, "threshold": S["threshold"],
                                             "gates_ok": all(g.get("ok") for g in rec["gates"]), "lines": len(rec["lines"]),
                                             "accepted_total": (rec.get("summary") or {}).get("accepted_total_cc"), "seconds": round(time.time() - t0, 2)}])[-20:]
    return rec


def ask(question):
    """Plan, route, answer. Returns {route, answer}. Runs the default scenario first when there is no run yet."""
    r = planner.route(question)
    rec = current_run()
    if r["intent"] == "run":
        rec = start_run(S.get("period_choice", "2026-11"), "Rules", S.get("threshold"))
        return {"route": r, "answer": "Run %s. %s" % (rec["run_key"], agents.status_answer(rec))}
    if not rec:
        rec = start_run("2026-11", "Rules")
        pre = "No run yet, so I ran the default scenario (2026-11) first. "
    else:
        pre = ""
    if r["intent"] == "gates":
        return {"route": r, "answer": pre + agents.gates_answer(rec)}
    if r["intent"] in ("review", "approve", "report", "unknown") and "why" not in question.lower():
        return {"route": r, "answer": pre + agents.status_answer(rec)}
    thr = S.get("threshold")
    ov = {"line_threshold": int(thr)} if thr is not None and int(thr) != int(policy()["line_threshold"]) else None
    a = engine.run_engine(adapters.get_adapter().datasets(), rec["parameters"]["period"], rec["parameters"]["mode"], question=question, overrides=ov)["answer"]
    return {"route": r, "answer": pre + a["answer"]}
