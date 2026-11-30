import pandas as pd, streamlit as st
from accrual_suite import session, ui


@ui.page("Live run", "What the agents did in your current session: each tool call, rows read, and the runs so far.", "Architecture")
def body():
    tr = session.trace()
    if not tr:
        st.info("No run in this session yet. Open My Home and press Run plan.")
    else:
        st.subheader("Tool calls of the current run")
        st.dataframe(pd.DataFrame(tr), hide_index=True, width="stretch")
    h = session.history()
    if h:
        st.subheader("Runs in this session")
        st.dataframe(pd.DataFrame(h), hide_index=True, width="stretch")
    st.caption("This trace is private to your browser session and is not stored.")


body()
