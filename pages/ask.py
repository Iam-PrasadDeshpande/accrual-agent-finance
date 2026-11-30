import streamlit as st
from accrual_suite import planner, session, ui

S = st.session_state


@ui.page("Ask the accrual agents", "Type a question. The deterministic planner routes it to an agent; every answer comes from the engine result.", "Explore")
def body():
    S.setdefault("chat", [])
    for m in S["chat"]:
        with st.chat_message(m["role"]):
            st.markdown(m["text"])
    q = st.chat_input("Ask, for example: which gates passed?")
    if q:
        S["chat"].append({"role": "user", "text": q})
        out = session.ask(q)
        S["chat"].append({"role": "assistant", "text": "_Routed to **%s** (%s)_\n\n```\n%s\n```" % (out["route"]["agent"], out["route"]["reason"], out["answer"])})
        st.rerun()
    st.caption("Examples: " + " · ".join(planner.EXAMPLES[:4]))


body()
