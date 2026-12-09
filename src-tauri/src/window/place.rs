//! Where the panel and Analytics windows go: bottom-right or centered on the
//! primary monitor, placed again while the window manager settles, and a
//! dragged panel's bottom edge kept through content resizes.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{PhysicalPosition, WebviewWindow};

use super::rules::{bottom_right_target, kept_bottom_y, Place};

/// Cancels in-flight delayed panel snaps so a user drag is not yanked back.
pub(super) static CANCEL_PANEL_SNAP: AtomicBool = AtomicBool::new(false);

/// Bumps so older delayed-snap threads exit when a newer fit/show schedules.
static PANEL_SNAP_GEN: AtomicU64 = AtomicU64::new(0);

/// The user dragged the panel: content fits keep its bottom edge, (x, bottom) in
/// physical pixels, read once at rest. None until a fit reads it; a show or Back
/// to panel parks the panel bottom-right again and clears the drag.
pub(super) static PANEL_MOVED: AtomicBool = AtomicBool::new(false);
static PANEL_ANCHOR: Mutex<Option<(i32, i32)>> = Mutex::new(None);

fn primary_monitor(window: &WebviewWindow) -> tauri::Result<tauri::Monitor> {
    window
        .primary_monitor()?
        .or(window.current_monitor()?)
        .ok_or_else(|| tauri::Error::WindowNotFound)
}

/// Place the window at the bottom-right of the primary (main) monitor.
pub(crate) fn position_bottom_right(window: &WebviewWindow) -> tauri::Result<()> {
    let monitor = primary_monitor(window)?;
    let origin = monitor.position();
    let screen = monitor.size();
    let scale = monitor.scale_factor();
    let win = window.outer_size()?;
    let win_scale = window.scale_factor().unwrap_or(scale);

    let Some((x, y)) = bottom_right_target(
        (origin.x, origin.y),
        (screen.width, screen.height),
        scale,
        (win.width, win.height),
        win_scale,
    ) else {
        let (w, h) = (win.width, win.height);
        log!("[tokai] panel position skipped: unstable size {w}x{h} at scale {win_scale:.2}");
        return Err(tauri::Error::WindowNotFound);
    };
    log!(
        "[tokai] panel bottom-right monitor=({},{}) screen={}x{} win={}x{} -> ({x},{y}) scale={scale:.2}",
        origin.x, origin.y, screen.width, screen.height, win.width, win.height
    );
    window.set_position(PhysicalPosition::new(x, y))?;
    Ok(())
}

pub(super) fn position_center_monitor(window: &WebviewWindow) -> tauri::Result<()> {
    let monitor = primary_monitor(window)?;
    let origin = monitor.position();
    let screen = monitor.size();
    let win = window.outer_size()?;

    if win.width == 0 || win.height == 0 {
        return Err(tauri::Error::WindowNotFound);
    }

    let x = origin.x + (screen.width as i32 - win.width as i32) / 2;
    let y = origin.y + (screen.height as i32 - win.height as i32) / 2;
    let (ox, oy) = (origin.x, origin.y);
    log!("[tokai] analytics center monitor=({ox},{oy}) -> ({x},{y})");
    window.set_position(PhysicalPosition::new(x, y))?;
    Ok(())
}

/// Re-applies a placement a few times while the window manager settles. A
/// user drag (`cancel_panel_snap`) or a newer placement stops it, so a moved
/// panel or Analytics window stays where the user put it.
pub(super) fn schedule_reposition(window: WebviewWindow, place: Place) {
    let kind = place.name();
    CANCEL_PANEL_SNAP.store(false, Ordering::SeqCst);
    let gen = PANEL_SNAP_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let superseded = move || {
        CANCEL_PANEL_SNAP.load(Ordering::SeqCst) || PANEL_SNAP_GEN.load(Ordering::SeqCst) != gen
    };

    std::thread::spawn(move || {
        for delay_ms in [80_u64, 200, 450] {
            std::thread::sleep(Duration::from_millis(delay_ms));
            if superseded() {
                log!("[tokai] delayed {kind} position cancelled");
                return;
            }
            let win = window.clone();
            let _ = window.run_on_main_thread(move || {
                if superseded() {
                    return;
                }
                let result = match place {
                    Place::Panel => position_bottom_right(&win),
                    Place::Analytics => position_center_monitor(&win),
                    Place::KeepBottom { x, bottom } => keep_bottom(&win, x, bottom),
                };
                if let Err(err) = result {
                    log!("[tokai] delayed {kind} position skipped: {err}");
                }
            });
        }
    });
}

/// Stop delayed placements (hide, Analytics, a drag).
pub(crate) fn cancel_panel_snap() {
    CANCEL_PANEL_SNAP.store(true, Ordering::SeqCst);
}

/// The user drags the panel: stop placements, and let later fits keep it there.
pub(crate) fn panel_dragged() {
    cancel_panel_snap();
    PANEL_MOVED.store(true, Ordering::SeqCst);
    *PANEL_ANCHOR.lock().unwrap_or_else(|p| p.into_inner()) = None;
}

/// Tokai places the panel bottom-right again: forget the drag.
pub(super) fn panel_parked() {
    PANEL_MOVED.store(false, Ordering::SeqCst);
}

/// Put the window's bottom edge at `bottom`, inside its monitor (a dragged panel).
fn keep_bottom(window: &WebviewWindow, x: i32, bottom: i32) -> tauri::Result<()> {
    let size = window.outer_size()?;
    let monitor = window
        .current_monitor()?
        .ok_or(tauri::Error::WindowNotFound)?;
    let (top, height) = (monitor.position().y, monitor.size().height);
    let y = kept_bottom_y(bottom, size.height, top, height);
    window.set_position(PhysicalPosition::new(x, y))
}

/// A dragged panel's (x, bottom edge), read on the first fit after the drag,
/// while the window is at rest, and kept for the fits after it.
pub(super) fn drag_anchor(window: &WebviewWindow) -> Option<(i32, i32)> {
    let mut anchor = PANEL_ANCHOR.lock().unwrap_or_else(|p| p.into_inner());
    if anchor.is_none() {
        let (pos, size) = (window.outer_position().ok()?, window.outer_size().ok()?);
        *anchor = Some((pos.x, pos.y + size.height as i32));
    }
    *anchor
}
