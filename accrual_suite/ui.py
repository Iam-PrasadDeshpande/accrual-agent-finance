"""Look and feel and page scaffolding: Quartz-Light style cockpit with a grouped left menu."""
import hashlib

import streamlit as st

from . import APP_VERSION, engine, release, session

CSS = """<style>
@import url('https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@400;600;700&display=swap');
:root {--q-blue:#0a6ed1; --q-text:#32363a; --q-sub:#6a6d70; --q-bg:#f5f6f7; --q-line:#d9d9d9; --q-card:#fff}
html, body, .stApp, p, li, label, button, input, textarea, select, h1, h2, h3, h4, td, th, [data-testid='stMarkdownContainer'], [data-testid='stMetricValue'], [data-testid='stCaptionContainer'] {font-family:'Source Sans 3','72',Arial,sans-serif; color:var(--q-text)}
.stApp {background:var(--q-bg)}
span[data-testid='stIconMaterial'], .material-symbols-rounded, [data-testid='stExpanderToggleIcon'] span {font-family:'Material Symbols Rounded','Material Symbols Outlined'!important}
[data-testid='stToolbarActions'], [data-testid='stMainMenu'], [data-testid='stAppDeployButton'], [data-testid='stDecoration'], #MainMenu, footer {display:none!important}
header[data-testid='stHeader'] {background:transparent}
[data-testid='stSidebar'] {background:#fff; border-right:1px solid var(--q-line)}
[data-testid='stSidebarNavLink'][aria-current='page'], [data-testid='stSidebarNavLink'][aria-current='page'] span {background:#ebf5fe; color:var(--q-blue); font-weight:700}
[data-testid='stSidebarNavSeparator'] span, [data-testid='stNavSectionHeader'] {font-size:.68rem!important; letter-spacing:.09em; font-weight:700; color:var(--q-sub); text-transform:uppercase}
.block-container {max-width:1100px; padding:1rem 1.2rem 1rem 1.2rem!important}
.shell {display:flex; align-items:center; gap:1rem; background:#fff; border:1px solid var(--q-line); border-radius:8px; padding:.55rem .9rem; margin-bottom:1rem}
.shell .logo {width:34px; height:34px; border-radius:7px; background:var(--q-blue); color:#fff; font-weight:700; display:flex; align-items:center; justify-content:center; font-size:1.1rem}
.shell .eyebrow {font-size:.62rem; letter-spacing:.09em; font-weight:700; color:var(--q-sub); text-transform:uppercase}
.shell .ttl {font-weight:700; font-size:1.05rem}
.shell .sp {flex:1}
.shell .pill {border:1px solid var(--q-blue); color:var(--q-blue); background:#ebf5fe; border-radius:5px; padding:.25rem .6rem; font-size:.68rem; font-weight:700; letter-spacing:.06em}
.shell .theme {font-size:.78rem; color:var(--q-sub)}
.eyebrow2 {font-size:.68rem; letter-spacing:.09em; font-weight:700; color:var(--q-sub); text-transform:uppercase}
h1 {font-weight:700!important; font-size:2rem!important}
[data-testid="stMetric"] {background:var(--q-card); border:1px solid var(--q-line); border-radius:8px; padding:.7rem .9rem; box-shadow:0 2px 4px rgba(0,0,0,.05)}
.stButton>button, .stDownloadButton>button {border-radius:6px; font-weight:600}
.stButton>button[kind="primary"], .stDownloadButton>button[kind="primary"] {background:var(--q-blue); border-color:var(--q-blue)}
.stButton>button[kind="primary"] *, .stDownloadButton>button[kind="primary"] * {color:#fff!important}
.badge {display:inline-block; border:1px solid #89b7e8; background:#ebf5fe; color:#0a4d99; border-radius:12px; padding:.1rem .6rem; font-size:.8rem; margin:.2rem .3rem .2rem 0}
.st-key-laptop {border:1px dashed #89b7e8; background:#f2f8fe; border-radius:8px; padding:.8rem 1rem; margin-top:1.4rem}
.foot {margin-top:1rem; padding-top:.6rem; border-top:1px solid var(--q-line); font-size:.78rem; color:var(--q-sub)}
.foot b {color:var(--q-text)}
.chip {display:inline-block; border:1px solid #89b7e8; color:var(--q-blue); background:#fff; border-radius:16px; padding:.15rem .7rem; font-size:.82rem; margin:.15rem .25rem .15rem 0}
.vchip {display:inline-block; background:#ebf5fe; border:1px solid #89b7e8; color:#0a4d99; border-radius:4px; padding:0 .4rem; font-weight:700; margin-right:.5rem}
</style>"""


def theme():
    st.html(CSS)


def shell(title):
    st.html('<div class="shell"><div class="logo">A</div><div><div class="eyebrow">Accrual agent suite / Local demo</div><div class="ttl">%s</div></div>'
            '<div class="sp"></div><span class="theme">Theme&nbsp; SAP Quartz Light</span><span class="pill">LOCAL SIMULATION</span></div>' % title)


def laptop_card():
    rel = release.release()
    with st.container(key="laptop"):
        c1, c2 = st.columns([4, 1])
        c1.markdown("**Run it on your laptop**  \nWindows bundle. Python is needed on first launch. %.0f KB · SHA-256 `%s…`" % (rel["bytes"] / 1024, rel["sha256"][:12]))
        data = open(engine.path("dist", rel["file"]), "rb").read()
        ok = hashlib.sha256(data).hexdigest() == rel["sha256"]
        c2.download_button("Download Windows bundle ↓", data, file_name=rel["file"], mime="application/zip", disabled=not ok, key="dl_footer")


def footer():
    ev = release.evidence()
    stamp = ("evidence recorded %s · %d checks passed, %d failed" % (ev["at"], ev["passed"], ev["failed"])) if ev else "evidence not recorded"
    with st.expander("Status and scope notes"):
        st.markdown("**DISCLAIMER**  \n"
                    "Independent assessment prototype by Prasad Deshpande, for demonstration and learning. It is not affiliated with, sponsored or endorsed by SAP SE. "
                    "All data is synthetic and no SAP system is connected. Nothing here is a recommendation for a customer system and no accrual shown is a real posting. Provided as is, without warranty.")
        st.markdown("**TRADEMARKS**  \n"
                    "SAP, SAP S/4HANA and other SAP products and services mentioned are trademarks or registered trademarks of SAP SE (or an SAP affiliate company) in Germany and other countries. "
                    "Streamlit and other product names are trademarks of their respective owners. The SAP-style theme is inspired by public SAP design and uses no SAP assets.")
        st.markdown("**CREDITS**  \n"
                    "© 2026 Prasad Deshpande. All rights reserved. Architected, designed and developed by Prasad Deshpande. Independent work. Reference: www.prasaddeshpande.com")
        st.caption("Full notice: NOTICE.md in the repository.")
    st.html('<div class="foot"><span class="vchip">v%s</span><b>Demo and learning purposes only.</b> Synthetic finance data; no live SAP system is connected. '
            'Independent prototype, not affiliated with SAP. © 2026 Prasad Deshpande · Independent work · %s</div>' % (APP_VERSION, stamp))


def header(title, sub=None, eyebrow=None):
    if eyebrow:
        st.html('<div class="eyebrow2">%s</div>' % eyebrow)
    st.title(title)
    if sub:
        st.caption(sub)


def page(title, sub=None, eyebrow=None, needs_run=False):
    """Decorator for a page body. A page body receives the current run when needs_run=True."""
    def deco(fn):
        def wrapped():
            header(title, sub, eyebrow)
            if needs_run:
                rec = session.current_run()
                if not rec:
                    st.info("There is no run yet. Open **My Home** and press Run plan, or start one here.")
                    if st.button("Run the default scenario (2026-11)", type="primary", key="inline_run"):
                        session.start_run("2026-11", "Rules")
                        st.rerun()
                    return
                return fn(rec)
            return fn()
        return wrapped
    return deco
