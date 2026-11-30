import streamlit as st, streamlit.components.v1 as components
from accrual_suite import adapters, engine, ui

S = st.session_state


@ui.page("6 Report", "Reporting agent: role reports and the Excel workbook, from the unchanged report engine.", "Accrual journey", needs_run=True)
def body(rec):
    role = st.selectbox("Report for", ["all", "preparer", "approver", "admin", "auditor"])
    if st.button("Generate", type="primary"):
        out = engine.run_engine(adapters.get_adapter().datasets(), rec["parameters"]["period"], rec["parameters"]["mode"], report=role,
                                overrides={"line_threshold": S["threshold"]} if S.get("threshold") is not None else None)
        S["rep"] = {"rec": out["record"], "html": out["reportHtml"], "role": role}
    r = S.get("rep")
    if r:
        st.download_button("Download report (HTML)", r["html"], file_name="run_report_%s.html" % r["role"], mime="text/html")
        if r["rec"]["lines"]:
            st.download_button("Download workbook (Excel)", engine.workbook_bytes(r["rec"]), file_name="accrual_run_%s.xlsx" % r["rec"]["run_key"],
                               mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        components.html(r["html"], height=800, scrolling=True)


body()
