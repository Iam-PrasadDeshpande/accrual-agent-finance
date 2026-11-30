"""Accrual Agent suite - Streamlit edition (cloud, synthetic data only). Run: streamlit run streamlit_app.py
Pages are thin; the logic lives in accrual_suite/. See accrual_suite/__init__.py for the layers."""
import streamlit as st

from accrual_suite import ui

st.set_page_config(page_title="Accrual Agent Suite", page_icon="📒", layout="wide", initial_sidebar_state="expanded")
ui.theme()

P = st.Page
nav = st.navigation({
    "Start": [P("pages/home.py", title="My Home", icon="🏠", default=True)],
    "Accrual journey": [
        P("pages/j1_gates.py", title="1 Check gates", icon="🚦"),
        P("pages/j2_candidates.py", title="2 Find candidates", icon="🔎"),
        P("pages/j3_rules.py", title="3 Apply rules", icon="🧮"),
        P("pages/j4_review.py", title="4 Review", icon="🧐"),
        P("pages/j5_approve.py", title="5 Approve and simulate", icon="✅"),
        P("pages/j6_report.py", title="6 Report", icon="📊"),
    ],
    "Find": [P("pages/find.py", title="Find a document", icon="🔍")],
    "Explore": [
        P("pages/dataflow.py", title="How data flows", icon="🧭"),
        P("pages/ask.py", title="Ask the accrual agents", icon="🤖"),
    ],
    "Architecture": [
        P("pages/live_run.py", title="Live run", icon="⚙️"),
        P("pages/architecture.py", title="Complete architecture and MCP", icon="🧩"),
    ],
    "Evidence": [
        P("pages/validation.py", title="Validation and governance", icon="🛡️"),
        P("pages/download.py", title="Download and installation", icon="⬇️"),
    ],
})
ui.shell(nav.title)
nav.run()
ui.laptop_card()
ui.footer()
