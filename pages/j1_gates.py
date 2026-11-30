import pandas as pd, streamlit as st
from accrual_suite import ui


@ui.page("1 Check gates", "Gates agent: is the period open, the data fresh and the ledger tied out?", "Accrual journey", needs_run=True)
def body(rec):
    ok = all(g.get("ok") for g in rec["gates"])
    c = st.columns(3)
    c[0].metric("Period", rec["parameters"]["period"])
    c[1].metric("Gates passed", "%d of %d" % (sum(1 for g in rec["gates"] if g.get("ok")), len(rec["gates"])))
    c[2].metric("Result", "Run continues" if ok else "Run stopped")
    st.dataframe(pd.DataFrame(rec["gates"]), hide_index=True, width="stretch")
    if not ok:
        st.error("A gate failed, so no lines were built. This is the engine's own control.")
    with st.expander("Policy used (synthetic)"):
        st.json(rec["policy"])


body()
