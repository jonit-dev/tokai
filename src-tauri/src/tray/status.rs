//! What the tray shows: the tooltip (Windows, macOS), the status line at the
//! top of the Linux tray menu, and the warning dot on the icon.
//!
//! Called after every refresh, so it only touches the tray when something
//! changed. Replacing the icon is not free: on Linux each new icon is a new
//! file and icon path for the indicator, which add up over a long run.

use std::sync::{Mutex, OnceLock};

#[cfg(target_os = "linux")]
use tauri::menu::MenuItem;
use tauri::{image::Image, AppHandle};

use super::{tray_mode, TRAY_ID};

static ICONS: OnceLock<(Image<'static>, Image<'static>)> = OnceLock::new();

/// Linux trays never show the tooltip (the tray library cannot set one there),
/// so the same figures are the menu's first line, greyed out.
#[cfg(target_os = "linux")]
static STATUS_ITEM: Mutex<Option<MenuItem<tauri::Wry>>> = Mutex::new(None);

/// What the tray shows now, and the dot the last refresh asked for.
struct Shown {
    tooltip: Option<String>,
    menu: Option<String>,
    dot: Option<bool>,
    wanted_dot: Option<bool>,
}

static SHOWN: Mutex<Shown> = Mutex::new(Shown {
    tooltip: None,
    menu: None,
    dot: None,
    wanted_dot: None,
});

fn shown() -> std::sync::MutexGuard<'static, Shown> {
    SHOWN
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[cfg(target_os = "linux")]
pub(super) fn set_menu_item(item: MenuItem<tauri::Wry>) {
    *STATUS_ITEM.lock().unwrap_or_else(|e| e.into_inner()) = Some(item);
}

/// A new icon starts blank: show it the last figures and dot asked for.
pub(super) fn reapply(app: &AppHandle) {
    let (tooltip, menu, want) = {
        let mut now = shown();
        now.dot = None;
        (now.tooltip.take(), now.menu.take(), now.wanted_dot)
    };
    if let (Some(tooltip), Some(menu), Some(want)) = (tooltip, menu, want) {
        set_status(app, &tooltip, &menu, want);
    }
}

/// The tooltip ("Tokai" and a line per tool, at most 127 units, which the
/// frontend keeps to), the Linux menu line, and the warning dot past 80%.
/// Runs on the main thread (a sync command).
pub(crate) fn set_status(app: &AppHandle, tooltip: &str, menu: &str, warn: bool) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        // No icon now (turned off in Settings): keep the figures for `reapply`.
        let mut now = shown();
        now.tooltip = Some(tooltip.to_string());
        now.menu = Some(menu.to_string());
        now.wanted_dot = Some(warn);
        return;
    };
    let mut now = shown();
    if now.tooltip.as_deref() != Some(tooltip) {
        let _ = tray.set_tooltip(Some(tooltip));
        now.tooltip = Some(tooltip.to_string());
    }
    if now.menu.as_deref() != Some(menu) {
        #[cfg(target_os = "linux")]
        if let Some(item) = STATUS_ITEM
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            let _ = item.set_text(menu);
        }
        now.menu = Some(menu.to_string());
    }
    now.wanted_dot = Some(warn);
    drop(now);
    apply_dot(app);
}

/// Puts the wanted dot on the icon when a tray can show it. Main thread only.
///
/// A macOS template icon is a mask: it cannot carry a coloured dot. With no
/// tray host the icon is not on screen; `watch_host` calls this again the
/// moment one appears, so the dot does not wait for the next refresh.
pub(super) fn apply_dot(app: &AppHandle) {
    if cfg!(target_os = "macos") || !tray_mode() {
        return;
    }
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let mut now = shown();
    let Some(want) = now.wanted_dot else {
        return;
    };
    if now.dot == Some(want) {
        return;
    }
    let (normal, warning) = icons(app);
    let _ = tray.set_icon(Some(if want {
        warning.clone()
    } else {
        normal.clone()
    }));
    now.dot = Some(want);
}

pub(super) fn icons(app: &AppHandle) -> &'static (Image<'static>, Image<'static>) {
    ICONS.get_or_init(|| {
        #[cfg(target_os = "macos")]
        {
            let _ = app;
            let template = bars_template(36);
            (template.clone(), template)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let base = app
                .default_window_icon()
                .cloned()
                .map(|icon| Image::new_owned(icon.rgba().to_vec(), icon.width(), icon.height()))
                .unwrap_or_else(|| bars_template(32));
            let warning = with_warning_dot(&base);
            (base, warning)
        }
    })
}

/// The app icon with an amber dot in its top-right corner, ringed in dark so
/// it reads on light and dark taskbars.
#[cfg_attr(target_os = "macos", allow(dead_code))]
fn with_warning_dot(base: &Image<'_>) -> Image<'static> {
    let (w, h) = (base.width(), base.height());
    let mut rgba = base.rgba().to_vec();
    let size = w.min(h) as f32;
    let (cx, cy) = (w as f32 * 0.76, h as f32 * 0.24);
    let radius = size * 0.22;
    let ring = size * 0.05;
    for y in 0..h {
        for x in 0..w {
            let d = ((x as f32 + 0.5 - cx).powi(2) + (y as f32 + 0.5 - cy).powi(2)).sqrt();
            let color = if d <= radius - ring {
                [0xe0, 0xaf, 0x68, 0xff]
            } else if d <= radius {
                [0x1a, 0x1b, 0x26, 0xff]
            } else {
                continue;
            };
            let i = ((y * w + x) * 4) as usize;
            rgba[i..i + 4].copy_from_slice(&color);
        }
    }
    Image::new_owned(rgba, w, h)
}

/// Tokai's three bars in black on transparent: a macOS template icon, and the
/// fallback when the app icon is missing.
fn bars_template(size: u32) -> Image<'static> {
    let mut rgba = vec![0u8; (size * size * 4) as usize];
    let unit = size as f32 / 16.0;
    // (x, top, bottom) in the 16-unit grid of the app mark.
    for (x0, top, bottom) in [(3.0, 7.0, 13.0), (7.0, 3.0, 13.0), (11.0, 5.0, 13.0)] {
        let (x0, x1) = ((x0 * unit) as u32, ((x0 + 2.0) * unit) as u32);
        let (y0, y1) = ((top * unit) as u32, (bottom * unit) as u32);
        for y in y0..y1.min(size) {
            for x in x0..x1.min(size) {
                let i = ((y * size + x) * 4) as usize;
                rgba[i..i + 4].copy_from_slice(&[0, 0, 0, 0xff]);
            }
        }
    }
    Image::new_owned(rgba, size, size)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_warning_dot_paints_only_the_top_right_corner() {
        let base = Image::new_owned(vec![0u8; 32 * 32 * 4], 32, 32);
        let dotted = with_warning_dot(&base);
        let px = |x: u32, y: u32| {
            let i = ((y * 32 + x) * 4) as usize;
            dotted.rgba()[i..i + 4].to_vec()
        };
        assert_eq!(px(24, 8), vec![0xe0, 0xaf, 0x68, 0xff]);
        assert_eq!(px(4, 28), vec![0, 0, 0, 0]);
    }

    #[test]
    fn the_template_draws_three_bars() {
        let icon = bars_template(16);
        let alpha = |x: u32, y: u32| icon.rgba()[((y * 16 + x) * 4 + 3) as usize];
        assert_eq!(alpha(3, 12), 0xff);
        assert_eq!(alpha(7, 4), 0xff);
        assert_eq!(alpha(11, 6), 0xff);
        assert_eq!(alpha(5, 12), 0);
        assert_eq!(alpha(3, 4), 0);
    }
}
