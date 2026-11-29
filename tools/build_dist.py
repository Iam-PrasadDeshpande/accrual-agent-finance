"""Build the sanitized Windows distribution ZIP from the local UI5 project and inspect it recursively.

  python tools/build_dist.py <source-project-dir> [version]

Excluded: credentials, databases, logs, SAP-owned definition files, finance import files, saved reports,
internal handovers and internal review notes. The finished archive is re-opened (including nested archives)
and scanned; any hit stops the build. Writes dist/<zip> and dist/release.json (version, date, size, SHA-256).
"""
import hashlib, io, json, os, re, sys, zipfile, datetime

SRC = os.path.abspath(sys.argv[1])
VERSION = sys.argv[2] if len(sys.argv) > 2 else "15.0.0"
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_NAME = "Accrual_Agent_UI5_Windows_v%s_sanitized.zip" % VERSION.split(".")[0]
SKIP_DIRS = {"__pycache__", ".git", "node_modules"}
SKIP_SUFFIX = (".bak", ".pyc", ".log", ".db", ".db-journal", ".jsonl", ".zip", ".sqlite3", ".pem", ".key", ".pfx")
SKIP_NAMES = {".env", "secrets.env"}
SKIP_PREFIX = ("api_definitions/", "data/import/", "data/reports/")
INTERNAL = re.compile(r"^docs/(HANDOVER_|SESSION_HANDOVER_|REVIEW_.*DEFECTS|API_USAGE_REPORT|API_READINESS_CHECKLIST)", re.I)
# patterns that must not appear anywhere in the archive
SCAN = [
    ("e-mail address", re.compile(r"[\w.+-]+@(?!evil\.example|s4\.example|example\.)[\w-]+\.[a-z]{2,}", re.I)),
    ("private key", re.compile(r"BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY")),
    ("token", re.compile(r"(ghp_|gho_|github_pat_|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})")),
    ("filled secret", re.compile(r"^(S4_PASSWORD|S4_TOKEN|PORTKEY_API_KEY|[A-Z_]*PASSWORD)[ \t]*=[ \t]*\S+", re.M)),
    ("user path", re.compile(r"C:\\Users\\[A-Za-z]", re.I)),
]


USERPATH = re.compile(r"C:\\Users\\[^\\\s\"']+")


def wanted(rel):
    f = rel.rsplit("/", 1)[-1]
    if f in SKIP_NAMES or f.endswith(SKIP_SUFFIX) or INTERNAL.match(rel):
        return False
    return not (rel.startswith(SKIP_PREFIX) and rel != "api_definitions/README.txt")


def inspect(z, label=""):
    bad, n = [], 0
    for info in z.infolist():
        if info.is_dir():
            continue
        n += 1
        raw = z.read(info.filename)
        name = label + info.filename
        if info.filename.lower().endswith(".zip"):
            bad.append((name, "nested archive"))
        low = info.filename.lower()
        if low.endswith(SKIP_SUFFIX) or low.rsplit("/", 1)[-1] in SKIP_NAMES:
            bad.append((name, "forbidden file type"))
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        for why, rx in SCAN:
            m = rx.search(text)
            if m:
                bad.append((name, why + ": " + m.group(0)[:40]))
    return n, bad


def main():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for d, dirs, files in os.walk(SRC):
            dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS)
            for f in sorted(files):
                full = os.path.join(d, f)
                rel = os.path.relpath(full, SRC).replace(os.sep, "/")
                if wanted(rel):
                    zi = zipfile.ZipInfo("accrual-ui5-agent/" + rel, (2026, 11, 29, 0, 0, 0))   # fixed timestamp: same input gives the same hash
                    zi.compress_type = zipfile.ZIP_DEFLATED
                    raw = open(full, "rb").read()
                    try:   # the owner's Windows profile path is replaced by a placeholder in text files
                        raw = USERPATH.sub(lambda m: r"C:\Users\<you>", raw.decode("utf-8")).encode("utf-8")
                    except UnicodeDecodeError:
                        pass
                    z.writestr(zi, raw)
    data = buf.getvalue()
    n, bad = inspect(zipfile.ZipFile(io.BytesIO(data)))
    if bad:
        for b in bad:
            print("BLOCKED", *b)
        sys.exit(1)
    os.makedirs(os.path.join(HERE, "dist"), exist_ok=True)
    open(os.path.join(HERE, "dist", OUT_NAME), "wb").write(data)
    rel = {"version": VERSION, "file": OUT_NAME, "date": datetime.date.today().isoformat(), "bytes": len(data),
           "sha256": hashlib.sha256(data).hexdigest(), "files": n, "excluded": ["credentials/.env", "databases and logs", "SAP definition files", "finance import files and saved reports", "internal handovers and review notes"]}
    json.dump(rel, open(os.path.join(HERE, "dist", "release.json"), "w"), indent=1)
    print(json.dumps(rel, indent=1))


main()
