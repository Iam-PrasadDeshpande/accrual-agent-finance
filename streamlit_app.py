"""Accrual Agent - Streamlit edition (cloud, synthetic data only). Run: streamlit run streamlit_app.py"""
import streamlit as st

st.set_page_config(page_title="Accrual Agent", page_icon="📒", layout="wide")
pages = [
    st.Page("pages/1_Accrual_Agent.py", title="Accrual Agent", icon="🤖", default=True),
    st.Page("pages/2_Business_Process.py", title="Business Process", icon="🧭"),
    st.Page("pages/3_Finance_Reports.py", title="Finance Reports", icon="📊"),
    st.Page("pages/4_Architecture_MCP.py", title="Architecture & MCP", icon="🧩"),
    st.Page("pages/5_Validation_Governance.py", title="Validation & Governance", icon="✅"),
    st.Page("pages/6_Download_Installation.py", title="Download & Installation", icon="⬇️"),
]
st.sidebar.markdown("**Accrual Agent**  \nSAP Finance · Agentic AI Showcase")
st.navigation(pages).run()
