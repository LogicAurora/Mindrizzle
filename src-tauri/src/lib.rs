mod capture;
mod mdr_component_data;
pub mod mdr_file_cache;
mod mdr_file_dir;
mod mdr_file_op;
mod mdr_file_struct;
pub mod mdr_file_tar;
mod mdrf_open;
mod note_append;
mod open_note_registry;
mod settings_store;
mod system_theme;
mod utils;

use anyhow::Context;
use log::Record;
use log::info;
use std::fmt::Arguments;
use tauri_plugin_log::{
    RotationStrategy, Target, TargetKind, TimezoneStrategy, fern::FormatCallback, log::LevelFilter,
};
use tokio::fs;

tauri_cmd! {
    fn fetch_file_list(request: mdr_file_op::WorkspaceRequest) -> anyhow::Result<Vec<String>> {
        let mut file_list: Vec<String> = Vec::new();
        let directory = mdr_file_op::resolve_workspace_location(&request.workspace)?;
        for entry in std::fs::read_dir(&directory)
            .with_context(|| format!("读取笔记目录：{}", directory.display()))?
        {
            let entry = entry.context("读取笔记目录项")?;
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let is_mdr_file = path
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("mdrf"));
            if !is_mdr_file {
                continue;
            }
            if let Some(file_name) = path.file_stem().and_then(|name| name.to_str()) {
                file_list.push(file_name.to_string());
            }
        }
        file_list.sort();
        info!("读取笔记列表成功，共 {} 个文件", file_list.len());
        Ok(file_list)
    }
}

#[tauri::command]
async fn is_file_name_valid(request: mdr_file_op::IsFileNameAvailableRequest) -> bool {
    let location = mdr_file_op::NoteFileLocation::Workspace {
        file_name: request.file_name,
        workspace: request.workspace,
    };
    let Ok(location) = mdr_file_op::resolve_note_archive(&location) else {
        return false;
    };
    !fs::try_exists(location.archive).await.unwrap_or(false)
}

#[tauri::command]
fn print_main_webview(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|error| error.to_string())
}

tauri_cmd! {
    fn save_export_file(path: String, content: String) -> anyhow::Result<()> {
        let target = std::path::PathBuf::from(&path);
        if !target.is_absolute() || target.file_name().is_none() {
            anyhow::bail!("导出路径必须带文件名的绝对路径");
        }
        let parent = target.parent().context("导出路径缺少父目录")?;
        if !parent.is_dir() {
            anyhow::bail!("导出目录不存在：{}", parent.display());
        }
        std::fs::write(&target, content.as_bytes())
            .with_context(|| format!("写入导出文件：{}", target.display()))?;
        info!("导出文件已保存：{}", target.display());
        Ok(())
    }
}

use tauri::{Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

const MAIN_WINDOW_LABEL: &str = "main";
const MAIN_CLOSE_REQUESTED_EVENT: &str = "main-close-requested";

// 通道清单放 main 的 channel/ 下：固定 tag 的锚点 release 会一直占着 tag 与 release 列表
const CHANNEL_MANIFEST_ROOT: &str =
    "https://raw.githubusercontent.com/LogicAurora/Mindrizzle/main/channel";

fn endpoint_for(channel: &str) -> String {
    match channel {
        "alpha" => format!("{CHANNEL_MANIFEST_ROOT}/alpha-latest.json"),
        "beta" => format!("{CHANNEL_MANIFEST_ROOT}/beta-latest.json"),
        _ => format!("{CHANNEL_MANIFEST_ROOT}/stable-latest.json"),
    }
}

// 内置更新靠打包器写入的 bundle 类型挑安装器：deb/rpm/AppImage 都被 tauri bundler 打过标记，pacman 包是裸二进制，标记为空
fn can_self_update() -> bool {
    !tauri::is_dev() && tauri::utils::platform::bundle_type().is_some()
}

fn create_capture_windows(app: &mut tauri::App) -> tauri::Result<()> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    const FLOAT_WINDOW_SIZE: f64 = 52.0;
    const FLOAT_WINDOW_EDGE_MARGIN: f64 = 4.0;

    let float = WebviewWindowBuilder::new(app, "float", WebviewUrl::App("float.html".into()))
        .title("Mindrizzle Capture")
        .inner_size(FLOAT_WINDOW_SIZE, FLOAT_WINDOW_SIZE)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()?;
    capture::ensure_window_skips_taskbar(&float, "截图悬浮窗");
    if let Ok(monitors) = xcap::Monitor::all()
        && let Some(monitor) = monitors
            .iter()
            .find(|monitor| monitor.is_primary().unwrap_or(false))
    {
        let scale_factor = f64::from(monitor.scale_factor().unwrap_or(1.0));
        let inset = ((FLOAT_WINDOW_SIZE + FLOAT_WINDOW_EDGE_MARGIN) * scale_factor).round() as i32;
        let x = monitor.x().unwrap_or(0) + monitor.width().unwrap_or(0) as i32 - inset;
        let y = monitor.y().unwrap_or(0) + monitor.height().unwrap_or(0) as i32 - inset;
        let _ = float.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            x, y,
        )));
    }
    let capture_window =
        WebviewWindowBuilder::new(app, "capture", WebviewUrl::App("capture.html".into()))
            .title("截图速记")
            .fullscreen(true)
            .resizable(false)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()?;
    capture::ensure_window_skips_taskbar(&capture_window, "截图窗口");
    Ok(())
}

fn handle_main_close_request(app: &tauri::AppHandle, event: &tauri::RunEvent) {
    if let tauri::RunEvent::WindowEvent { label, event, .. } = event
        && label == MAIN_WINDOW_LABEL
        && let tauri::WindowEvent::CloseRequested { api, .. } = event
    {
        api.prevent_close();
        if let Err(error) = app.emit(MAIN_CLOSE_REQUESTED_EVENT, ()) {
            log::error!("通知主窗口关闭选项失败：{error}");
        }
    }
}

#[tauri::command]
fn supports_self_update() -> bool {
    can_self_update()
}

// 更新日志随清单的 notes 一起下发给前端展示
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AvailableUpdate {
    version: String,
    current_version: String,
    notes: Option<String>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase", tag = "stage")]
enum UpdateProgress {
    Downloading { downloaded: u64, total: Option<u64> },
    Installing,
}

const UPDATE_PROGRESS_EVENT: &str = "update-progress";

#[tauri::command]
async fn check_update(
    app: tauri::AppHandle,
    channel: String,
) -> Result<Option<AvailableUpdate>, String> {
    if !can_self_update() {
        return Err("当前安装方式不支持应用内更新，请通过系统包管理器升级".into());
    }
    let updater = app
        .updater_builder()
        .endpoints(vec![
            url::Url::parse(&endpoint_for(&channel)).map_err(|e| e.to_string())?,
        ])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;

    match updater.check().await {
        Ok(Some(update)) => Ok(Some(AvailableUpdate {
            version: update.version,
            current_version: update.current_version,
            notes: update.body,
        })),
        Ok(None) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle, channel: String) -> Result<(), String> {
    if !can_self_update() {
        return Err("当前安装方式不支持应用内更新，请通过系统包管理器升级".into());
    }
    let updater = app
        .updater_builder()
        .endpoints(vec![
            url::Url::parse(&endpoint_for(&channel)).map_err(|e| e.to_string())?,
        ])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;

    match updater.check().await {
        Ok(Some(update)) => {
            let progress_app = app.clone();
            let finish_app = app.clone();
            let mut downloaded: u64 = 0;
            update
                .download_and_install(
                    |chunk_length, total| {
                        downloaded += chunk_length as u64;
                        let _ = progress_app.emit(
                            UPDATE_PROGRESS_EVENT,
                            UpdateProgress::Downloading { downloaded, total },
                        );
                    },
                    || {
                        let _ = finish_app.emit(UPDATE_PROGRESS_EVENT, UpdateProgress::Installing);
                    },
                )
                .await
                .map_err(|e| e.to_string())
        }
        Ok(None) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 环境变量必须在 GTK/WebKitGTK 初始化前写入
    settings_store::apply_startup_env();

    // 清扫历史退出残留的孤儿缓存目录；启动早期本进程尚未创建缓存，删除安全
    mdr_file_cache::cleanup_orphan_caches();

    let log_level = if tauri::is_dev() {
        LevelFilter::Trace
    } else {
        LevelFilter::Info
    };
    let custom_format = |out: FormatCallback<'_>, args: &Arguments<'_>, record: &Record<'_>| {
        out.finish(format_args!(
            "[{}] [{}@{}:{}] [{}] {}",
            chrono::Local::now().format("%Y-%m-%d %H:%M:%S"),
            record.target(),
            record.file().unwrap_or("?"),
            record.line().unwrap_or(0),
            record.level(),
            args.to_string().rsplit_once("] ").unwrap().1 //FIXME: Tauri日志插件不符合预期，会输出默认日志格式，使格式重复
        ))
    };
    tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            mdrf_open::handle_args(app, argv);
        }))
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            app.handle().plugin(tauri_plugin_process::init())?;
            create_capture_windows(app)?;
            app.manage(capture::PendingCaptureFrame::default());
            if let Err(error) = capture::register_shortcut(app.handle(), "Alt+Shift+S") {
                log::warn!("全局快捷键不可用：{error}");
                let _ = app.handle().emit("capture-shortcut-unavailable", error);
            }
            // 首次启动的关联文件不会走单实例回调，必须自己读命令行
            mdrf_open::handle_launch_args(app.handle());
            Ok(())
        })
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log_level)
                .targets([
                    Target::new(TargetKind::Stdout).format(custom_format), //FIXME: Tauri日志插件不符合预期，必须手动在target内设置格式
                    Target::new(TargetKind::Webview).format(custom_format),
                    Target::new(TargetKind::LogDir { file_name: None }).format(custom_format),
                ])
                .timezone_strategy(TimezoneStrategy::UseLocal)
                .max_file_size(1_000_000)
                .rotation_strategy(RotationStrategy::KeepOne)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            fetch_file_list,
            is_file_name_valid,
            print_main_webview,
            save_export_file,
            supports_self_update,
            check_update,
            install_update,
            mdr_file_op::get_mdr_file_meta,
            mdr_file_op::get_mdr_file_body,
            mdr_file_op::set_mdr_file_body,
            mdr_file_op::commit_screenshot,
            capture::start_screenshot_session,
            capture::take_pending_capture_frame,
            capture::finish_screenshot_session,
            capture::notify_screenshot_inserted,
            capture::set_screenshot_shortcut,
            open_note_registry::report_open_note,
            mdr_file_op::set_mdr_file_meta,
            mdr_file_op::create_mdr_file,
            mdr_file_op::move_mdr_file,
            mdr_file_op::delete_mdrf_file,
            mdr_file_op::copy_mdrf_file,
            mdr_file_op::save_mdr_file_as,
            mdr_file_op::reset_default_draft,
            mdr_file_op::rename_mdrf_file,
            mdr_component_data::list_component_data_files,
            mdr_component_data::read_component_data_file,
            mdr_component_data::write_component_data_file,
            mdr_component_data::delete_component_data_file,
            mdr_component_data::component_data_file_exists,
            mdr_component_data::export_component_data_file,
            settings_store::get_setting,
            settings_store::set_setting,
            settings_store::remove_setting,
            system_theme::get_wallpaper_primary_color,
            mdrf_open::take_pending_open_file
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            handle_main_close_request(app, &event);
            mdrf_open::handle_run_event(app, &event);
        });
}
