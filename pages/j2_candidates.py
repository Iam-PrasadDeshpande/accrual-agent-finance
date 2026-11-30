import pandas as pd, streamlit as st
from accrual_suite import engine, ui


@ui.page("2 Find candidates", "Candidates agent: which commitments may need an accrual?", "Accrual journey", needs_run=True)
def body(rec):
    if not rec["lines"]:
        st.warning("No candidates: the gates stopped the run (see step 1).")
        return
    df = pd.DataFrame([engine.flat(l) for l in rec["lines"]])
    by = df.groupby("type").agg(candidates=("id", "count"), amount_cc=("amount_cc", "sum")).reset_index()
    cols = st.columns(max(1, len(by)))
    for col, (_, r) in zip(cols, by.iterrows()):
        col.metric(r["type"], int(r["candidates"]), "{:,.2f} total".format(r["amount_cc"]))
    show = [c for c in ["id", "type", "ref", "status", "basis", "doc_ccy", "amount_doc", "amount_cc"] if c in df.columns]
    st.dataframe(df[show], hide_index=True, width="stretch")
    if rec.get("stats"):
        with st.expander("Candidate statistics from the engine"):
            st.json(rec["stats"])


body()
