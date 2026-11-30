import json
import pandas as pd, streamlit as st
from accrual_suite import agents, engine, ui


@ui.page("Complete architecture and MCP", "How data reaches the engine, the agents, and what the local MCP server exposes.", "Architecture")
def body():
    st.subheader("Data paths")
    st.graphviz_chart("""digraph G { rankdir=LR; node [shape=box, style="rounded,filled", fillcolor="#eef3fb", fontname="Helvetica"];
 S4 [label="S/4HANA 2023\\nstandard OData APIs\\n(GET only)", fillcolor="#fde9d9"]; X [label="extract\\nsap_odata provider\\nprofile mapping"]; DB [label="SQLite store"]; CAN [label="canonical views"];
 MCP [label="Local MCP server\\n18 read-only tools\\nport 8791"]; UI [label="UI5 app\\nSource: mcp"]; ENG [label="Accrual engine\\n(JS, unchanged)"];
 S4->X->DB->CAN->MCP->UI->ENG; }""")
    st.caption("This cloud edition skips the SAP side and feeds the same engine from synthetic data. The Windows app connects to S/4HANA after the owner logs in.")
    st.subheader("Agents and their typed tools")
    st.table(pd.DataFrame(agents.agent_table()))
    st.subheader("Integration options")
    st.table(pd.DataFrame([
        ["Synthetic / mock JSON", "Built in", "This cloud app and the Windows demo default"],
        ["S/4HANA standard OData (Path B)", "Windows app, owner login", "Read only, profile s4hana_2023fps02_pce (draft)"],
        ["CSV / REST JSON providers", "Windows app", "File or service drop-in"],
        ["Plug-ins", "Windows app", "plugins/<id>/plugin.json, listed in config"],
        ["Custom OData service ZACCR_SRV (Path A)", "Legacy", "Not allowed in the target system"],
    ], columns=["Option", "Where", "Note"]))
    st.subheader("MCP tools (read only)")
    t = json.load(open(engine.path("data", "mcp_tools.json"), encoding="utf-8"))
    rows = [{"dataset": k, "tool": v, "access": "read only"} for k, v in t["datasetTools"].items()]
    rows.append({"dataset": "(status)", "tool": t["statusTool"], "access": "read only"})
    st.dataframe(pd.DataFrame(rows), hide_index=True, width="stretch")
    st.caption("%d tools. The server answers on 127.0.0.1 only, rejects non-local Host and Origin headers and offers no write tool." % len(rows))


body()
