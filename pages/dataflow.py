import pandas as pd, streamlit as st
from accrual_suite import adapters, agents, ui


@ui.page("How data flows", "From the data layer, through the typed tools and agents, to the journal.", "Explore")
def body():
    st.graphviz_chart("""digraph G { rankdir=LR; node [shape=box, style="rounded,filled", fillcolor="#eef3fb", fontname="Helvetica"];
 D [label="Data layer\\nsynthetic adapter\\n(cloud)", fillcolor="#fde9d9"]; T [label="Typed read-only tools\\n18 MCP tools"]; G [label="Gates agent"]; C [label="Candidates agent"];
 R [label="Rules agent\\n(accrual engine)"]; V [label="Review agent"]; A [label="Approval agent\\nsimulated"]; J [label="Journal +\\nreversal"]; P [label="Reporting agent\\nreport, workbook"];
 D->T->G->C->R->V->A->J; A->P; }""")
    ad = adapters.get_adapter()
    rows = [{"dataset": ds, "tool": agents.tool_name(ds), "rows": len(ad.rows(ds))} for ds in json_keys()]
    st.dataframe(pd.DataFrame(rows), hide_index=True, width="stretch")
    st.caption("Row counts are the synthetic sample. In the Windows app the same datasets come from the read-only SAP adapter after the owner logs in.")


def json_keys():
    import json
    from accrual_suite import engine
    return list(json.load(open(engine.path("data", "mcp_tools.json"), encoding="utf-8"))["datasetTools"])


body()
