# Accrual Agent suite - Streamlit edition

Cloud demonstration of the month-end accrual agents. Synthetic data only: no SAP, no Portkey, no posting.
The accrual and report logic is the unchanged JavaScript engine from the Windows UI5 app (`engine/`), run through Node.

## Layers
- `streamlit_app.py` grouped left menu (Start, Accrual journey, Find, Explore, Architecture, Evidence)
- `pages/` thin pages; they import only `accrual_suite` (a test enforces this)
- `accrual_suite/` engine bridge, adapters (synthetic here, read-only SAP disabled), deterministic planner, agents and typed tools, session state, release evidence, UI
- `dist/` the sanitized Windows ZIP and its manifest; `tools/build_dist.py` builds, inspects and checksums it

## Run and test
`pip install -r requirements.txt` and `streamlit run streamlit_app.py` (Node 18+ on PATH; on Streamlit Cloud `packages.txt` installs it).
`python tests/test_cloud.py` writes `accrual_suite/release_evidence.json`, which the app footer shows.

See `NOTICE.md` for trademarks and non-affiliation. The original Windows app is untouched.
