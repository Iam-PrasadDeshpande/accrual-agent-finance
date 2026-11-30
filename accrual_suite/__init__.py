"""Accrual suite: domain layers behind the thin Streamlit pages.

  engine.py    bridge to the unchanged JavaScript accrual and report engine (Node)
  adapters.py  data access behind one interface (synthetic here; read-only SAP is disabled in the cloud)
  planner.py   deterministic question router (no model)
  agents.py    the five agents and their typed tools (the MCP tool names)
  session.py   per-viewer state: current run, trace, history
  release.py   release manifest and test evidence
  ui.py        theme, shell bar, footer, page wrapper
Pages may import accrual_suite only; tests enforce that they never call the engine or Node directly.
"""
APP_VERSION = "15.1.0"
