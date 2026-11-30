import streamlit as st
from accrual_suite import engine, release, ui


@ui.page("Download and installation", "Windows application package · Latest sanitized release · ZIP", "Evidence")
def body():
    st.markdown("This ZIP is the complete **UI5 application** (the `webapp/` folder, `server.py`, the local stack, tests and docs) packaged for Windows. It is the original app with credentials, databases, SAP-owned definition files, internal handovers and personal paths removed.")
    rel = release.release()
    data = open(engine.path("dist", rel["file"]), "rb").read()
    actual = engine.sha256_bytes(data)
    ok = actual == rel["sha256"]
    c = st.columns(4)
    c[0].metric("Version", rel["version"])
    c[1].metric("Release date", rel["date"])
    c[2].metric("Size", "%.0f KB" % (len(data) / 1024))
    c[3].metric("Files", rel["files"])
    st.code("SHA-256  " + actual, language=None)
    if ok:
        st.success("Checksum matches the release manifest.")
    else:
        st.error("Checksum does NOT match the release manifest. Do not use this file.")
    st.download_button("Download " + rel["file"], data, file_name=rel["file"], mime="application/zip", type="primary", disabled=not ok, key="dl_main")
    st.caption("After download, compare in PowerShell: Get-FileHash .\\%s -Algorithm SHA256" % rel["file"])
    st.subheader("Windows prerequisites")
    st.markdown("- Windows 10 or 11\n- Python 3.8 or later on PATH (no packages needed)\n- Node 18 or later (only for the test suite and report tools)\n- A browser (Edge or Chrome)")
    st.subheader("Install and start")
    st.markdown("""
1. Unzip to a folder, for example `C:\\Accrual`.
2. Double-click `start.bat`. The app opens at http://localhost:8080 with synthetic data. The local MCP server starts on http://127.0.0.1:8791/mcp.
3. To use SAP later: open **Control Center, panel 0 Connect to SAP**, type the address, client, company code, user and password, then press **Connect and test**. The password stays in memory only. Reads are GET only.
4. `check.bat` prints a health report. `connect.bat` is the command-line login.
""")
    st.subheader("MCP configuration")
    st.markdown("The local server is registered as `local-sqlite` in `config/config.json` (read only, 18 tools, localhost only). To point an MCP client at it:")
    st.code('{"mcpServers": {"accrual-local": {"type": "http", "url": "http://127.0.0.1:8791/mcp"}}}', language="json")
    st.subheader("Release notes " + rel["version"])
    st.markdown("""
- In-app SAP login and service probe (one GET per service, stops on 401).
- Plug-in providers, profiles and MCP servers; health report.
- Parent-key restriction for four child sources (no full-table reads).
- Sanitized package: no credentials, databases, SAP definition files, handovers or internal review notes.
""")
    st.subheader("Limitations")
    st.markdown("Not verified against a real SAP system. See **Validation and governance**. SAP-owned API definition files are not included (see `docs/GET_API_DEFINITIONS.md` in the package).")


body()
