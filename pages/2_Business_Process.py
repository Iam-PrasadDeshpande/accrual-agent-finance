import streamlit as st
from app import lib

lib.header("Business Process", "Month-end accrual: from open purchasing commitments to a reversible journal.")
st.graphviz_chart("""digraph G { rankdir=LR; node [shape=box, style="rounded,filled", fillcolor="#eef3fb", fontname="Helvetica"];
 A [label="1. Gates\\nperiod open, data fresh,\\nledger tie-out"]; B [label="2. Candidates\\nPO, service entry sheet,\\ncontract, estimate"];
 C [label="3. Rules\\nreceived not invoiced,\\nthreshold, FX, GR/IR"]; D [label="4. Review\\nproposed / review /\\nexcluded / blocked"];
 E [label="5. Approval\\nescalation above limit"]; F [label="6. Journal\\nsimulated posting\\n+ auto reversal"]; G [label="7. Audit record\\nrun key, rule version"];
 A->B->C->D->E->F->G; }""")
st.markdown("""
**Roles**: preparer runs and reviews, approver approves, admin configures, auditor reads the record.

**Controls**: every amount is computed by the rules engine; the ask-box only reads results. Posting is simulated here and disabled by default in the Windows app.

**Line statuses**: PROPOSED (accrue), REVIEW (needs a human), EXCLUDED (below threshold, invoiced, skipped GR/IR), BLOCKED (missing mapping or cost centre).
""")
st.subheader("Synthetic policy used")
st.json(lib.mock()["policy"][0])
