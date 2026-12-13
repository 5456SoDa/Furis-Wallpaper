import pathlib, sys
def rep(path, old, new, count=1):
    p = pathlib.Path(path); t = p.read_text(encoding='utf-8')
    n = t.count(old)
    if n != count:
        print(f"FAIL {path}: expected {count} got {n} for {old[:100]!r}"); sys.exit(1)
    p.write_text(t.replace(old, new), encoding='utf-8'); print("ok", path)

rep("src-tauri/src/supervisor.rs",
"""    #[test]
    fn only_the_sibling_exe_passes() {""",
"""    // Windows-path semantics (drive letters, case-insensitive compare,
    // backslash separators) only exist on Windows; on Linux the same
    // strings are just relative names, so this case runs there only.
    #[cfg(windows)]
    #[test]
    fn only_the_sibling_exe_passes() {""")

# and add an equal-paths case that does run everywhere, using the running
# test exe path style that exists on both systems.
rep("src-tauri/src/supervisor.rs",
"""    #[cfg(unix)]
    #[tokio::test]
    async fn wrong_exe_daemon_is_replaced_with_one_spawn() {""",
"""    #[test]
    fn identical_paths_pass_on_this_platform() {
        let sibling = std::env::current_exe().expect("current exe");
        let text = sibling.display().to_string();
        assert!(daemon_is_current_with(&text, Some(&sibling)));
        let other = sibling.with_file_name("some-other-daemon");
        assert!(!daemon_is_current_with(&text, Some(&other)));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn wrong_exe_daemon_is_replaced_with_one_spawn() {""")
print("fix2 done")
