import json
import pandas as pd, streamlit as st
from app import lib

lib.header("Accrual Agent", "Interactive demonstration: run the accrual engine, ask questions, review and approve (simulated).")
d = lib.mock()
periods = sorted({p["period"] for p in d["periodStatus"]})
S = st.session_state          # per-viewer state: one browser session never sees another's run
c1, c2, c3 = st.columns([1, 1, 2])
period = c1.selectbox("Period", periods, index=periods.index("2026-11") if "2026-11" in periods else 0)
mode = c2.selectbox("Mode", ["Rules", "Assisted"])
base_thr = int(d["policy"][0]["line_threshold"])
thr = c3.number_input("What-if: line threshold (policy default %s)" % base_thr, min_value=0, value=base_thr, step=10)
if st.button("Run accrual agent", type="primary"):
    ov = {"line_threshold": thr} if thr != base_thr else None
    S["run"] = lib.run_engine(period, mode, overrides=ov)["record"]
    S["approved"] = None
def show():
    rec = S.get("run")
    if not rec:
        st.write("Press **Run accrual agent** to start.")
        return
    st.subheader("Gates")
    st.dataframe(pd.DataFrame(rec["gates"]), hide_index=True, width="stretch")
    if not rec["lines"]:
        st.error("A gate failed, so no lines were built. This is the engine's own control.")
        return
    s = rec["summary"]
    k = st.columns(5)
    for col, (lab, key) in zip(k, [("Proposed", "PROPOSED"), ("Review", "REVIEW"), ("Excluded", "EXCLUDED"), ("Blocked", "BLOCKED")]):
        col.metric(lab, s["counts"].get(key, 0))
    k[4].metric("Accepted total (%s)" % s["ccy"], "{:,.2f}".format(s["accepted_total_cc"]))
    if s.get("escalate"):
        st.warning("Total is above the escalation threshold: second approver required.")
    lines = pd.DataFrame([lib.flat(l) for l in rec["lines"]])
    show = [c for c in ["id", "type", "ref", "status", "amount_cc", "doc_ccy", "basis", "reason"] if c in lines.columns]
    st.dataframe(lines[show], hide_index=True, width="stretch")
    st.subheader("Ask the agent")
    sample = next((l["ref"].split("/")[0] for l in rec["lines"] if l["status"] == "PROPOSED"), "...")
    q = st.text_input("Question (rules based, no model). Try: why is PO %s accrued" % sample)
    if q:
        a = lib.run_engine(rec["parameters"]["period"], rec["parameters"]["mode"], question=q)["answer"]
        st.write(a["answer"])
    st.subheader("Approval (simulated)")
    if st.button("Approve and simulate posting"):
        S["approved"] = {"run_key": rec["run_key"], "journals": len(rec["journals"])}
    if S.get("approved") and S["approved"]["run_key"] == rec["run_key"]:
        st.success("Simulated: %d journal(s) built for run %s. Nothing was sent anywhere." % (S["approved"]["journals"], rec["run_key"]))
    st.download_button("Download run record (JSON)", json.dumps(rec, indent=1), file_name="run_%s.json" % rec["run_key"], mime="application/json")


show()
