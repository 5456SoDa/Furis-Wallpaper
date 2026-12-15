//! Embeds the Furis icon and version fields into the daemon executable.

fn main() {
    #[cfg(windows)]
    {
        let mut res = tauri_winres::WindowsResource::new();
        res.set_icon("../../src-tauri/icons/icon.ico");
        res.set("ProductName", "Furis");
        res.set("FileDescription", "Furis live wallpaper engine");
        res.set("CompanyName", "Furis");
        res.set("OriginalFilename", "furis-daemon.exe");
        if let Err(err) = res.compile() {
            println!("cargo:warning=furis-daemon icon: {err}");
        }
    }
    println!("cargo:rerun-if-changed=../../src-tauri/icons/icon.ico");
}
