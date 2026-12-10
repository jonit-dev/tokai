//! The tray icon and tray mode.
//!
//! With a tray to come back to, dismissing the panel (clicking away, Esc, the
//! X) hides it there, with no taskbar or Dock entry. Without one (GNOME with
//! no AppIndicator extension), the panel minimizes and the X quits, since a
//! hidden window would have no way back. On Linux a background thread asks
//! the session bus every few seconds, so turning a tray extension on or off
//! takes effect without a restart, and the UI thread never waits on D-Bus.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Wry,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_notification::NotificationExt;

use crate::window;

mod rings;
mod status;
pub(crate) mod tip;
pub(crate) use rings::{set_rings, Ring};
pub(crate) use status::set_status;

const TRAY_ID: &str = "tokai";

/// Passed by the login item, so a login start stays in the tray.
pub(crate) const HIDDEN_ARG: &str = "--hidden";

static TRAY_BUILT: AtomicBool = AtomicBool::new(false);

/// True when the panel can hide to a tray icon the user can see. Cheap: it
/// reads flags only, so the UI thread can ask on every focus change.
pub(crate) fn tray_mode() -> bool {
    TRAY_BUILT.load(Ordering::SeqCst) && host_available()
}

/// Windows and macOS always show tray icons. On Linux an icon shows only when
/// a StatusNotifier host is running (KDE, XFCE, Cinnamon, Ubuntu, GNOME with
/// the AppIndicator extension); the tray library succeeds either way, so the
/// session bus is asked, by `watch_host`, never on the UI thread.
#[cfg(target_os = "linux")]
fn host_available() -> bool {
    HOST.load(Ordering::SeqCst)
}

#[cfg(not(target_os = "linux"))]
fn host_available() -> bool {
    true
}

#[cfg(target_os = "linux")]
static HOST: AtomicBool = AtomicBool::new(false);

/// How often the tray host is looked for, and how long one D-Bus call may take.
#[cfg(target_os = "linux")]
const HOST_POLL: std::time::Duration = std::time::Duration::from_secs(5);
#[cfg(target_os = "linux")]
const BUS_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(500);

/// Ask once now (bounded by `BUS_TIMEOUT`), then keep asking in the background.
#[cfg(target_os = "linux")]
fn watch_host(app: &AppHandle) {
    use zbus::blocking::{connection::Builder, fdo::DBusProxy, Connection};
    let connect = || -> Option<Connection> {
        Builder::session()
            .ok()?
            .method_timeout(BUS_TIMEOUT)
            .build()
            .ok()
    };
    let probe = |conn: &Connection| -> Option<bool> {
        let proxy = DBusProxy::new(conn).ok()?;
        let name = "org.kde.StatusNotifierWatcher".try_into().ok()?;
        proxy.name_has_owner(name).ok()
    };
    let mut conn = connect();
    HOST.store(
        conn.as_ref().and_then(probe).unwrap_or(false),
        Ordering::SeqCst,
    );
    let app = app.clone();
    let _ = std::thread::Builder::new()
        .name("tray-host".into())
        .spawn(move || loop {
            std::thread::sleep(HOST_POLL);
            // A bus that went away (or never came) is connected again.
            let found = conn.as_ref().and_then(probe);
            if found.is_none() {
                conn = connect();
            }
            let now = found.unwrap_or(false);
            // A tray that just appeared gets the dot the last refresh asked
            // for, now rather than at the next refresh. GTK: main thread only.
            if now && !HOST.swap(now, Ordering::SeqCst) {
                let handle = app.clone();
                let _ = app.run_on_main_thread(move || status::apply_dot(&handle));
            }
            HOST.store(now, Ordering::SeqCst);
        });
}

/// Every "Start at login" check item, one per tray menu (keyed by tray id), kept in step.
static LOGIN_ITEMS: Mutex<BTreeMap<String, CheckMenuItem<Wry>>> = Mutex::new(BTreeMap::new());

fn login_items() -> std::sync::MutexGuard<'static, BTreeMap<String, CheckMenuItem<Wry>>> {
    LOGIN_ITEMS
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The actions every tray menu ends with. Their clicks reach the one app-wide
/// handler `setup` registers (Tauri runs each menu handler for every menu).
pub(super) fn actions_menu(app: &AppHandle, tray: &str) -> tauri::Result<Menu<Wry>> {
    let login_on = app.autolaunch().is_enabled().unwrap_or(false);
    let show = MenuItem::with_id(app, "show", "Show Tokai", true, None::<&str>)?;
    let refresh = MenuItem::with_id(app, "refresh", "Refresh now", true, None::<&str>)?;
    let analytics = MenuItem::with_id(app, "analytics", "Open Analytics…", true, None::<&str>)?;
    let login =
        CheckMenuItem::with_id(app, "login", "Start at login", true, login_on, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Tokai", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &show,
            &refresh,
            &analytics,
            &PredefinedMenuItem::separator(app)?,
            &login,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    login_items().insert(tray.to_string(), login);
    Ok(menu)
}

/// Drops a removed tray's login item.
pub(super) fn forget_menu(tray: &str) {
    login_items().remove(tray);
}

/// Windows and macOS report clicks; Linux trays only open the menu.
pub(super) fn on_click(tray: &TrayIcon, event: &TrayIconEvent) {
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
    } = event
    {
        let _ = window::toggle_panel(tray.app_handle());
    }
}

pub(crate) fn setup(app: &AppHandle) -> tauri::Result<()> {
    let menu = actions_menu(app, TRAY_ID)?;
    #[cfg(target_os = "linux")]
    {
        let status_item =
            MenuItem::with_id(app, "status", "Checking limits…", false, None::<&str>)?;
        menu.prepend_items(&[&status_item, &PredefinedMenuItem::separator(app)?])?;
        status::set_menu_item(status_item);
    }

    let (normal, _) = status::icons(app);
    let builder = TrayIconBuilder::with_id(TRAY_ID)
        .icon(normal.clone())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("Tokai");
    #[cfg(target_os = "macos")]
    let builder = builder.icon_as_template(true);

    let built = builder
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "show" => {
                let _ = window::show_panel(app);
            }
            "refresh" => {
                let _ = app.emit("tray-refresh", ());
            }
            "analytics" => {
                let _ = app.emit("tray-open-analytics", ());
            }
            "login" => {
                let autolaunch = app.autolaunch();
                let on = autolaunch.is_enabled().unwrap_or(false);
                let result = if on {
                    autolaunch.disable()
                } else {
                    autolaunch.enable()
                };
                if let Err(err) = result {
                    log!("[tokai] start at login: {err}");
                }
                let on = autolaunch.is_enabled().unwrap_or(false);
                for item in login_items().values() {
                    let _ = item.set_checked(on);
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| on_click(tray, &event))
        .build(app);

    match built {
        Ok(_) => {
            TRAY_BUILT.store(true, Ordering::SeqCst);
            #[cfg(target_os = "linux")]
            watch_host(app);
            log!("[tokai] tray icon ready; tray mode: {}", tray_mode());
            #[cfg(target_os = "macos")]
            let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
        }
        Err(err) => log!("[tokai] tray unavailable: {err}"),
    }
    Ok(())
}

/// The first time the panel hides to the tray, say where it went. Once.
pub(crate) fn hint_once(app: &AppHandle) {
    let Some(marker) = crate::providers::tokai_cache_dir().map(|dir| dir.join("tray-hint-shown"))
    else {
        return;
    };
    if marker.exists() {
        return;
    }
    let place = if cfg!(target_os = "macos") {
        "the menu bar"
    } else if cfg!(target_os = "windows") {
        "the notification area"
    } else {
        "the tray"
    };
    let shown = app
        .notification()
        .builder()
        .title("Tokai is still running")
        .body(format!("Open it again from its icon in {place}."))
        .show();
    if let Err(err) = shown {
        log!("[tokai] tray hint not shown: {err}");
    }
    if let Some(dir) = marker.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(&marker, b"");
}
