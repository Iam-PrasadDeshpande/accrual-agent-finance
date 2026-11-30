import streamlit as st
from accrual_suite import agents, planner, session, ui

S = st.session_state
ui.header("Ask the accrual agents", "Five agents check the gates, find candidates, apply the rules, review and approve. The planner is deterministic, so every answer is reproducible; people approve and nothing is posted.", "Accrual close / The month-end")

c1, c2, c3 = st.columns([1.3, 3, 0.8], vertical_alignment="bottom")
keys = list(planner.SCENARIOS)
sc = c1.selectbox("Scenario", keys, format_func=lambda k: planner.SCENARIOS[k]["label"], key="scenario_choice")
S["period_choice"] = planner.SCENARIOS[sc]["period"]
q = c2.text_input("Your request", value=S.get("q", "Accrue the month for company code 1000"), key="q_input", label_visibility="collapsed")
go = c3.button("Run plan →", type="primary", width="stretch")
st.caption(planner.SCENARIOS[sc]["note"])

def _chip():
    S["pending_q"] = S.get("chip_sel")
    S["chip_sel"] = None


st.pills("Examples", planner.EXAMPLES, selection_mode="single", key="chip_sel", on_change=_chip, label_visibility="collapsed")
if S.get("pending_q"):
    q, go = S.pop("pending_q"), True
if go and q:
    with st.spinner("Planning and calling tools..."):
        out = session.ask(q)
    S["last_answer"] = {"q": q, **out}
a = S.get("last_answer")
if a:
    st.html('<span class="badge">Effective period: <b>%s</b></span><span class="badge">Routed to <b>%s</b></span><span class="badge">%s</span>'
            % (S["run"]["parameters"]["period"] if S.get("run") else "-", a["route"]["agent"], a["route"]["reason"] + " (deterministic)"))
    st.markdown("**Answer**")
    st.text(a["answer"])

t1, t2, t3 = st.tabs(["How it works", "Accrual journey", "Agents & architecture"])
with t1:
    cols = st.columns(4)
    for col, (h, sub, body) in zip(cols, [
        ("You ask", "Plain request", "Type a request or pick an example; the scenario you choose sets the period."),
        ("Planner", "Deterministic router", "Routes the request to the right agent. Same request, same route."),
        ("Agents", "Typed tools", "Each agent reads through typed, read-only tools and the unchanged accrual engine."),
        ("Data layer", "Synthetic adapter", "Synthetic data only. The read-only SAP adapter exists in the Windows app, not here."),
    ]):
        with col.container(border=True):
            st.markdown("**%s**  \n*%s*  \n%s" % (h, sub, body))
with t2:
    for n, title, agent, question in agents.STAGES:
        with st.container(border=True):
            st.markdown("**%s %s** · %s  \n%s" % (n, title, agent, question))
with t3:
    st.table(agents.agent_table())
    st.caption("Tool names are the 18 read-only MCP tools of the Windows app. See Architecture for the full picture.")

with st.expander("Status and scope notes"):
    st.markdown("- Synthetic data, no SAP, no language model, posting simulated.\n- Accrual and report logic: the unchanged JavaScript engine, reconciled against the original in tests.\n- Not verified against a real SAP system (see Validation and governance).")
