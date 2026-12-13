import pathlib, sys
def rep(path, old, new, count=1):
    p = pathlib.Path(path); t = p.read_text(encoding='utf-8')
    n = t.count(old)
    if n != count:
        print(f"FAIL {path}: expected {count} got {n} for {old[:100]!r}"); sys.exit(1)
    p.write_text(t.replace(old, new), encoding='utf-8'); print("ok", path)

rep("crates/iris-daemon/src/desktop_bg.rs",
"""    let host_ok = text.lines().any(|line| {
        let lower = line.to_ascii_lowercase();
        lower.starts_with("host:")
            && matches!(
                lower[5..].trim(),
                "127.0.0.1" | "localhost" | h if h.starts_with("127.0.0.1:") || h.starts_with("localhost:")
            )
    });""",
"""    let host_ok = text.lines().any(|line| {
        let lower = line.to_ascii_lowercase();
        if !lower.starts_with("host:") {
            return false;
        }
        let host = lower[5..].trim();
        host == "127.0.0.1"
            || host == "localhost"
            || host.starts_with("127.0.0.1:")
            || host.starts_with("localhost:")
    });""")
print("fix1 done")
