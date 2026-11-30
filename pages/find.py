import pandas as pd, streamlit as st
from accrual_suite import engine, session, ui


@ui.page("Find a document", "Search the current run by purchase order, service entry sheet, contract or text.", "Find", needs_run=True)
def body(rec):
    q = st.text_input("Reference or text", placeholder="for example a PO number from the run, or 'contract'")
    rows = [engine.flat(l) for l in rec["lines"]]
    if q:
        ql = q.lower()
        rows = [r for r in rows if any(ql in str(v).lower() for v in r.values())]
    st.caption("%d match(es)" % len(rows))
    if rows:
        df = pd.DataFrame(rows)
        st.dataframe(df[[x for x in ["id", "type", "ref", "status", "basis", "reason", "amount_cc"] if x in df.columns]], hide_index=True, width="stretch")
        if q and len(rows) <= 3:
            out = session.ask("why is %s accrued" % rows[0]["ref"])
            st.markdown("**Explanation (rules agent)**")
            st.text(out["answer"])


body()
