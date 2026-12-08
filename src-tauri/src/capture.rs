use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ExtendedColorType, ImageEncoder, RgbaImage, imageops};
use serde::Serialize;
use std::io::Cursor;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use xcap::Monitor;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MonitorFrame {
    id: u32,
    name: String,
    is_primary: bool,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale_factor: f32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CaptureFrame {
    id: u64,
    png_base64: String,
    mode: String,
    width: u32,
    height: u32,
    origin_x: i32,
    origin_y: i32,
    monitors: Vec<MonitorFrame>,
}

#[derive(Default)]
pub(crate) struct PendingCaptureFrame {
    frame: Mutex<Option<CaptureFrame>>,
    restore_float: AtomicBool,
}

static SCREENSHOT_SHORTCUT: LazyLock<Mutex<String>> =
    LazyLock::new(|| Mutex::new("Alt+Shift+S".to_string()));
static SHORTCUT_AVAILABLE: AtomicBool = AtomicBool::new(false);
static NEXT_CAPTURE_ID: AtomicU64 = AtomicU64::new(1);

#[tauri::command]
pub async fn start_screenshot_session(app: AppHandle, mode: Option<String>) -> Result<(), String> {
    let capture_window = app
        .get_webview_window("capture")
        .ok_or_else(|| "截图编辑窗口未创建".to_string())?;
    capture_window.hide().map_err(|error| error.to_string())?;
    let float = app.get_webview_window("float");
    let restore_float = if let Some(window) = &float {
        let is_visible = window.is_visible().map_err(|error| error.to_string())?;
        if is_visible {
            window.hide().map_err(|error| error.to_string())?;
        }
        is_visible
    } else {
        false
    };
    app.state::<PendingCaptureFrame>()
        .restore_float
        .store(restore_float, Ordering::Release);
    let mode = normalize_capture_mode(mode.as_deref());
    let captures = tauri::async_runtime::spawn_blocking(capture_monitors)
        .await
        .map_err(|error| error.to_string())
        .and_then(|frame| frame);
    let captures = match captures {
        Ok(captures) => captures,
        Err(error) => {
            restore_failed_capture(&app, &capture_window);
            return Err(error);
        }
    };
    let _ = capture_window.emit("capture-loading", ());
    ensure_window_skips_taskbar(&capture_window, "截图窗口");
    if let Err(error) = capture_window.show() {
        restore_failed_capture(&app, &capture_window);
        return Err(error.to_string());
    }
    if let Err(error) = capture_window.set_focus() {
        restore_failed_capture(&app, &capture_window);
        return Err(error.to_string());
    }
    let frame = tauri::async_runtime::spawn_blocking(move || compose_frame(captures, mode))
        .await
        .map_err(|error| error.to_string())
        .and_then(|frame| frame);
    let frame = match frame {
        Ok(frame) => frame,
        Err(error) => {
            restore_failed_capture(&app, &capture_window);
            return Err(error);
        }
    };
    *app.state::<PendingCaptureFrame>()
        .frame
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(frame.clone());
    let _ = capture_window.emit("capture-frame", frame);
    Ok(())
}

#[tauri::command]
pub fn take_pending_capture_frame(state: State<'_, PendingCaptureFrame>) -> Option<CaptureFrame> {
    state
        .frame
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .take()
}

#[tauri::command]
pub fn finish_screenshot_session(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("capture") {
        window.hide().map_err(|error| error.to_string())?;
    }
    restore_float_window(&app)
}

fn restore_float_window(app: &AppHandle) -> Result<(), String> {
    let should_show = app
        .state::<PendingCaptureFrame>()
        .restore_float
        .swap(false, Ordering::AcqRel);
    if !should_show {
        return Ok(());
    }
    if let Some(window) = app.get_webview_window("float") {
        ensure_window_skips_taskbar(&window, "截图悬浮窗");
        window.show().map_err(|error| error.to_string())?;
        return Ok(());
    }
    Err("截图悬浮窗未创建".into())
}

pub(crate) fn ensure_window_skips_taskbar(window: &tauri::WebviewWindow, name: &str) {
    if let Err(error) = window.set_skip_taskbar(true) {
        log::warn!("设置{name}跳过任务栏失败：{error}");
    }
}

fn restore_failed_capture(app: &AppHandle, window: &tauri::WebviewWindow) {
    if let Err(error) = window.hide() {
        log::error!("关闭截图窗口失败：{error}");
    }
    if let Err(error) = restore_float_window(app) {
        log::error!("恢复截图悬浮窗失败：{error}");
    }
}

#[tauri::command]
pub fn notify_screenshot_inserted(app: AppHandle, note_title: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title("Mindrizzle")
        .body(format!("已插入「{note_title}」"))
        .show()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn set_screenshot_shortcut(app: AppHandle, accelerator: String) -> Result<(), String> {
    let accelerator = accelerator.trim();
    if accelerator.is_empty() {
        return Err("快捷键不能为空".into());
    }
    let mut current = SCREENSHOT_SHORTCUT
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if *current == accelerator && SHORTCUT_AVAILABLE.load(Ordering::Acquire) {
        return Ok(());
    }
    let shortcuts = app.global_shortcut();
    let previous = current.clone();
    let was_available = SHORTCUT_AVAILABLE.load(Ordering::Acquire);
    let _ = shortcuts.unregister(previous.as_str());
    if let Err(error) = register_shortcut(&app, accelerator) {
        if was_available && previous != accelerator {
            let _ = register_shortcut(&app, &previous);
        }
        return Err(error);
    }
    *current = accelerator.to_string();
    Ok(())
}

pub(crate) fn register_shortcut(app: &AppHandle, accelerator: &str) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(accelerator, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                tauri::async_runtime::spawn(start_from_shortcut(app.clone()));
            }
        })
        .map_err(|error| error.to_string())?;
    SHORTCUT_AVAILABLE.store(true, Ordering::Release);
    Ok(())
}

pub(crate) async fn start_from_shortcut(app: AppHandle) {
    if let Err(error) = start_screenshot_session(app.clone(), None).await {
        log::error!("全局快捷键启动截图失败：{error}");
        if let Some(window) = app.get_webview_window("float") {
            ensure_window_skips_taskbar(&window, "截图悬浮窗");
            let _ = window.show();
            let _ = window.emit("capture-error", error);
        }
    }
}

fn capture_monitors() -> Result<Vec<(MonitorFrame, RgbaImage)>, String> {
    let monitor_ids = Monitor::all()
        .map_err(|error| error.to_string())?
        .iter()
        .map(|monitor| monitor.id().map_err(|error| error.to_string()))
        .collect::<Result<Vec<_>, _>>()?;
    if monitor_ids.is_empty() {
        return Err("没有检测到可截图的显示器".into());
    }
    std::thread::scope(|scope| {
        let workers = monitor_ids
            .into_iter()
            .map(|id| scope.spawn(move || capture_monitor_by_id(id)))
            .collect::<Vec<_>>();
        workers
            .into_iter()
            .map(|worker| {
                worker
                    .join()
                    .map_err(|_| "显示器截图线程异常".to_string())?
            })
            .collect::<Result<Vec<_>, String>>()
    })
}

// xcap 的 Monitor 在 Windows 上内含 HMONITOR 原始指针，既非 Send 也非 Sync，不能跨线程传递，
// 所以各线程按 id 自行枚举一次显示器，只按 id 做匹配
fn capture_monitor_by_id(id: u32) -> Result<(MonitorFrame, RgbaImage), String> {
    let monitors = Monitor::all().map_err(|error| error.to_string())?;
    let monitor = monitors
        .iter()
        .find(|monitor| monitor.id().ok() == Some(id))
        .ok_or_else(|| format!("显示器 {id} 已断开"))?;
    capture_monitor(monitor)
}

fn capture_monitor(monitor: &Monitor) -> Result<(MonitorFrame, RgbaImage), String> {
    let frame = MonitorFrame {
        id: monitor.id().map_err(|error| error.to_string())?,
        name: monitor.friendly_name().map_err(|error| error.to_string())?,
        is_primary: monitor.is_primary().map_err(|error| error.to_string())?,
        x: monitor.x().map_err(|error| error.to_string())?,
        y: monitor.y().map_err(|error| error.to_string())?,
        width: monitor.width().map_err(|error| error.to_string())?,
        height: monitor.height().map_err(|error| error.to_string())?,
        scale_factor: monitor.scale_factor().map_err(|error| error.to_string())?,
    };
    let image = monitor.capture_image().map_err(|error| error.to_string())?;
    Ok((frame, image))
}

fn compose_frame(
    captures: Vec<(MonitorFrame, RgbaImage)>,
    mode: String,
) -> Result<CaptureFrame, String> {
    let left = captures.iter().map(|(frame, _)| frame.x).min().unwrap_or(0);
    let top = captures.iter().map(|(frame, _)| frame.y).min().unwrap_or(0);
    let right = captures
        .iter()
        .map(|(frame, _)| i64::from(frame.x) + i64::from(frame.width))
        .max()
        .unwrap_or(0);
    let bottom = captures
        .iter()
        .map(|(frame, _)| i64::from(frame.y) + i64::from(frame.height))
        .max()
        .unwrap_or(0);
    let width = u32::try_from(right - i64::from(left)).map_err(|error| error.to_string())?;
    let height = u32::try_from(bottom - i64::from(top)).map_err(|error| error.to_string())?;
    if u64::from(width) * u64::from(height) * 4 > 512 * 1024 * 1024 {
        return Err("多显示器截图超过内存安全上限".into());
    }
    let mut composite = RgbaImage::new(width, height);
    let mut frames = Vec::with_capacity(captures.len());
    for (frame, image) in captures {
        imageops::overlay(
            &mut composite,
            &image,
            i64::from(frame.x) - i64::from(left),
            i64::from(frame.y) - i64::from(top),
        );
        frames.push(frame);
    }
    let mut png = Cursor::new(Vec::new());
    PngEncoder::new_with_quality(&mut png, CompressionType::Fast, FilterType::NoFilter)
        .write_image(composite.as_raw(), width, height, ExtendedColorType::Rgba8)
        .map_err(|error| error.to_string())?;
    Ok(CaptureFrame {
        id: NEXT_CAPTURE_ID.fetch_add(1, Ordering::Relaxed),
        png_base64: STANDARD.encode(png.into_inner()),
        mode,
        width,
        height,
        origin_x: left,
        origin_y: top,
        monitors: frames,
    })
}

fn normalize_capture_mode(mode: Option<&str>) -> String {
    match mode {
        Some("full") => "full".into(),
        Some("previous") => "previous".into(),
        _ => "select".into(),
    }
}
