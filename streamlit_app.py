"""Accrual Agent - Streamlit edition (cloud, synthetic data only). Run: streamlit run streamlit_app.py"""
import streamlit as st

st.set_page_config(page_title="Accrual Agent", page_icon="📒", layout="wide", initial_sidebar_state="collapsed")
st.html("""<style>
header[data-testid='stHeader'], #MainMenu, footer, [data-testid='stSidebar'], [data-testid='stSidebarCollapsedControl'] {display:none!important}
.block-container {max-width:1280px; padding-top:0.5rem!important}
.brandbar {display:flex; align-items:baseline; gap:.9rem; padding:.6rem 0 .4rem 0; border-bottom:1px solid rgba(128,128,128,.25); margin-bottom:.4rem}
.brandbar b {font-size:1.25rem; letter-spacing:.2px}
.brandbar span {opacity:.65; font-size:.9rem}
</style>""")
st.html('<div class="brandbar"><b>Accrual Agent</b><span>SAP Finance · Agentic AI Showcase</span></div>')
pages = [
    st.Page("pages/1_Accrual_Agent.py", title="Accrual Agent", icon="🤖", default=True),
    st.Page("pages/2_Business_Process.py", title="Business Process", icon="🧭"),
    st.Page("pages/3_Finance_Reports.py", title="Finance Reports", icon="📊"),
    st.Page("pages/4_Architecture_MCP.py", title="Architecture & MCP", icon="🧩"),
    st.Page("pages/5_Validation_Governance.py", title="Validation & Governance", icon="✅"),
    st.Page("pages/6_Download_Installation.py", title="Download & Installation", icon="⬇️"),
]
st.navigation(pages, position="top").run()
