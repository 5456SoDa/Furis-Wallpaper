//! Platform window around one wry webview.
//!
//! Linux opens a normal GTK window and pumps it with `gtk::main_iteration_do`.
//! That pump is not the Wayland frame clock. The window has a close button.
//! Closing it hides the window and tells the daemon to drop the wallpaper.
//! The title starts with `IrisWallpaper:` so a GNOME Shell extension can lower
//! it behind every other window after the next login.
//! Windows builds the webview as a child of a borderless window and reparents
//! the child HWND with [`iris_backend_windows::embed_window`].
//!
//! A failed accelerated webview is logged and opened again with software
//! rasterization. The second failure is returned to the caller. Nothing here
//! panics the daemon on purpose: wry panics are caught and turned into errors.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::protocol::{AssetRoot, SCHEME};
use crate::Bounds;

static SOFTWARE: AtomicBool = AtomicBool::new(false);
static PROFILE: AtomicU64 = AtomicU64::new(1);

/// A web wallpaper may only load its own files. Every other scheme
/// (`http`, `https`, `file`, `ftp`, `data` beyond the entry page) is denied:
/// no internet, no local files, no popups, no downloads.
fn is_wallpaper_url(url: &str) -> bool {
    // On Windows, wry presents the custom scheme to WebView2 through the
    // http workaround (`http://iris.wallpaper/...`), which is what the
    // navigation handler actually sees; the `iris://` form reaches it on
    // other platforms. Accept both, and nothing else.
    url.starts_with("iris://wallpaper/")
        || url.starts_with("http://iris.wallpaper/")
        || url.starts_with("https://iris.wallpaper/")
        || url.starts_with("http://127.0.0.1:")
}

#[cfg(test)]
mod sandbox_tests {
    use super::is_wallpaper_url;

    #[test]
    fn only_own_files_pass() {
        assert!(is_wallpaper_url("iris://wallpaper/index.html"));
        assert!(is_wallpaper_url("http://iris.wallpaper/index.html"));
        assert!(is_wallpaper_url("https://iris.wallpaper/index.html"));
        assert!(is_wallpaper_url("http://127.0.0.1:8765/1/index.html"));
        for url in [
            "https://example.com/x.js",
            "http://example.com/",
            "file:///C:/Windows/win.ini",
            "ftp://files.example/",
            "data:text/html,hi",
            "javascript:alert(1)",
            "iris://other/index.html",
            "http://iris.other/index.html",
            "http://iris.wallpaper.evil.com/index.html",
        ] {
            assert!(!is_wallpaper_url(url), "{url}");
        }
    }
}

struct ProfileCleanup(PathBuf);

/// What the webview reported about its entry page. Shared between the
/// builder closures (which run on the webview thread) and the daemon
/// probe, so plain atomics are enough.
#[derive(Clone)]
pub(crate) struct LoadState {
    finished_entry: Arc<AtomicBool>,
    denied_entry: Arc<AtomicBool>,
    missing_entry: Arc<AtomicBool>,
}

impl LoadState {
    fn new() -> Self {
        Self {
            finished_entry: Arc::new(AtomicBool::new(false)),
            denied_entry: Arc::new(AtomicBool::new(false)),
            missing_entry: Arc::new(AtomicBool::new(false)),
        }
    }

    /// The entry page finished loading.
    pub(crate) fn entry_finished(&self) -> bool {
        self.finished_entry.load(Ordering::SeqCst)
    }

    /// Navigation to the entry page was refused, or the entry file was
    /// missing (404), so the page can never appear.
    pub(crate) fn entry_blocked(&self) -> bool {
        self.denied_entry.load(Ordering::SeqCst) || self.missing_entry.load(Ordering::SeqCst)
    }

    fn mark_finished(&self) {
        self.finished_entry.store(true, Ordering::SeqCst);
    }

    fn mark_denied(&self) {
        self.denied_entry.store(true, Ordering::SeqCst);
    }

    fn mark_missing(&self) {
        self.missing_entry.store(true, Ordering::SeqCst);
    }
}

/// Path part of a URL (after scheme and host), without query or fragment.
fn url_path(url: &str) -> &str {
    let bare = url.split(['?', '#']).next().unwrap_or(url);
    match bare.split_once("://") {
        Some((_scheme, rest)) => match rest.find('/') {
            Some(pos) => &rest[pos..],
            None => "/",
        },
        None => bare,
    }
}

/// True when both URLs name the same file inside the wallpaper, whatever
/// scheme form the platform presents (iris:// vs the http workaround).
fn same_entry(url: &str, entry: &str) -> bool {
    url_path(url) == url_path(entry)
}

impl Drop for ProfileCleanup {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    use gtk::prelude::*;

    use super::{profile_dir, webview_builder};
    use crate::detect::WebProject;
    use crate::Bounds;

    static GTK_READY: AtomicBool = AtomicBool::new(false);

    pub struct Host {
        view: wry::WebView,
        window: gtk::Window,
        /// Dropped after the view so the custom protocol stays registered.
        #[allow(dead_code)]
        context: wry::WebContext,
        closed: Arc<AtomicBool>,
        load: super::LoadState,
        #[allow(dead_code)]
        profile: super::ProfileCleanup,
    }

    pub fn open(project: &WebProject, bounds: Bounds) -> Result<Host, String> {
        if super::SOFTWARE.load(Ordering::Relaxed) {
            return try_open(project, bounds, true);
        }
        match try_open(project, bounds, false) {
            Ok(host) => Ok(host),
            Err(err) => {
                tracing::warn!(
                    "webview hardware acceleration failed ({err}); falling back to software rasterization"
                );
                super::SOFTWARE.store(true, Ordering::Relaxed);
                try_open(project, bounds, true)
                    .map_err(|second| format!("{err}; software rasterization failed: {second}"))
            }
        }
    }

    pub fn pump() {
        if !GTK_READY.load(Ordering::SeqCst) {
            return;
        }
        for _ in 0..32 {
            if !gtk::events_pending() {
                break;
            }
            let _ = gtk::main_iteration_do(false);
        }
    }

    impl Host {
        pub fn eval(&self, script: &str) {
            if let Err(err) = self.view.evaluate_script(script) {
                tracing::debug!("evaluate_script: {err}");
            }
        }

        pub fn place(&self, bounds: Bounds) {
            if self.closed() {
                return;
            }
            self.window
                .resize(bounds.width.max(1) as i32, bounds.height.max(1) as i32);
            self.window.move_(bounds.x, bounds.y);
        }

        pub fn reattach(&self) {}

        pub fn closed(&self) -> bool {
            self.closed.load(Ordering::SeqCst)
        }

        pub(crate) fn entry_finished(&self) -> bool {
            self.load.entry_finished()
        }

        pub(crate) fn entry_blocked(&self) -> bool {
            self.load.entry_blocked()
        }
    }

    fn try_open(project: &WebProject, bounds: Bounds, software: bool) -> Result<Host, String> {
        if software {
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
        // The dmabuf renderer paints a blank white view on GNOME's compositor.
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        let window = desktop_window(bounds)?;
        let closed = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&closed);
        window.connect_delete_event(move |window, _| {
            flag.store(true, Ordering::SeqCst);
            window.hide();
            gtk::glib::Propagation::Stop
        });
        let content = gtk::Box::new(gtk::Orientation::Vertical, 0);
        window.add(&content);
        window.show_all();
        pass_clicks_through(&window);
        let dir = profile_dir()?;
        let mut context = wry::WebContext::new(Some(dir.clone()));
        let root = Arc::clone(&project.root);
        let entry = project.entry_url.clone();
        let init = crate::bridge::properties_script(&project.properties, &project.general);
        let init = match (&init, &project.video) {
            (Some(a), Some(v)) => Some(format!(
                "{a}
{}",
                crate::bridge::video_page_script(v)
            )),
            (None, Some(v)) => Some(crate::bridge::video_page_script(v)),
            (a, None) => a.clone(),
        };
        let load = super::LoadState::new();
        let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let builder = webview_builder(
                &mut context,
                root,
                &entry,
                init.clone(),
                bounds,
                load.clone(),
            )?;
            use wry::WebViewBuilderExtUnix;
            builder.build_gtk(&content).map_err(|err| err.to_string())
        }));
        match built {
            Ok(Ok(view)) => {
                window.show_all();
                Ok(Host {
                    view,
                    window,
                    context,
                    closed,
                    load,
                    profile: super::ProfileCleanup(dir),
                })
            }
            Ok(Err(err)) => {
                let _ = std::fs::remove_dir_all(&dir);
                Err(err)
            }
            Err(_) => {
                let _ = std::fs::remove_dir_all(&dir);
                Err("webview creation panicked".to_owned())
            }
        }
    }

    fn desktop_window(bounds: Bounds) -> Result<gtk::Window, String> {
        if !gtk::is_initialized() {
            gtk::init().map_err(|err| format!("gtk init: {err}"))?;
        }
        GTK_READY.store(true, Ordering::SeqCst);
        let window = gtk::Window::new(gtk::WindowType::Toplevel);
        let title = format!(
            "IrisWallpaper:{},{},{},{}",
            bounds.x,
            bounds.y,
            bounds.width.max(1),
            bounds.height.max(1)
        );
        window.set_title(&title);
        // WebKit replaces the title with the page URL. The Shell extension
        // only recognises the IrisWallpaper prefix, so put the title back.
        let locked = title.clone();
        window.connect_notify(Some("title"), move |window, _| {
            let current = window
                .title()
                .map(|text| text.to_string())
                .unwrap_or_default();
            if current != locked {
                window.set_title(&locked);
            }
        });
        window.set_decorated(false);
        window.set_resizable(false);
        window.set_deletable(true);
        window.set_keep_below(true);
        window.set_skip_taskbar_hint(true);
        window.set_skip_pager_hint(true);
        window.set_accept_focus(false);
        window.set_can_focus(false);
        window.set_focus_on_map(false);
        window.set_type_hint(gtk::gdk::WindowTypeHint::Desktop);
        window.set_role("iris-wallpaper");
        window.set_default_size(bounds.width.max(1) as i32, bounds.height.max(1) as i32);
        window.move_(bounds.x, bounds.y);
        window.connect_realize(|window| pass_clicks_through(window));
        Ok(window)
    }

    /// Clicks fall through to windows and desktop icons above this surface.
    fn pass_clicks_through(window: &gtk::Window) {
        let empty = cairo::Region::create();
        window.input_shape_combine_region(Some(&empty));
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::sync::atomic::Ordering;
    use std::sync::Arc;

    use super::{profile_dir, webview_builder};
    use crate::detect::WebProject;
    use crate::Bounds;

    pub struct Host {
        view: wry::WebView,
        /// Dropped after the view so the custom protocol stays registered.
        #[allow(dead_code)]
        context: wry::WebContext,
        window: iris_backend_windows::DesktopWindow,
        hwnd: isize,
        load: super::LoadState,
        #[allow(dead_code)]
        profile: super::ProfileCleanup,
    }

    impl Host {
        pub fn closed(&self) -> bool {
            false
        }

        pub(crate) fn entry_finished(&self) -> bool {
            self.load.entry_finished()
        }

        pub(crate) fn entry_blocked(&self) -> bool {
            self.load.entry_blocked()
        }
    }

    pub fn open(project: &WebProject, bounds: Bounds) -> Result<Host, String> {
        if super::SOFTWARE.load(Ordering::Relaxed) {
            return try_open(project, bounds, true);
        }
        match try_open(project, bounds, false) {
            Ok(host) => Ok(host),
            Err(err) => {
                tracing::warn!(
                    "webview hardware acceleration failed ({err}); falling back to software rasterization"
                );
                super::SOFTWARE.store(true, Ordering::Relaxed);
                try_open(project, bounds, true)
                    .map_err(|second| format!("{err}; software rasterization failed: {second}"))
            }
        }
    }

    pub fn pump() {}

    impl Host {
        pub fn eval(&self, script: &str) {
            if let Err(err) = self.view.evaluate_script(script) {
                tracing::debug!("evaluate_script: {err}");
            }
        }

        pub fn place(&self, bounds: Bounds) {
            if let Err(err) = self.window.move_to(
                bounds.x,
                bounds.y,
                bounds.width.max(1),
                bounds.height.max(1),
            ) {
                tracing::warn!("move webview parent: {err}");
            }
            // The WebView2 HWND is a child of `self.window`, so its local origin is (0, 0).
            place_hwnd(self.hwnd, bounds.width, bounds.height);
        }

        pub fn reattach(&self) {
            if let Err(err) = self.window.attach_desktop() {
                tracing::warn!("workerw reattach: {err}");
            }
            // attach_desktop reparents the mother window onto the new
            // WorkerW; lay the WebView2 child out again at (0, 0).
            let (width, height) = self.window.size();
            place_hwnd(self.hwnd, width, height);
        }
    }

    fn try_open(project: &WebProject, bounds: Bounds, software: bool) -> Result<Host, String> {
        let window = iris_backend_windows::DesktopWindow::open(
            bounds.x,
            bounds.y,
            bounds.width.max(1),
            bounds.height.max(1),
        )
        .map_err(|err| err.to_string())?;
        window
            .attach_desktop()
            .map_err(|err| format!("workerw injection: {err}"))?;
        let native = window.handle();
        let dir = profile_dir()?;
        let mut context = wry::WebContext::new(Some(dir.clone()));
        let root = Arc::clone(&project.root);
        let entry = project.entry_url.clone();
        let init = crate::bridge::properties_script(&project.properties, &project.general);
        let init = match (&init, &project.video) {
            (Some(a), Some(v)) => Some(format!(
                "{a}
{}",
                crate::bridge::video_page_script(v)
            )),
            (None, Some(v)) => Some(crate::bridge::video_page_script(v)),
            (a, None) => a.clone(),
        };
        let load = super::LoadState::new();
        let built = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let mut builder = webview_builder(
                &mut context,
                root,
                &entry,
                init.clone(),
                bounds,
                load.clone(),
            )?;
            use wry::WebViewBuilderExtWindows;
            // The wallpaper sits behind the desktop, so WebView2 would treat it as
            // occluded and stop painting after a fullscreen app covers the screen.
            // These switches keep the page drawing while it is hidden.
            // `--max-old-space-size` caps the JS heap a wallpaper page may build up,
            // and `--disable-breakpad` skips the crash reporter that a desktop
            // wallpaper never needs. Picture quality is unchanged.
            let browser_args = if software {
                "--disable-gpu --disable-gpu-compositing --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --autoplay-policy=no-user-gesture-required --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --js-flags=--max-old-space-size=96 --disable-breakpad"
            } else {
                "--autoplay-policy=no-user-gesture-required --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling --disable-features=CalculateNativeWinOcclusion --js-flags=--max-old-space-size=96 --disable-breakpad"
            };
            builder = builder.with_additional_browser_args(browser_args);
            let view = builder
                .build_as_child(&native)
                .map_err(|err| err.to_string())?;
            use wry::WebViewExtWindows;
            let hwnd = view.hwnd().0 as isize;
            // The initial navigation already ran inside build_as_child,
            // with the wry http workaround applied to the `iris://` entry.
            // Sending the raw `iris://` URL again would fail in WebView2,
            // which does not know the scheme, so just record where it
            // landed. If it is still about:blank, the page log shows why.
            let landed = view.url().unwrap_or_default();
            if landed.is_empty() || landed == "about:blank" {
                tracing::warn!("web wallpaper stayed unloaded after create: url={landed}");
            } else {
                tracing::info!("web wallpaper loaded: {landed}");
            }
            Ok((view, hwnd))
        }));
        match built {
            Ok(Ok((view, hwnd))) => {
                if hwnd != 0 {
                    place_hwnd(hwnd, bounds.width, bounds.height);
                }
                Ok(Host {
                    view,
                    context,
                    window,
                    hwnd,
                    load,
                    profile: super::ProfileCleanup(dir),
                })
            }
            Ok(Err(err)) => {
                let _ = std::fs::remove_dir_all(&dir);
                Err(err)
            }
            Err(_) => {
                let _ = std::fs::remove_dir_all(&dir);
                Err("webview creation panicked".to_owned())
            }
        }
    }

    #[allow(unsafe_code)]
    fn place_hwnd(hwnd: isize, width: u32, height: u32) {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};

        if hwnd == 0 {
            return;
        }
        let handle = HWND(hwnd as *mut core::ffi::c_void);
        // SAFETY: `hwnd` is the wry child created above inside `DesktopWindow`.
        // Coordinates (0, 0) fill the parent `DesktopWindow`.
        let placed = unsafe {
            SetWindowPos(
                handle,
                HWND(std::ptr::null_mut()),
                0,
                0,
                width.max(1) as i32,
                height.max(1) as i32,
                SWP_NOZORDER | SWP_NOACTIVATE,
            )
        };
        if let Err(err) = placed {
            tracing::warn!("place webview: {err}");
        }
    }
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
mod platform {
    use crate::detect::WebProject;
    use crate::Bounds;

    pub struct Host;

    pub fn open(_project: &WebProject, _bounds: Bounds) -> Result<Host, String> {
        Err("this operating system has no webview".to_owned())
    }

    pub fn pump() {}

    impl Host {
        pub fn eval(&self, _script: &str) {}

        pub fn place(&self, _bounds: Bounds) {}

        pub fn reattach(&self) {}

        pub fn closed(&self) -> bool {
            false
        }

        pub(crate) fn entry_finished(&self) -> bool {
            false
        }

        pub(crate) fn entry_blocked(&self) -> bool {
            false
        }
    }
}

pub(crate) use platform::{open, pump, Host};

fn profile_dir() -> Result<PathBuf, String> {
    let id = PROFILE.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!("iris-webview-{id}-{nanos}"));
    std::fs::create_dir_all(&dir).map_err(|err| format!("webview profile: {err}"))?;
    Ok(dir)
}

fn webview_builder<'a>(
    context: &'a mut wry::WebContext,
    root: Arc<AssetRoot>,
    entry: &str,
    init: Option<String>,
    bounds: Bounds,
    load: LoadState,
) -> Result<wry::WebViewBuilder<'a>, String> {
    let entry = entry.to_owned();
    let nav_entry = entry.clone();
    let nav_load = load.clone();
    let page_load = load.clone();
    let page_entry = entry.clone();
    let proto_entry = entry.clone();
    let proto_load = load.clone();
    let mut builder = wry::WebViewBuilder::new_with_web_context(context)
        .with_initialization_script(crate::SHIM)
        .with_custom_protocol(SCHEME.to_owned(), move |_id, request| {
            // Media elements ask for byte ranges when they seek; pass the
            // header through so the single-video page can serve 206 slices.
            let range = request
                .headers()
                .get(http::header::RANGE)
                .and_then(|value| value.to_str().ok())
                .map(str::to_owned);
            let uri = request.uri().to_string();
            tracing::debug!("web wallpaper protocol request: {uri}");
            let response = root.respond_with_range(&uri, range.as_deref());
            if same_entry(&uri, &proto_entry) && response.status() == http::StatusCode::NOT_FOUND {
                // The entry file was deleted or moved: the page can never
                // load, so the daemon can report it instead of blank.
                proto_load.mark_missing();
            }
            response
        })
        .with_navigation_handler(move |url: String| {
            let ok = is_wallpaper_url(&url);
            tracing::info!("web wallpaper navigation: {url} allowed={ok}");
            if !ok && same_entry(&url, &nav_entry) {
                nav_load.mark_denied();
            }
            ok
        })
        .with_on_page_load_handler(move |event, url| match event {
            wry::PageLoadEvent::Started => {
                tracing::info!("web wallpaper page loading started: {url}");
            }
            wry::PageLoadEvent::Finished => {
                tracing::info!("web wallpaper page load finished: {url}");
                if same_entry(&url, &page_entry) {
                    page_load.mark_finished();
                }
            }
        })
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_download_started_handler(|_, _| false)
        .with_url(entry)
        .with_ipc_handler(|request| {
            tracing::debug!("web ipc: {}", request.body());
        })
        .with_autoplay(true)
        .with_bounds(wry::Rect {
            position: wry::dpi::LogicalPosition::new(0.0, 0.0).into(),
            size: wry::dpi::PhysicalSize::new(bounds.width.max(1), bounds.height.max(1)).into(),
        });
    if let Some(init) = init {
        builder = builder.with_initialization_script(init);
    }
    Ok(builder)
}
