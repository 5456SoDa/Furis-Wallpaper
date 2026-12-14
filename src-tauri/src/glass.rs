//! Window glass (Mica / Acrylic) via window-vibrancy on Windows.
//! Linux / other platforms: no-op, the window stays a solid colour.

use tauri::Window;

/// One glass preset from design/tokens.json (spek v2.0 section 3).
pub struct GlassPreset {
    pub tint_base: (u8, u8, u8),
}

pub const GLASS_PRESETS: [GlassPreset; 5] = [
    GlassPreset {
        tint_base: (0x26, 0x12, 0x1E),
    }, // Sakura
    GlassPreset {
        tint_base: (0x14, 0x12, 0x24),
    }, // Aurora
    GlassPreset {
        tint_base: (0x0E, 0x1C, 0x28),
    }, // Ocean
    GlassPreset {
        tint_base: (0x0C, 0x20, 0x1B),
    }, // Mint
    GlassPreset {
        tint_base: (0x0C, 0x0E, 0x13),
    }, // Obsidian
];

pub fn preset_tint(index: i64) -> (u8, u8, u8) {
    let i = index.clamp(0, 4) as usize;
    GLASS_PRESETS[i].tint_base
}

/// Apply Mica (Win11) with Acrylic fallback. Returns Ok(true) when a glass
/// effect was applied. Alpha comes from the preset opacity (0.15-0.85).
#[tauri::command]
pub fn set_window_glass(
    window: Window,
    preset: i64,
    opacity: f64,
    dark: bool,
    enabled: bool,
) -> Result<bool, String> {
    if !enabled {
        clear(&window);
        return Ok(false);
    }
    #[cfg(windows)]
    {
        let (r, g, b) = preset_tint(preset);
        let a = (opacity.clamp(0.15, 0.85) * 255.0).round() as u8;
        if window_vibrancy::apply_mica(&window, Some(dark)).is_ok() {
            return Ok(true);
        }
        // Acrylic wins on Win10 and when Mica is unavailable.
        if window_vibrancy::apply_acrylic(&window, Some((r, g, b, a))).is_ok() {
            return Ok(true);
        }
        Ok(false)
    }
    #[cfg(not(windows))]
    {
        let _ = (preset, opacity, dark);
        Ok(false)
    }
}

fn clear(window: &Window) {
    #[cfg(windows)]
    {
        let _ = window_vibrancy::clear_mica(window);
        let _ = window_vibrancy::clear_acrylic(window);
    }
    #[cfg(not(windows))]
    {
        let _ = window;
    }
}
