import pandas as pd, streamlit as st
from accrual_suite import release, ui


@ui.page("Validation and governance", "Evidence and limits. Anything not proven is listed as not verified.", "Evidence")
def body():
    ev = release.evidence()
    if ev:
        st.success("Cloud edition checks: %d passed, %d failed (recorded %s)." % (ev["passed"], ev["failed"], ev["at"]))
    st.subheader("Regression evidence (Windows app, synthetic data and local fakes, run 2026-11-29)")
    st.table(pd.DataFrame([
        ["engine / assistant / report / ba_scenarios", "53 / 24 / 41 / 182", "passed"],
        ["connection (login and probe)", "52", "passed"],
        ["local_pipeline / plug_and_play / large_data", "41 / 20 / 30", "passed"],
        ["adapters / profile_2023", "43 / 48", "passed"],
        ["endpoints", "248 (+2 known xfail)", "passed"],
        ["api_names / ba_questions / canonical_rules", "18 / 18 / 14", "passed"],
        ["ui_flows (real browser)", "35", "passed"],
    ], columns=["Suite", "Checks", "Result"]))
    st.caption("Reproduce with the tests/ folder inside the Windows ZIP. This cloud app has its own checks in tests/test_cloud.py.")
    st.subheader("Known limitations")
    st.markdown("""
- **Not verified against a real SAP system**: services activated, versions, authorizations, data meaning, the 2023 profile end to end. The fakes prove the plumbing only.
- Source `ace` has no service or entity (purpose to be confirmed with the BAs).
- No OAuth client credentials or mTLS (depends on the Basis answer about an API gateway).
- The password is held in memory only; saving it to the Windows credential store is not implemented.
- The legacy Path A selector entry is still in the Windows app, labelled legacy.
- The 2023 profile is a DRAFT: assumptions await business-analyst validation.
- This cloud edition is a demonstration on synthetic data: no SAP, no Portkey, no real posting.
""")
    st.subheader("Differences from the Windows app")
    st.markdown("""
- No SAP login panel, extraction, SQLite store or live MCP server (cloud edition is synthetic only).
- The planner is deterministic and rules based; the optional language model is not available.
- Approval is a simulated single click; the Windows app has role-based approval and a full audit trail.
- Business logic is the same: the engine and report files are the unchanged JavaScript files, run through Node.
""")
    st.subheader("Governance")
    st.markdown("Read only toward SAP (GET). Posting simulated and disabled. Credentials never in files, chat or logs. SAP-owned definition files are not shipped. The first real SAP read needs the owner's explicit go naming system and service. See `NOTICE.md` for trademarks and non-affiliation.")


body()
