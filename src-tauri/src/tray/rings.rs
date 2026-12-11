//! One tray icon per tool (Settings → Tray): a usage ring the panel draws,
//! with a hover card (`tip.rs`, Windows and macOS; on Linux the card's text
//! is the item's tooltip) and the tool's limits atop its menu, greyed out.
//!
//! While any ring shows, the Tokai icon hides; an empty list brings it back.
//! With the tray icon turned off in Settings (`prefs.rs`) no ring shows; the
//! last rings come back when it is turned on.
//! Runs on the main thread (a sync command), and touches a tray only when its
//! picture or text changed: on Linux each new icon is a new file.

use std::collections::BTreeMap;
use std::sync::Mutex;

use serde::Deserialize;
use tauri::{
    image::Image,
    menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Wry,
};

use super::{actions_menu, on_click, prefs, tip, TRAY_ID};

/// A ring from the panel: RGBA pixels of a square icon, and its text.
#[derive(Deserialize, Clone)]
pub(crate) struct Ring {
    /// The tool ("claude", "codex", …).
    id: String,
    rgba: Vec<u8>,
    size: u32,
    lines: Vec<String>,
    /// This tool's hover card (`TrayTip` in `trayRings.ts`).
    tip: serde_json::Value,
}

/// What one ring tray shows now, and the menu lines to swap on a change.
struct Shown {
    rgba: Vec<u8>,
    lines: Vec<String>,
    /// The hover text last set (Linux only; empty until set).
    hover: String,
    menu: Menu<Wry>,
    items: Vec<MenuItem<Wry>>,
}

static SHOWN: Mutex<BTreeMap<String, Shown>> = Mutex::new(BTreeMap::new());
/// The rings the panel last sent, shown again when the tray icon comes back.
static LAST: Mutex<Vec<Ring>> = Mutex::new(Vec::new());

fn tray_id(tool: &str) -> String {
    format!("{TRAY_ID}-{tool}")
}

/// Greyed-out lines plus a separator at the top of `menu`.
fn put_lines(
    app: &AppHandle,
    menu: &Menu<Wry>,
    lines: &[String],
) -> tauri::Result<Vec<MenuItem<Wry>>> {
    let items = lines
        .iter()
        .map(|line| MenuItem::new(app, line, false, None::<&str>))
        .collect::<tauri::Result<Vec<_>>>()?;
    let mut refs: Vec<&dyn IsMenuItem<Wry>> =
        items.iter().map(|i| i as &dyn IsMenuItem<Wry>).collect();
    let separator = PredefinedMenuItem::separator(app)?;
    refs.push(&separator);
    menu.insert_items(&refs, 0)?;
    Ok(items)
}

fn build(app: &AppHandle, ring: &Ring, icon: Image<'static>) -> tauri::Result<Shown> {
    let menu = actions_menu(app, &tray_id(&ring.id))?;
    let items = put_lines(app, &menu, &ring.lines)?;
    TrayIconBuilder::with_id(tray_id(&ring.id))
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            tip::on_hover(tray.app_handle(), &event);
            on_click(tray, &event);
        })
        .build(app)?;
    Ok(Shown {
        rgba: ring.rgba.clone(),
        lines: ring.lines.clone(),
        hover: String::new(),
        menu,
        items,
    })
}

fn update(
    app: &AppHandle,
    shown: &mut Shown,
    ring: Ring,
    icon: Image<'static>,
) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(&tray_id(&ring.id)) else {
        return Ok(());
    };
    if shown.rgba != ring.rgba {
        tray.set_icon(Some(icon))?;
        shown.rgba = ring.rgba;
    }
    if shown.lines != ring.lines {
        // The old lines and their separator, then the new ones in their place.
        for _ in 0..=shown.items.len() {
            shown.menu.remove_at(0)?;
        }
        shown.items = put_lines(app, &shown.menu, &ring.lines)?;
        shown.lines = ring.lines;
    }
    Ok(())
}

/// Shows exactly these rings, in this order of first appearance; an empty
/// list removes them all and shows the Tokai icon again.
pub(crate) fn set_rings(app: &AppHandle, rings: Vec<Ring>) {
    lock(&LAST).clone_from(&rings);
    apply(
        app,
        if prefs::show_icon() {
            rings
        } else {
            Vec::new()
        },
    );
}

/// The last rings again: the tray icon setting changed, or the icon was rebuilt.
pub(super) fn reapply(app: &AppHandle) {
    let rings = lock(&LAST).clone();
    set_rings(app, rings);
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn apply(app: &AppHandle, rings: Vec<Ring>) {
    tip::set_cards(
        app,
        rings
            .iter()
            .map(|r| (tray_id(&r.id), r.tip.clone()))
            .collect(),
    );
    let mut shown = lock(&SHOWN);
    shown.retain(|tool, _| {
        let keep = rings.iter().any(|r| &r.id == tool);
        if !keep {
            let id = tray_id(tool);
            tip::forget(app, &id.as_str().into());
            prefs::forget_login_item(&id);
            let _ = app.remove_tray_by_id(&id);
        }
        keep
    });
    for ring in rings {
        let hover = ring.tip["text"].as_str().unwrap_or("Tokai").to_string();
        // The pixels come over IPC: a wrong length would be a broken icon.
        if ring.size == 0 || ring.rgba.len() != (ring.size * ring.size * 4) as usize {
            log!("[tokai] tray ring {}: bad icon size", ring.id);
            continue;
        }
        let tool = ring.id.clone();
        let icon = Image::new_owned(ring.rgba.clone(), ring.size, ring.size);
        let result = match shown.get_mut(&ring.id) {
            Some(now) => update(app, now, ring, icon),
            None => build(app, &ring, icon).map(|now| {
                shown.insert(ring.id, now);
            }),
        };
        if let Err(err) = result {
            log!("[tokai] tray ring: {err}");
        }
        if let Some(now) = shown.get_mut(&tool).filter(|now| now.hover != hover) {
            set_hover(app, &tool, &hover);
            now.hover = hover;
        }
    }
    if let Some(main) = app.tray_by_id(TRAY_ID) {
        let _ = main.set_visible(shown.is_empty());
    }
}

/// Linux trays show the card as the item's tooltip on hover: the first line
/// as its title, the tool rows below it.
#[cfg(target_os = "linux")]
fn set_hover(app: &AppHandle, tool: &str, text: &str) {
    let Some(tray) = app.tray_by_id(&tray_id(tool)) else {
        return;
    };
    let (title, rows) = text.split_once('\n').unwrap_or((text, ""));
    let _ = tray.set_title(Some(title));
    let _ = tray.set_tooltip(Some(rows));
}

/// Windows and macOS hover shows the card window (`tip.rs`) instead.
#[cfg(not(target_os = "linux"))]
fn set_hover(_app: &AppHandle, _tool: &str, _text: &str) {}
