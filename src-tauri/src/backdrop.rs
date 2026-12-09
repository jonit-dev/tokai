//! Readable translucency: how bright the desktop right around the panel is.
//!
//! The panel's own pixels are never read (they would feed its opacity back into
//! the reading): only four thin bands just outside the window, clipped to its
//! monitor. Only gray-level percentiles leave this module; pixels stay in memory
//! for one call and are never stored, logged or sent anywhere.
//!
//! Supported: Linux on an X11 session (Xorg), through the core `GetImage` request
//! every X client may make. Not supported, and reported as such so the panel uses
//! its worst-case floor: Wayland sessions (Tokai runs on XWayland, which cannot
//! see Wayland windows or the wallpaper; reading them needs the screenshot portal
//! and its permission prompt), macOS (needs the Screen Recording permission) and
//! Windows (not built yet).

use serde::Serialize;
use tauri::AppHandle;

/// One reading, as the panel receives it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub(crate) enum Backdrop {
    /// 5th and 95th percentile gray level around the panel, 0 (black) to 1 (white).
    Ok { lo: f64, hi: f64 },
    /// The window is hidden or minimized: nothing to read, stop asking until it shows.
    Hidden,
    /// No reading this time (busy, no room around the panel, X hiccup): use the worst case.
    Unknown,
    /// This desktop never allows a reading: use the worst case and stop asking.
    Unsupported,
}

/// A rectangle in physical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Rect {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

/// Gap between the window and the bands, past any border or shadow.
const GAP: i32 = 8;
/// Band thickness.
const BAND: i32 = 16;

/// The bands above, below, left and right of `win`, clipped to `monitor`.
fn bands(win: Rect, monitor: Rect) -> Vec<Rect> {
    let (l, t, r, b) = (
        win.x - GAP,
        win.y - GAP,
        win.x + win.w + GAP,
        win.y + win.h + GAP,
    );
    [
        Rect {
            x: l - BAND,
            y: t - BAND,
            w: r - l + 2 * BAND,
            h: BAND,
        },
        Rect {
            x: l - BAND,
            y: b,
            w: r - l + 2 * BAND,
            h: BAND,
        },
        Rect {
            x: l - BAND,
            y: t,
            w: BAND,
            h: b - t,
        },
        Rect {
            x: r,
            y: t,
            w: BAND,
            h: b - t,
        },
    ]
    .into_iter()
    .filter_map(|band| clip(band, monitor))
    .collect()
}

fn clip(a: Rect, b: Rect) -> Option<Rect> {
    let (x0, y0) = (a.x.max(b.x), a.y.max(b.y));
    let (x1, y1) = ((a.x + a.w).min(b.x + b.w), (a.y + a.h).min(b.y + b.h));
    (x1 > x0 && y1 > y0).then_some(Rect {
        x: x0,
        y: y0,
        w: x1 - x0,
        h: y1 - y0,
    })
}

/// Adds every second pixel of a 32-bit little-endian BGRX image to a gray-level histogram.
fn add_bgrx(data: &[u8], hist: &mut [u32; 256]) {
    for px in data.as_chunks::<4>().0.iter().step_by(2) {
        let (b, g, r) = (f64::from(px[0]), f64::from(px[1]), f64::from(px[2]));
        let gray = (0.2126 * r + 0.7152 * g + 0.0722 * b)
            .round()
            .clamp(0.0, 255.0) as usize;
        hist[gray] += 1;
    }
}

/// The 5th and 95th percentile gray levels, so a few stray pixels do not decide.
fn gray_range(hist: &[u32; 256]) -> Option<(f64, f64)> {
    let total: u64 = hist.iter().map(|&n| u64::from(n)).sum();
    if total == 0 {
        return None;
    }
    let level = |share: f64| {
        let want = (total as f64 * share).ceil().max(1.0) as u64;
        let mut seen = 0u64;
        for (gray, &n) in hist.iter().enumerate() {
            seen += u64::from(n);
            if seen >= want {
                return gray as f64 / 255.0;
            }
        }
        1.0
    };
    Some((level(0.05), level(0.95)))
}

/// Reads the desktop around Tokai's window. Blocking: call off the main thread.
/// X11 replies have no timeout and cannot be cancelled. A stalled X server
/// holds at most one worker here: the lock makes every other call return
/// `Unknown` at once, and the panel starts no new call while one hangs.
pub(crate) fn sample(app: &AppHandle) -> Backdrop {
    #[cfg(target_os = "linux")]
    {
        x11::sample(app)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Backdrop::Unsupported
    }
}

#[cfg(target_os = "linux")]
mod x11 {
    use super::{add_bgrx, bands, clip, gray_range, Backdrop, Rect};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Mutex, TryLockError};
    use tauri::{AppHandle, Manager};
    use x11rb::connection::Connection;
    use x11rb::errors::ReplyError;
    use x11rb::protocol::xproto::{ConnectionExt, ImageFormat, ImageOrder};
    use x11rb::protocol::ErrorKind;
    use x11rb::rust_connection::RustConnection;

    /// Set once this desktop has refused a reading for good.
    static UNSUPPORTED: AtomicBool = AtomicBool::new(false);
    /// One X connection, reused; holding the lock also means one reading at a time.
    static CONN: Mutex<Option<(RustConnection, usize)>> = Mutex::new(None);

    /// Tokai runs on XWayland under Wayland, and XWayland sees only X11 windows.
    fn wayland_session() -> bool {
        std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
            || std::env::var("XDG_SESSION_TYPE").is_ok_and(|v| v.eq_ignore_ascii_case("wayland"))
    }

    pub(super) fn sample(app: &AppHandle) -> Backdrop {
        if UNSUPPORTED.load(Ordering::Relaxed) || wayland_session() {
            UNSUPPORTED.store(true, Ordering::Relaxed);
            return Backdrop::Unsupported;
        }
        let Some(window) = app.get_webview_window("main") else {
            return Backdrop::Unknown;
        };
        if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
            return Backdrop::Hidden;
        }
        let (Ok(pos), Ok(size), Ok(Some(monitor))) = (
            window.outer_position(),
            window.outer_size(),
            window.current_monitor(),
        ) else {
            return Backdrop::Unknown;
        };
        let win = Rect {
            x: pos.x,
            y: pos.y,
            w: size.width as i32,
            h: size.height as i32,
        };
        let (mp, ms) = (monitor.position(), monitor.size());
        let screen = Rect {
            x: mp.x,
            y: mp.y,
            w: ms.width as i32,
            h: ms.height as i32,
        };
        let areas = bands(win, screen);
        if areas.is_empty() {
            return Backdrop::Unknown;
        }
        // Another reading is running: skip this one rather than queue behind it.
        let mut guard = match CONN.try_lock() {
            Ok(guard) => guard,
            Err(TryLockError::WouldBlock) => return Backdrop::Unknown,
            // A panic mid-read left the lock poisoned: the slot is still usable.
            Err(TryLockError::Poisoned(p)) => p.into_inner(),
        };
        if guard.is_none() {
            *guard = x11rb::connect(None).ok();
        }
        let Some((conn, screen_num)) = guard.as_ref() else {
            return Backdrop::Unknown;
        };
        match read(conn, *screen_num, &areas) {
            Ok(Some((lo, hi))) => Backdrop::Ok { lo, hi },
            Ok(None) => Backdrop::Unknown,
            Err(Refused) => {
                log!("[tokai] backdrop: this display refuses screen reads; keeping text readable for any desktop");
                UNSUPPORTED.store(true, Ordering::Relaxed);
                Backdrop::Unsupported
            }
            Err(Broken) => {
                *guard = None;
                Backdrop::Unknown
            }
        }
    }

    enum ReadError {
        /// The display will never allow it (rootless XWayland, odd pixel format).
        Refused,
        /// The connection failed; try a new one next time.
        Broken,
    }
    use ReadError::{Broken, Refused};

    fn read(
        conn: &RustConnection,
        screen_num: usize,
        areas: &[Rect],
    ) -> Result<Option<(f64, f64)>, ReadError> {
        let setup = conn.setup();
        let Some(screen) = setup.roots.get(screen_num) else {
            return Err(Refused);
        };
        let visual = screen
            .allowed_depths
            .iter()
            .flat_map(|d| d.visuals.iter())
            .find(|v| v.visual_id == screen.root_visual);
        let bgrx = setup.image_byte_order == ImageOrder::LSB_FIRST
            && visual.is_some_and(|v| {
                v.red_mask == 0xff_0000 && v.green_mask == 0xff00 && v.blue_mask == 0xff
            });
        // Monitor and root sizes can differ (scaling, transforms): a request past
        // the root is a BadMatch, which must mean "never readable", so clip first.
        let root = Rect {
            x: 0,
            y: 0,
            w: i32::from(screen.width_in_pixels),
            h: i32::from(screen.height_in_pixels),
        };
        let mut hist = [0u32; 256];
        for area in areas.iter().filter_map(|a| clip(*a, root)) {
            let reply = conn
                .get_image(
                    ImageFormat::Z_PIXMAP,
                    screen.root,
                    area.x as i16,
                    area.y as i16,
                    area.w as u16,
                    area.h as u16,
                    !0,
                )
                .map_err(|_| Broken)?
                .reply()
                .map_err(|e| match e {
                    ReplyError::X11Error(x) if x.error_kind == ErrorKind::Match => Refused,
                    _ => Broken,
                })?;
            let bpp = setup
                .pixmap_formats
                .iter()
                .find(|f| f.depth == reply.depth)
                .map(|f| f.bits_per_pixel);
            if !bgrx || bpp != Some(32) {
                return Err(Refused);
            }
            add_bgrx(&reply.data, &mut hist);
        }
        Ok(gray_range(&hist))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = Rect {
        x: 0,
        y: 0,
        w: 1920,
        h: 1080,
    };

    fn overlaps(a: Rect, b: Rect) -> bool {
        a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    }

    #[test]
    fn bands_never_cover_the_window_itself() {
        let win = Rect {
            x: 800,
            y: 300,
            w: 360,
            h: 480,
        };
        let got = bands(win, SCREEN);
        assert_eq!(got.len(), 4);
        for band in got {
            assert!(!overlaps(band, win), "{band:?} reads Tokai's own pixels");
            assert!(
                clip(band, SCREEN) == Some(band),
                "{band:?} leaves the monitor"
            );
        }
    }

    #[test]
    fn a_panel_in_the_corner_reads_only_the_sides_on_screen() {
        // Bottom-right, flush with the screen edge: no band below or to the right.
        let win = Rect {
            x: 1920 - 360,
            y: 1080 - 480,
            w: 360,
            h: 480,
        };
        let got = bands(win, SCREEN);
        assert_eq!(got.len(), 2, "{got:?}");
        assert!(got.iter().all(|b| !overlaps(*b, win)));
    }

    #[test]
    fn a_second_monitor_clips_to_its_own_area() {
        let right = Rect {
            x: 1920,
            y: 0,
            w: 1920,
            h: 1080,
        };
        let win = Rect {
            x: 1930,
            y: 20,
            w: 360,
            h: 480,
        };
        for band in bands(win, right) {
            assert!(band.x >= 1920, "{band:?} reads the other monitor");
        }
    }

    #[test]
    fn a_window_filling_its_monitor_has_nothing_to_read() {
        assert!(bands(SCREEN, SCREEN).is_empty());
    }

    #[test]
    fn gray_range_ignores_a_few_stray_pixels() {
        let mut hist = [0u32; 256];
        hist[255] = 1000; // white desktop
        hist[0] = 10; // a few dark pixels
        assert_eq!(gray_range(&hist), Some((1.0, 1.0)));
    }

    #[test]
    fn gray_range_spans_a_busy_backdrop() {
        let mut hist = [0u32; 256];
        hist[0] = 500;
        hist[255] = 500;
        assert_eq!(gray_range(&hist), Some((0.0, 1.0)));
    }

    #[test]
    fn no_pixels_is_no_reading() {
        assert_eq!(gray_range(&[0u32; 256]), None);
    }

    #[test]
    fn bgrx_pixels_become_gray_levels() {
        let mut hist = [0u32; 256];
        // Four pixels (every second counts): white, skipped, black, skipped.
        add_bgrx(
            &[255, 255, 255, 0, 9, 9, 9, 0, 0, 0, 0, 0, 9, 9, 9, 0],
            &mut hist,
        );
        assert_eq!((hist[255], hist[0], hist.iter().sum::<u32>()), (1, 1, 2));
        // Pure green is brighter than pure blue.
        let (mut g, mut b) = ([0u32; 256], [0u32; 256]);
        add_bgrx(&[0, 255, 0, 0], &mut g);
        add_bgrx(&[255, 0, 0, 0], &mut b);
        let level = |h: &[u32; 256]| h.iter().position(|&n| n > 0);
        assert!(level(&g) > level(&b));
    }

    #[test]
    fn readings_serialize_as_the_panel_expects() {
        let ok = serde_json::to_value(Backdrop::Ok { lo: 0.25, hi: 1.0 }).unwrap_or_default();
        assert_eq!(
            ok,
            serde_json::json!({ "state": "ok", "lo": 0.25, "hi": 1.0 })
        );
        let none = serde_json::to_value(Backdrop::Unsupported).unwrap_or_default();
        assert_eq!(none, serde_json::json!({ "state": "unsupported" }));
    }
}
