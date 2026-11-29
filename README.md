# Accrual Agent - Streamlit edition

Cloud demonstration of the month-end accrual agent. Synthetic data only: no SAP, no Portkey, no posting.
The accrual and report logic is the unchanged JavaScript engine from the Windows UI5 app (`engine/`), run through Node.

- Run: `pip install -r requirements.txt` and `streamlit run streamlit_app.py` (Node 18+ on PATH; on Streamlit Cloud `packages.txt` installs it)
- Test: `python tests/test_cloud.py`
- Release ZIP: `python tools/build_dist.py <path to accrual-ui5-agent> <version>` builds, inspects and checksums `dist/*.zip`
- The original Windows app is untouched; this repo only ships its sanitized package under `dist/`.
