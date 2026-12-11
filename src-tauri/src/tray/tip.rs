//! The hover card over the tool rings (Windows, macOS): the tool's status and
//! a colored row per limit, in a small borderless window next to the icon.
//! Linux trays report no hover, so there the same lines head the ring's menu.
//!
//! The panel sends the card (`set_tray_rings`); the card page (`?view=tip`)
//! reads it with `tray_tip`, draws it, then calls `place_tray_tip` with its
//! size, which puts the window beside the hovered icon and shows it without
//! taking focus (a focus change would fold the panel).
//!
//! The window is made once, when the first ring shows, on a thread of its
//! own: Tauri's window creation deadlocks on Windows inside a tray event or a
//! sync command. If it cannot be made, the rings fall back to native tooltips
//! (`failed`). The card waits `HOVER_DELAY` before it shows, as a tooltip does.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use tauri::{
    tray::{TrayIconEvent, TrayIconId},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Rect,
};

const LABEL: &str = "tray-tip";
/// How long the pointer rests on a ring before its card shows.
const HOVER_DELAY: Duration = Duration::from_millis(350);

/// The card's window is being made, or could not be.
#[cfg(not(target_os = "linux"))]
static BUILDING: AtomicBool = AtomicBool::new(false);
static FAILED: AtomicBool = AtomicBool::new(false);

/// True when the card's window could not be made: rings show native tooltips instead.
pub(super) fn failed() -> bool {
    FAILED.load(Ordering::SeqCst)
}

/// Makes the card's window (hidden) unless it is there, on its own thread.
#[cfg(not(target_os = "linux"))]
pub(super) fn ensure_window(app: &AppHandle) {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    if failed() || app.get_webview_window(LABEL).is_some() || BUILDING.swap(true, Ordering::SeqCst)
    {
        return;
    }
    let handle = app.clone();
    let spawned = std::thread::Builder::new()
        .name("tray-tip".into())
        .spawn(move || {
            let built = WebviewWindowBuilder::new(
                &handle,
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
                FAILED.store(true, Ordering::SeqCst);
            }
            BUILDING.store(false, Ordering::SeqCst);
        });
    if spawned.is_err() {
        FAILED.store(true, Ordering::SeqCst);
        BUILDING.store(false, Ordering::SeqCst);
    }
}

/// Linux trays report no hover, and a transparent window stops repainting
/// there (WebKitGTK): no card window.
#[cfg(target_os = "linux")]
pub(super) fn ensure_window(_app: &AppHandle) {}

/// Each ring's card by tray id, and the tray the pointer is over with its rect (None: not hovering).
static CARDS: Mutex<BTreeMap<String, Value>> = Mutex::new(BTreeMap::new());
static HOVER: Mutex<Option<(TrayIconId, Rect)>> = Mutex::new(None);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// New cards from the panel, one per ring tray; an open card redraws itself.
pub(super) fn set_cards(app: &AppHandle, cards: BTreeMap<String, Value>) {
    *lock(&CARDS) = cards;
    let _ = app.emit_to(LABEL, "tray-tip", ());
}

/// Hover events of a ring tray. Resting on a ring shows its card after
/// `HOVER_DELAY`; moving on to the next ring while a card shows swaps it at once.
pub(super) fn on_hover(app: &AppHandle, event: &TrayIconEvent) {
    match event {
        TrayIconEvent::Enter { id, rect, .. } => {
            *lock(&HOVER) = Some((id.clone(), *rect));
            ensure_window(app);
            let showing = app
                .get_webview_window(LABEL)
                .is_some_and(|w| w.is_visible().unwrap_or(false));
            if showing {
                let _ = app.emit_to(LABEL, "tray-tip", ());
                return;
            }
            let (app, id) = (app.clone(), id.clone());
            let _ = std::thread::Builder::new()
                .name("tray-tip-delay".into())
                .spawn(move || {
                    std::thread::sleep(HOVER_DELAY);
                    if lock(&HOVER).as_ref().is_some_and(|(now, _)| *now == id) {
                        // The page draws the card and asks to be placed.
                        let _ = app.emit_to(LABEL, "tray-tip", ());
                    }
                });
        }
        // Windows reports the old ring's Leave about 15 ms after the next
        // ring's Enter: only the hovered ring's Leave hides the card.
        TrayIconEvent::Leave { id, .. } => forget(app, id),
        _ => {}
    }
}

/// Hides the card if `tray` is the one hovered (it was left or removed).
pub(super) fn forget(app: &AppHandle, tray: &TrayIconId) {
    let mut hover = lock(&HOVER);
    if hover.as_ref().is_some_and(|(id, _)| id == tray) {
        *hover = None;
        drop(hover);
        if let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.hide();
        }
    }
}

/// The hovered ring's card, or None.
pub(crate) fn card() -> Option<Value> {
    let hovered = lock(&HOVER)
        .as_ref()
        .map(|(id, _)| id.as_ref().to_string())?;
    card_for(&lock(&CARDS), &hovered)
}

fn card_for(cards: &BTreeMap<String, Value>, tray: &str) -> Option<Value> {
    cards.get(tray).cloned()
}

/// Sizes the card to its content (CSS pixels) and shows it beside the hovered
/// icon: above it on a bottom taskbar, below it on a top bar (macOS), kept on
/// the icon's screen. Does nothing once the pointer has left.
pub(crate) fn place(app: &AppHandle, width: f64, height: f64) {
    let hovered = lock(&HOVER).as_ref().map(|(_, rect)| *rect);
    let (Some(rect), Some(window)) = (hovered, app.get_webview_window(LABEL)) else {
        return;
    };
    // Tray rects are physical pixels. `monitor_from_point` takes logical
    // points on macOS, so the icon's screen is matched here in physical pixels.
    let icon_at = rect.position.to_physical::<f64>(1.0);
    let icon_size = rect.size.to_physical::<f64>(1.0);
    let on = |m: &tauri::Monitor| {
        let (x, y) = (f64::from(m.position().x), f64::from(m.position().y));
        let (w, h) = (f64::from(m.size().width), f64::from(m.size().height));
        (x..x + w).contains(&icon_at.x) && (y..y + h).contains(&icon_at.y)
    };
    let monitor = app
        .available_monitors()
        .ok()
        .and_then(|all| all.into_iter().find(on))
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return;
    };
    let scale = monitor.scale_factor();
    let (w, h) = (width * scale, height * scale);
    let screen = (
        f64::from(monitor.position().x),
        f64::from(monitor.position().y),
        f64::from(monitor.size().width),
        f64::from(monitor.size().height),
    );
    let icon = (icon_at.x, icon_at.y, icon_size.width, icon_size.height);
    let (x, y) = origin(icon, screen, (w, h), 6.0 * scale);
    let _ = window.set_size(PhysicalSize::new(w.round() as u32, h.round() as u32));
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
    let _ = window.show();
}

/// Where the card's top-left goes, all in physical pixels: centered on the
/// icon, kept on its screen (`(x, y, width, height)`), above the icon on a
/// bottom taskbar and below it on a top bar. A card wider than the screen
/// starts at the screen's left edge.
fn origin(
    icon: (f64, f64, f64, f64),
    screen: (f64, f64, f64, f64),
    card: (f64, f64),
    gap: f64,
) -> (f64, f64) {
    let (ix, iy, iw, ih) = icon;
    let (sx, sy, sw, sh) = screen;
    let (w, h) = card;
    let x = (ix + iw / 2.0 - w / 2.0).clamp(sx, (sx + sw - w).max(sx));
    let y = if iy < sy + sh / 2.0 {
        iy + ih + gap
    } else {
        iy - h - gap
    };
    (x, y)
}

#[cfg(test)]
mod tests {
    use super::{card_for, origin};
    use serde_json::json;

    #[test]
    fn each_ring_shows_its_own_card() {
        let cards = [
            (
                "tokai-claude".to_string(),
                json!({"title": "Tokai: Claude"}),
            ),
            (
                "tokai-codex".to_string(),
                json!({"title": "Tokai: Codex alert"}),
            ),
        ]
        .into();
        assert_eq!(
            card_for(&cards, "tokai-codex").unwrap()["title"],
            "Tokai: Codex alert"
        );
        assert_eq!(
            card_for(&cards, "tokai-claude").unwrap()["title"],
            "Tokai: Claude"
        );
        assert!(card_for(&cards, "tokai-cursor").is_none());
    }

    const SCREEN: (f64, f64, f64, f64) = (0.0, 0.0, 1920.0, 1080.0);

    #[test]
    fn the_card_sits_above_a_bottom_taskbar_and_below_a_top_bar() {
        assert_eq!(
            origin((1000.0, 1050.0, 24.0, 24.0), SCREEN, (300.0, 100.0), 6.0),
            (862.0, 944.0)
        );
        assert_eq!(
            origin((1000.0, 2.0, 24.0, 24.0), SCREEN, (300.0, 100.0), 6.0),
            (862.0, 32.0)
        );
    }

    #[test]
    fn the_card_stays_on_screen() {
        // An icon at the right edge: the card ends at the screen's edge.
        assert_eq!(
            origin((1900.0, 1050.0, 20.0, 20.0), SCREEN, (300.0, 100.0), 6.0).0,
            1620.0
        );
        // Wider than the screen: no panic, it starts at the left edge.
        assert_eq!(
            origin((1000.0, 1050.0, 24.0, 24.0), SCREEN, (2400.0, 100.0), 6.0).0,
            0.0
        );
    }
}
