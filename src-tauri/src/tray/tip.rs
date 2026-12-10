//! The hover card over the tool rings (Windows, macOS): "Tokai: Codex alert"
//! and a colored row per tool, in a small borderless window next to the icon.
//! Linux trays report no hover, so there the rows are the ring's menu lines.
//!
//! The panel sends the card (`set_tray_rings`); the card page (`?view=tip`)
//! reads it with `tray_tip`, draws it, then calls `place_tray_tip` with its
//! size, which puts the window beside the hovered icon and shows it without
//! taking focus (a focus change would fold the panel).

use std::sync::Mutex;

use serde_json::Value;
use tauri::{
    tray::TrayIconEvent, AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Rect,
    WebviewUrl, WebviewWindowBuilder,
};

const LABEL: &str = "tray-tip";

/// The card to show, and the icon the pointer is over (None: not hovering).
static CARD: Mutex<Option<Value>> = Mutex::new(None);
static HOVER: Mutex<Option<Rect>> = Mutex::new(None);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// A new card from the panel; an open card redraws itself.
pub(super) fn set_card(app: &AppHandle, card: Value) {
    *lock(&CARD) = Some(card);
    let _ = app.emit_to(LABEL, "tray-tip", ());
}

/// Hover events of a ring tray. The first hover builds the window (hidden);
/// its page then asks to be placed.
pub(super) fn on_hover(app: &AppHandle, event: &TrayIconEvent) {
    match event {
        TrayIconEvent::Enter { rect, .. } => {
            *lock(&HOVER) = Some(*rect);
            if app.get_webview_window(LABEL).is_some() {
                let _ = app.emit_to(LABEL, "tray-tip", ());
                return;
            }
            let built = WebviewWindowBuilder::new(
                app,
                LABEL,
                WebviewUrl::App("index.html?view=tip".into()),
            )
            .title("Tokai")
            .inner_size(320.0, 120.0)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .visible(false)
            .build();
            if let Err(err) = built {
                log!("[tokai] tray card: {err}");
            }
        }
        TrayIconEvent::Leave { .. } => {
            *lock(&HOVER) = None;
            if let Some(window) = app.get_webview_window(LABEL) {
                let _ = window.hide();
            }
        }
        _ => {}
    }
}

/// The card to draw, or None.
pub(crate) fn card() -> Option<Value> {
    lock(&CARD).clone()
}

/// Sizes the card to its content (CSS pixels) and shows it beside the hovered
/// icon: above it on a bottom taskbar, below it on a top bar (macOS), kept on
/// the icon's screen. Does nothing once the pointer has left.
pub(crate) fn place(app: &AppHandle, width: f64, height: f64) {
    let (Some(rect), Some(window)) = (*lock(&HOVER), app.get_webview_window(LABEL)) else {
        return;
    };
    let icon_at = rect.position.to_physical::<f64>(1.0);
    let icon_size = rect.size.to_physical::<f64>(1.0);
    let Ok(Some(monitor)) = app.monitor_from_point(icon_at.x, icon_at.y) else {
        return;
    };
    let scale = monitor.scale_factor();
    let (w, h) = (width * scale, height * scale);
    let (mx, my) = (monitor.position().x as f64, monitor.position().y as f64);
    let (mw, mh) = (monitor.size().width as f64, monitor.size().height as f64);
    let gap = 6.0 * scale;
    let x = (icon_at.x + icon_size.width / 2.0 - w / 2.0).clamp(mx, mx + mw - w);
    let y = if icon_at.y < my + mh / 2.0 {
        icon_at.y + icon_size.height + gap
    } else {
        icon_at.y - h - gap
    };
    let _ = window.set_size(PhysicalSize::new(w.round() as u32, h.round() as u32));
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
    let _ = window.show();
}
