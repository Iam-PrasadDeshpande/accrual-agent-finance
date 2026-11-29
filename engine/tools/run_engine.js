// Run the accrual engine headless over canonical datasets and write the audit record of the run (same shape as the app's "Download run record").
//   node tools/run_engine.js <datasets.json> <period> [mode] [out.json]
// datasets.json: {"policy":[...],"poItems":[...], ...} as served by the MCP tools / localstack.canonical. Posting is not involved; no approval is made.
// Then: node tools/make_report.js <out.json> [role|all] to get the report.
const fs = require("fs");
const Engine = require("../webapp/logic/AccrualEngine.js"), Schema = require("../webapp/data/Schema.js");
const [file, period, mode = "Rules", out] = process.argv.slice(2);
if (!file || !period) { console.error("usage: node tools/run_engine.js <datasets.json> <period> [Rules|Assisted] [out.json]"); process.exit(2); }
const raw = JSON.parse(fs.readFileSync(file, "utf8")), data = {};
Object.keys(Schema.DATASETS).forEach(k => { data[k] = (raw[k] || []).map(r => Schema.coerce(k, r)); });
if (!data.policy.length) { console.error("no policy row in " + file); process.exit(2); }
const policy = data.policy[0], ps = data.periodStatus.find(p => p.period === period);
const gates = Engine.runGates(policy, ps, data.glSummary, new Date());
Engine.runKeyOf(policy.company_code, period, policy.ledgers).then(rk => {
    const rec = { rule_version: Engine.RULE_VERSION, run_key: rk, parameters: { company_code: policy.company_code, period, mode, source: "headless engine run", snapshot_version: "" }, snapshot: ps ? { id: ps.snapshot_id, ts: ps.snapshot_ts } : null,
        policy, gates: gates.checks, sources: Object.keys(data).map(k => ({ dataset: k, source: "file", rows: data[k].length, note: "ok", state: "Success" })), summary: null, lines: [], journals: [], approval: null, simulation: null, events: [],
        generated_at: new Date().toISOString(), note: "Posting is simulated only; nothing was sent to SAP." };
    if (gates.ok) {
        const b = Engine.buildLines(data, policy, period, mode, ps && ps.snapshot_id);
        rec.lines = b.lines; rec.summary = Engine.summarize(b.lines, policy); rec.journals = Engine.buildJournals(b.lines, policy, period, rk); rec.stats = b.stats;
    }
    const text = JSON.stringify(rec, null, 1);
    if (out) { fs.writeFileSync(out, text); console.log("wrote " + out + ": " + rec.lines.length + " lines, gates " + (gates.ok ? "passed" : "FAILED")); } else { process.stdout.write(text); }
});
