import pandas as pd, streamlit as st
from accrual_suite import engine, ui


@ui.page("4 Review", "Review agent: proposed, for review, excluded or blocked, and why.", "Accrual journey", needs_run=True)
def body(rec):
    if not rec["lines"]:
        st.warning("Nothing to review: the gates stopped the run.")
        return
    s = rec["summary"]
    c = st.columns(5)
    for col, (lab, key) in zip(c, [("Proposed", "PROPOSED"), ("Review", "REVIEW"), ("Excluded", "EXCLUDED"), ("Blocked", "BLOCKED")]):
        col.metric(lab, s["counts"].get(key, 0))
    c[4].metric("Accepted total (%s)" % s["ccy"], "{:,.2f}".format(s["accepted_total_cc"]))
    tabs = st.tabs(["Proposed", "Review", "Excluded", "Blocked"])
    for tab, key in zip(tabs, ["PROPOSED", "REVIEW", "EXCLUDED", "BLOCKED"]):
        with tab:
            rows = [engine.flat(l) for l in rec["lines"] if l["status"] == key]
            if rows:
                df = pd.DataFrame(rows)
                st.dataframe(df[[x for x in ["id", "type", "ref", "basis", "reason_code", "reason", "flags", "amount_cc"] if x in df.columns]], hide_index=True, width="stretch")
            else:
                st.caption("None.")


body()
