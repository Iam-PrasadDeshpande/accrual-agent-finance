import json
import pandas as pd, streamlit as st
from accrual_suite import engine, ui

S = st.session_state


@ui.page("5 Approve and simulate", "Approval agent: escalation limit, approval, simulated posting and reversal.", "Accrual journey", needs_run=True)
def body(rec):
    if not rec["lines"]:
        st.warning("Nothing to approve: the gates stopped the run.")
        return
    s = rec["summary"]
    c = st.columns(3)
    c[0].metric("Accepted total (%s)" % s["ccy"], "{:,.2f}".format(s["accepted_total_cc"]))
    c[1].metric("Journals built", len(rec["journals"]))
    c[2].metric("Escalation", "Second approver" if s.get("escalate") else "Not needed")
    if s.get("escalate"):
        st.warning("Total is above the escalation threshold: a second approver is required.")
    jr = []
    for j in rec["journals"]:
        for it in j.get("items", []):
            jr.append({"reference": j["header"].get("reference"), "ledger": j.get("ledger"), **engine.flat(it)})
    if jr:
        st.dataframe(pd.DataFrame(jr), hide_index=True, width="stretch")
    if st.button("Approve and simulate posting", type="primary"):
        S["approved"] = {"run_key": rec["run_key"], "journals": len(rec["journals"])}
    if S.get("approved") and S["approved"]["run_key"] == rec["run_key"]:
        st.success("Simulated: %d journal(s) for run %s. Nothing was sent anywhere." % (S["approved"]["journals"], rec["run_key"]))
    st.download_button("Download run record (JSON)", json.dumps(rec, indent=1), file_name="run_%s.json" % rec["run_key"], mime="application/json")


body()
