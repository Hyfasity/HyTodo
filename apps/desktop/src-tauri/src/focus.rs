//! The pomodoro's floating window: what is left of the stretch, where it is, out of the way at the
//! screen's right edge as a bar, or open as a small card you can move. It reads and writes the same
//! drawing of the timer as the page does (`nexttodo.focus` in the web app's storage), so the main
//! window and this one are the same timer, whichever started it. See docs/desktop.md#番茄钟浮窗.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "focus";

/// The card's size, the bar's width, and how much of the work area's height the bar takes, in
/// logical pixels and as a share.
const WIDTH: f64 = 216.0;
const HEIGHT: f64 = 124.0;
const BAR: f64 = 12.0;
const BAR_SHARE: f64 = 0.38;
const MARGIN: f64 = 20.0;

/// Where it was, at the scale of the screen it was on, and whether it was left as a bar.
#[derive(Clone, Copy, Serialize, Deserialize)]
struct Frame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    scale: f64,
}

#[derive(Clone, Copy, Serialize, Deserialize, Default)]
struct Kept {
    frame: Option<Frame>,
    docked: bool,
}

// Two commands at once would place and size the same window.
static TURN: Mutex<()> = Mutex::new(());

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("focus.json"))
}

fn kept(app: &AppHandle) -> Kept {
    std::fs::read(file(app).unwrap_or_default())
        .ok()
        .and_then(|json| serde_json::from_slice(&json).ok())
        .unwrap_or_default()
}

fn keep(app: &AppHandle, kept: Kept) {
    if let Ok(file) = file(app) {
        let part = file.with_extension("json.part");
        let _ = std::fs::create_dir_all(file.parent().unwrap_or(&file))
            .and_then(|()| std::fs::write(&part, serde_json::to_vec(&kept).unwrap_or_default()))
            .and_then(|()| std::fs::rename(&part, &file));
    }
}

/// The work area of the screen the card is on, in logical pixels: the main one's.
fn area(app: &AppHandle) -> (f64, f64, f64, f64, f64) {
    let Some(screen) = app.primary_monitor().ok().flatten() else { return (0.0, 0.0, 1440.0, 900.0, 1.0) };
    let scale = screen.scale_factor();
    let area = screen.work_area();
    (f64::from(area.position.x) / scale, f64::from(area.position.y) / scale, f64::from(area.size.width) / scale, f64::from(area.size.height) / scale, scale)
}

/// The card where it was left, or against the right edge, a little above the middle.
fn expanded(app: &AppHandle, kept: Kept) -> Frame {
    let (left, top, across, down, scale) = area(app);
    kept.frame.filter(|f| f.scale == scale).unwrap_or(Frame {
        x: left + across - WIDTH - MARGIN,
        y: top + down * 0.28,
        width: WIDTH,
        height: HEIGHT,
        scale,
    })
}

/// The bar: against the right edge, as tall a share of the work area, in its middle.
fn bar_at(app: &AppHandle) -> Frame {
    let (left, top, across, down, scale) = area(app);
    let height = (down * BAR_SHARE).max(120.0);
    Frame { x: left + across - BAR, y: top + (down - height) / 2.0, width: BAR, height, scale }
}

fn put(window: &WebviewWindow, frame: Frame) -> tauri::Result<()> {
    window.set_size(LogicalSize::new(frame.width.max(BAR), frame.height))?;
    window.set_position(LogicalPosition::new(frame.x, frame.y))
}

/// Opens it: made the first time, then shown where it was left.
#[tauri::command]
pub async fn show_focus(app: AppHandle) -> Result<(), String> {
    let _turn = TURN.lock().unwrap();
    let kept = kept(&app);
    match app.get_webview_window(LABEL) {
        Some(window) => {
            let frame = if kept.docked { bar_at(&app) } else { expanded(&app, kept) };
            let _ = put(&window, frame);
            window.show().map_err(|e| e.to_string())?;
            Ok(())
        }
        None => build(&app, if kept.docked { bar_at(&app) } else { expanded(&app, kept) })
            .map_err(|e| format!("打开番茄钟浮窗失败：{e}")),
    }
}

fn build(app: &AppHandle, frame: Frame) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::default())
        .title("HyTodo")
        .inner_size(frame.width, frame.height)
        .position(frame.x, frame.y)
        .decorations(false)
        .shadow(true)
        // The page draws the card, its corners and, as a bar, its edge.
        .transparent(true)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        // Opened to be looked at, not to take the typing from the app behind it.
        .focused(false)
        .disable_drag_drop_handler();
    let window = crate::links(window).build()?;
    // On Windows a window made in a command never shows while the command is synchronous; this one
    // is made from a command, so it is shown here, once.
    let _ = window.show();
    Ok(())
}

/// Whether it is drawn up as a bar: the page draws itself to match as it opens.
#[tauri::command]
pub fn focus_docked(app: AppHandle) -> bool {
    kept(&app).docked
}

/// Hides it: closed from the page, or from the tray. The timer goes on either way.
#[tauri::command]
pub async fn hide_focus(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.hide();
    }
    Ok(())
}

/// Draws it up as a bar against the right edge, or opens the card again where it was.
#[tauri::command]
pub async fn dock_focus(app: AppHandle, docked: bool) -> Result<(), String> {
    let _turn = TURN.lock().unwrap();
    let Some(window) = app.get_webview_window(LABEL) else { return Ok(()) };
    let mut kept = kept(&app);
    if docked {
        // Where it is now, to open again there.
        if let Some(frame) = frame_of(&window) {
            kept.frame = Some(frame);
        }
        kept.docked = true;
        let bar = bar_at(&app);
        keep(&app, kept);
        put(&window, bar).map_err(|e| e.to_string())
    } else {
        kept.docked = false;
        let card = expanded(&app, kept);
        keep(&app, kept);
        put(&window, card).map_err(|e| e.to_string())
    }
}

/// Where the card was left, once it is moved or resized.
pub fn moved(window: &tauri::Window) {
    if window.label() != LABEL {
        return;
    }
    let mut kept = kept(window.app_handle());
    // The bar has no place of its own: it is always at the edge.
    if kept.docked {
        return;
    }
    if let Some(frame) = window_frame(window) {
        kept.frame = Some(frame);
        keep(window.app_handle(), kept);
    }
}

/// The same, for the bare window the window events hand over.
fn window_frame(window: &tauri::Window) -> Option<Frame> {
    let (at, size, scale) = (window.outer_position().ok()?, window.inner_size().ok()?, window.scale_factor().ok()?);
    let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    Some(Frame { x: at.x, y: at.y, width: size.width, height: size.height, scale })
}

/// None once it has closed.
fn frame_of(window: &tauri::WebviewWindow) -> Option<Frame> {
    let (at, size, scale) = (window.outer_position().ok()?, window.inner_size().ok()?, window.scale_factor().ok()?);
    let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    Some(Frame { x: at.x, y: at.y, width: size.width, height: size.height, scale })
}

/// Read at startup: the bar shows again if it was left showing.
pub fn start(app: &AppHandle) {
    let kept = kept(app);
    if !kept.docked {
        return;
    }
    if let Err(e) = build(app, bar_at(app)) {
        tracing::warn!("番茄钟浮窗没有打开：{e}");
    }
}
