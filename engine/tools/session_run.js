// Cloud driver: one JSON request on stdin, one JSON answer on stdout. Uses the unchanged engine files.
//   {datasets, period, mode, question?, overrides?}  ->  {record, answer?}
const Engine = require("../webapp/logic/AccrualEngine.js"), Schema = require("../webapp/data/Schema.js"), Assistant = require("../webapp/logic/Assistant.js"), Report = require("../webapp/logic/Report.js");
let buf = ""; process.stdin.on("data", c => buf += c); process.stdin.on("end", async () => {
    const req = JSON.parse(buf), now2h = new Date(Date.now() - 2 * 3600000).toISOString(), data = {};
    Object.keys(Schema.DATASETS).forEach(k => { data[k] = (req.datasets[k] || []).map(r => Schema.coerce(k, Object.assign({}, r, r.snapshot_ts === "@now-2h" ? { snapshot_ts: now2h } : {}))); });
    const policy = Object.assign({}, data.policy[0], req.overrides || {}), period = req.period, mode = req.mode || "Rules";
    const ps = data.periodStatus.find(p => p.period === period);
    const gates = Engine.runGates(policy, ps, data.glSummary, new Date());
    const rk = await Engine.runKeyOf(policy.company_code, period, policy.ledgers);
    const rec = { rule_version: Engine.RULE_VERSION, run_key: rk, parameters: { company_code: policy.company_code, period, mode, source: "synthetic (Streamlit)", snapshot_version: "" }, snapshot: ps ? { id: ps.snapshot_id, ts: ps.snapshot_ts } : null,
        policy, gates: gates.checks, sources: Object.keys(data).map(k => ({ dataset: k, source: "synthetic", rows: data[k].length, note: "ok", state: "Success" })), summary: null, lines: [], journals: [], approval: null, simulation: null, events: [],
        generated_at: new Date().toISOString(), note: "Posting is simulated only; nothing was sent to SAP." };
    if (gates.ok) {
        const b = Engine.buildLines(data, policy, period, mode, ps && ps.snapshot_id);
        rec.lines = b.lines; rec.summary = Engine.summarize(b.lines, policy); rec.journals = Engine.buildJournals(b.lines, policy, period, rk); rec.stats = b.stats;
    }
    const out = { record: rec };
    if (req.question) {
        const ctx = { hasRun: gates.ok, lines: rec.lines, policy, gates: gates.checks, kpi: { proposed: "", ccy: policy.company_currency }, approval: null };
        out.answer = Assistant.answer(req.question, ctx);
    }
    if (req.report) { rec.events = []; out.reportHtml = Report.renderHtml(Report.build(rec, [], {}), req.report === "all" ? null : req.report); }
    process.stdout.write(JSON.stringify(out));
});
