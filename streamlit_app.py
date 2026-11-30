"""Accrual Agent - Streamlit edition (cloud, synthetic data only). Run: streamlit run streamlit_app.py
Look and feel: SAP Fiori "Quartz Light" style cockpit (shell bar, blue tabs, cards, laptop-download card, footer)."""
import hashlib
import streamlit as st
from app import lib

st.set_page_config(page_title="Accrual Agent Cockpit", page_icon="📒", layout="wide", initial_sidebar_state="collapsed")
st.html("""<style>
@import url('https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@400;600;700&display=swap');
:root {--q-blue:#0a6ed1; --q-text:#32363a; --q-sub:#6a6d70; --q-bg:#f5f6f7; --q-line:#d9d9d9; --q-card:#fff}
html, body, [class*="st-"], .stApp {font-family:'Source Sans 3','72',Arial,sans-serif!important; color:var(--q-text)}
.stApp {background:var(--q-bg)}
header[data-testid='stHeader'] {background:#fff; border-bottom:1px solid var(--q-line)}
[data-testid='stToolbarActions'], [data-testid='stMainMenu'], [data-testid='stAppDeployButton'], [data-testid='stDecoration'], #MainMenu, footer, [data-testid='stSidebar'], [data-testid='stSidebarCollapsedControl'] {display:none!important}
.block-container {max-width:1100px; padding:3.9rem 1rem 1rem 1rem!important}
.shell {display:flex; align-items:center; gap:1rem; background:#fff; border-bottom:1px solid var(--q-line); margin:0 -50vw 1.2rem -50vw; padding:.55rem calc(50vw + 1rem); position:relative; left:0}
.shell .logo {width:34px; height:34px; border-radius:7px; background:var(--q-blue); color:#fff; font-weight:700; display:flex; align-items:center; justify-content:center; font-size:1.1rem}
.shell .eyebrow {font-size:.62rem; letter-spacing:.09em; font-weight:700; color:var(--q-sub); text-transform:uppercase}
.shell .ttl {font-weight:700; font-size:1.05rem}
.shell .sp {flex:1}
.shell .pill {border:1px solid var(--q-blue); color:var(--q-blue); background:#ebf5fe; border-radius:5px; padding:.25rem .6rem; font-size:.68rem; font-weight:700; letter-spacing:.06em}
.shell .theme {font-size:.78rem; color:var(--q-sub)}
h1 {font-weight:700!important; font-size:2rem!important}
[data-testid="stMetric"], [data-testid="stDataFrame"], div[data-testid="stAlert"], .stTable {background:var(--q-card); border-radius:8px}
[data-testid="stMetric"] {border:1px solid var(--q-line); padding:.7rem .9rem; box-shadow:0 0 0 1px rgba(0,0,0,.02), 0 2px 4px rgba(0,0,0,.05)}
.stButton>button[kind="primary"], .stDownloadButton>button[kind="primary"] {background:var(--q-blue); border-color:var(--q-blue); color:#fff; font-weight:600; border-radius:6px}
.stButton>button, .stDownloadButton>button {border-radius:6px; font-weight:600}
.stButton>button[kind="primary"] *, .stDownloadButton>button[kind="primary"] * {color:#fff!important}
[data-testid="stNavigation"], nav[aria-label] {background:transparent}
.st-key-laptop {border:1px dashed #89b7e8; background:#f2f8fe; border-radius:8px; padding:.8rem 1rem; margin-top:1.4rem}
.foot {margin-top:1rem; padding-top:.6rem; border-top:1px solid var(--q-line); font-size:.78rem; color:var(--q-sub)}
.foot b {color:var(--q-text)}
</style>""")
st.html('<div class="shell"><div class="logo">A</div><div><div class="eyebrow">SAP Finance Agent Cockpit / Local demo</div><div class="ttl">Accrual Agent</div></div>'
        '<div class="sp"></div><span class="theme">Theme&nbsp; SAP Quartz Light</span><span class="pill">LOCAL SIMULATION</span></div>')

pages = [
    st.Page("pages/1_Accrual_Agent.py", title="Accrual Agent", icon="🤖", default=True),
    st.Page("pages/2_Business_Process.py", title="Business Process", icon="🧭"),
    st.Page("pages/3_Finance_Reports.py", title="Finance Reports", icon="📊"),
    st.Page("pages/4_Architecture_MCP.py", title="Architecture & MCP", icon="🧩"),
    st.Page("pages/5_Validation_Governance.py", title="Validation & Governance", icon="✅"),
    st.Page("pages/6_Download_Installation.py", title="Download & Installation", icon="⬇️"),
]
current = st.navigation(pages, position="top")
current.run()

# "Run it on your laptop" card on every page, like the reference cockpit
rel = lib.release()
with st.container(key="laptop"):
    c1, c2 = st.columns([4, 1])
    c1.markdown("**Run it on your laptop**  \nWindows bundle. Python is needed on first launch. %.0f KB · SHA-256 `%s…`" % (rel["bytes"] / 1024, rel["sha256"][:12]))
    data = open(lib.path("dist", rel["file"]), "rb").read()
    ok = hashlib.sha256(data).hexdigest() == rel["sha256"]
    c2.download_button("Download Windows bundle ↓", data, file_name=rel["file"], mime="application/zip", disabled=not ok, key="dl_footer")
st.html('<div class="foot"><b>Demo and learning purposes only.</b> Synthetic finance data; no live SAP or cloud system is connected.</div>')
