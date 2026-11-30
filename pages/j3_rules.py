import pandas as pd, streamlit as st
from accrual_suite import engine, session, ui


@ui.page("3 Apply rules", "Rules agent: basis, threshold, currency and GR/IR treatment, line by line.", "Accrual journey", needs_run=True)
def body(rec):
    base = int(session.policy()["line_threshold"])
    c1, c2 = st.columns([2, 1], vertical_alignment="bottom")
    thr = c1.number_input("What-if: line threshold (policy default %d)" % base, min_value=0, value=int(st.session_state.get("threshold", base)), step=10)
    if c2.button("Re-run with this threshold", type="primary"):
        session.start_run(rec["parameters"]["period"], rec["parameters"]["mode"], thr)
        st.rerun()
    if not rec["lines"]:
        st.warning("No lines: the gates stopped the run.")
        return
    df = pd.DataFrame([engine.flat(l) for l in rec["lines"]])
    show = [c for c in ["id", "type", "ref", "status", "basis", "detail", "reason", "flags", "amount_cc"] if c in df.columns]
    st.dataframe(df[show], hide_index=True, width="stretch")
    st.caption("Every amount comes from the engine; this page only displays and re-runs it.")


body()
