// Render a run report from a saved file, no browser needed.
//   node tools/make_report.js <run-record-or-report.json> [role|all] [out.html]
// Input: "Download run record" (Audit tab), "Download data (JSON)" (Reports tab) or a data/reports/*.json file.
// role: preparer | approver | admin | auditor | all (default all).  Output defaults to <input>.<role>.html
const fs = require("fs"), path = require("path");
const Report = require("../webapp/logic/Report.js");
const a = process.argv.slice(2);
if (!a[0]) { console.error("usage: node tools/make_report.js <file.json> [role|all] [out.html]"); process.exit(2); }
const j = JSON.parse(fs.readFileSync(a[0], "utf8"));
const role = a[1] && a[1] !== "all" ? a[1] : null;
if (role && Report.ROLES.indexOf(role) < 0) { console.error("role must be one of: " + Report.ROLES.join(", ") + ", all"); process.exit(2); }
const rep = j.report ? j.report : (j.meta && j.roles ? j : Report.build(j, j.events || [], {}));
const out = a[2] || a[0].replace(/\.json$/i, "") + "." + (role || "all") + ".html";
fs.writeFileSync(out, Report.renderHtml(rep, role));
console.log("wrote " + out + " (run " + rep.meta.run_key + ", " + rep.meta.period + ", " + rep.meta.stage_text + ")");
