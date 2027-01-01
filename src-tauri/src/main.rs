#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// main.rs
// Backend Tauri AkariuPost: profil brand tiga channel + dashboard.
// Tahap 1: Threads (terbukti live). Tahap 2: Instagram aktif.
// Tahap 3: Facebook Halaman.

use serde::{Deserialize, Serialize};
use std::fs;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

// ====== SCRIPT DIEMBED LANGSUNG KE DALAM APLIKASI ======
const SCRIPT_THREAD_POSTER: &str = include_str!("../scripts/thread-poster.js");
const SCRIPT_REPLY_CHECKER: &str = include_str!("../scripts/reply-checker.js");
const SCRIPT_COMMENT_RESPONDER: &str = include_str!("../scripts/comment-responder.js");
const SCRIPT_REFRESH_TOKEN: &str = include_str!("../scripts/refresh-token.js");
const SCRIPT_REPLY_MANUAL: &str = include_str!("../scripts/reply-manual.js");
const SCRIPT_IG_POSTER: &str = include_str!("../scripts/ig-poster.js");
const SCRIPT_IG_RESPONDER: &str = include_str!("../scripts/ig-responder.js");
const SCRIPT_IG_REFRESH_TOKEN: &str = include_str!("../scripts/ig-refresh-token.js");
const SCRIPT_FB_POSTER: &str = include_str!("../scripts/fb-poster.js");
const SCRIPT_FB_RESPONDER: &str = include_str!("../scripts/fb-responder.js");
const SCRIPT_FB_LINK_COMMENTER: &str = include_str!("../scripts/fb-link-commenter.js");
const SCRIPT_QUEUE_ORDER: &str = include_str!("../scripts/queue-order.js");
const SCRIPT_TRIGGER_RULES: &str = include_str!("../scripts/trigger-rules.json");
const SCRIPT_PACKAGE_JSON: &str = include_str!("../scripts/package.json");

// ====== STRUKTUR DATA ======

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)] // Mencegah error jika baca file versi lama tanpa "r2"
struct R2Config {
    account_id: String,
    access_key_id: String,
    secret_access_key: String,
    bucket_name: String,
    public_url_base: String,
}

// Satu profil = satu brand dengan tiga channel (Threads, Instagram,
// Facebook Halaman). Tiap channel boleh memakai akun yang berbeda.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct ChannelAccount {
    enabled: bool,
    user_id: String,
    access_token: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct FacebookChannel {
    enabled: bool,
    page_id: String,
    page_access_token: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct Channels {
    threads: ChannelAccount,
    instagram: ChannelAccount,
    facebook: FacebookChannel,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct ThreadsSchedule {
    poster_times: Vec<String>,
    reply_checker_interval_minutes: u32,
    comment_responder_interval_minutes: u32,
    refresh_token_day: String,
    refresh_token_time: String,
}

// Jadwal channel non-Threads (Instagram, Facebook). Responder IG/FB
// mengikuti sakelar AI per platform + interval comment responder
// Threads, jadi tidak ada field interval terpisah di sini. Facebook
// tidak memakai refresh token (Page token long-lived tidak kedaluwarsa
// sendiri), field refresh-nya dibiarkan kosong.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct ChannelSchedule {
    poster_times: Vec<String>,
    refresh_token_day: String,
    refresh_token_time: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct Schedules {
    threads: ThreadsSchedule,
    instagram: ChannelSchedule,
    facebook: ChannelSchedule,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct Profile {
    id: String,
    name: String,
    channels: Channels,
    r2: R2Config,
    gemini_api_keys: Vec<String>,
    ai_reply_enabled: bool,
    // Sakelar balasan AI per platform (v0.3.0). Profil lama belum punya
    // field ini: None berarti mengikuti ai_reply_enabled bersama.
    ai_reply_threads_enabled: Option<bool>,
    ai_reply_instagram_enabled: Option<bool>,
    ai_reply_facebook_enabled: Option<bool>,
    #[serde(default)]
    ai_emoji_reply: bool,
    queue_folder: String,
    posted_folder: String,
    node_exe_path: String,
    project_folder: String,
    schedule: Schedules,
    ai_style_preset: String,
    ai_max_sentences: u32,
    ai_custom_instruction: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct ProfilesStore {
    profiles: Vec<Profile>,
    active_profile_id: String,
}

#[derive(Serialize, Clone)]
struct ProfileSummary {
    id: String,
    name: String,
}

// Struct untuk dikirim ke UI React (Data Dashboard)
#[derive(Serialize)]
struct DashboardState {
    last_post_id: Option<String>,
    last_post_type: Option<String>,
    last_post_time: Option<String>,
    queue_count: usize,
    next_in_queue: Option<String>,
    ig_last_post_id: Option<String>,
    ig_last_post_type: Option<String>,
    ig_last_post_time: Option<String>,
    ig_queue_count: usize,
    ig_next_in_queue: Option<String>,
    fb_last_post_id: Option<String>,
    fb_last_post_type: Option<String>,
    fb_last_post_time: Option<String>,
    fb_queue_count: usize,
    fb_next_in_queue: Option<String>,
    // Untuk tab Kalender: antrean terurut manual > manifest > nomor paket.
    queue_threads: Vec<QueueEntry>,
    queue_instagram: Vec<QueueEntry>,
    queue_facebook: Vec<QueueEntry>,
    posted_threads: Vec<PostedEntry>,
    posted_instagram: Vec<PostedEntry>,
    posted_facebook: Vec<PostedEntry>,
}

#[derive(Serialize, Clone)]
struct QueueEntry {
    name: String,
    content_type: String,
    target_date: Option<String>,
    status: String, // "antre" atau "dobel"
    order_source: String, // "manual", "manifest", atau "nomor"
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct QueueManifestEntry {
    name: String,
    #[serde(rename = "type")]
    content_type: String,
    #[serde(rename = "targetDate")]
    target_date: String,
    manifest: String,
    order: i64,
    seq: i64,
    #[serde(rename = "importedAt")]
    imported_at: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct ImportedManifest {
    file: String,
    hash: String,
    #[serde(rename = "importedAt")]
    imported_at: String,
    #[serde(rename = "archivedTo")]
    archived_to: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct QueueChannelState {
    #[serde(rename = "manualOrder")]
    manual_order: Vec<String>,
    #[serde(rename = "manifestEntries")]
    manifest_entries: Vec<QueueManifestEntry>,
    #[serde(rename = "importedManifests")]
    imported_manifests: Vec<ImportedManifest>,
    #[serde(rename = "nextSeq")]
    next_seq: i64,
}

impl Default for QueueChannelState {
    fn default() -> Self {
        Self { manual_order: Vec::new(), manifest_entries: Vec::new(), imported_manifests: Vec::new(), next_seq: 1 }
    }
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct QueueOrderChannels {
    threads: QueueChannelState,
    instagram: QueueChannelState,
    facebook: QueueChannelState,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
struct QueueOrderState {
    version: u32,
    channels: QueueOrderChannels,
}

impl Default for QueueOrderState {
    fn default() -> Self { Self { version: 1, channels: QueueOrderChannels::default() } }
}

#[derive(Serialize, Clone)]
struct PostedEntry {
    name: Option<String>,
    post_id: Option<String>,
    post_type: Option<String>,
    posted_at: Option<String>,
}

impl Profile {
    fn ai_reply_threads(&self) -> bool {
        self.ai_reply_threads_enabled.unwrap_or(self.ai_reply_enabled)
    }
    fn ai_reply_instagram(&self) -> bool {
        self.ai_reply_instagram_enabled.unwrap_or(self.ai_reply_enabled)
    }
    fn ai_reply_facebook(&self) -> bool {
        self.ai_reply_facebook_enabled.unwrap_or(self.ai_reply_enabled)
    }
}

fn new_profile_id() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("p{millis}")
}

fn default_profile(name: &str) -> Profile {
    let mut p = Profile::default();
    p.id = new_profile_id();
    p.name = name.to_string();
    p.gemini_api_keys = vec!["".to_string()];
    p.channels.threads.enabled = true;
    p.schedule.threads.poster_times = vec!["07:00".to_string()];
    p.schedule.threads.reply_checker_interval_minutes = 5;
    p.schedule.threads.comment_responder_interval_minutes = 15;
    p.schedule.threads.refresh_token_day = "MON".to_string();
    p.schedule.threads.refresh_token_time = "03:00".to_string();
    p.schedule.instagram.poster_times = vec!["08:00".to_string()];
    p.schedule.instagram.refresh_token_day = "MON".to_string();
    // Beda jam dari refresh Threads agar dua script tidak menulis .env bersamaan.
    p.schedule.instagram.refresh_token_time = "03:30".to_string();
    p.schedule.facebook.poster_times = vec!["09:00".to_string()];
    p.ai_style_preset = "ramah_sopan".to_string();
    p.ai_max_sentences = 2;
    p
}

fn slugify(input: &str) -> String {
    let cleaned: String = input
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    if cleaned.is_empty() {
        "profil".to_string()
    } else {
        cleaned
    }
}

// ====================================================
// PENYIMPANAN profiles.json
// ====================================================

fn profiles_file_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Gagal menemukan folder data aplikasi: {e}"))?;

    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Gagal membuat folder data: {e}"))?;
    }

    Ok(dir.join("profiles.json"))
}

fn read_store(app: &tauri::AppHandle) -> Result<ProfilesStore, String> {
    let path = profiles_file_path(app)?;

    if !path.exists() {
        let default = default_profile("Profil 1");
        let store = ProfilesStore {
            active_profile_id: default.id.clone(),
            profiles: vec![default],
        };
        write_store(app, &store)?;
        return Ok(store);
    }

    let content = fs::read_to_string(&path).map_err(|e| format!("Gagal membaca profiles.json: {e}"))?;
    serde_json::from_str(&content).map_err(|e| format!("profiles.json rusak/tidak valid: {e}"))
}

fn write_store(app: &tauri::AppHandle, store: &ProfilesStore) -> Result<(), String> {
    let path = profiles_file_path(app)?;
    let content = serde_json::to_string_pretty(store)
        .map_err(|e| format!("Gagal mengubah profiles jadi JSON: {e}"))?;
    fs::write(&path, content).map_err(|e| format!("Gagal menyimpan profiles.json: {e}"))
}

#[tauri::command]
fn list_profiles(app: tauri::AppHandle) -> Result<Vec<ProfileSummary>, String> {
    let store = read_store(&app)?;
    Ok(store
        .profiles
        .iter()
        .map(|p| ProfileSummary { id: p.id.clone(), name: p.name.clone() })
        .collect())
}

#[tauri::command]
fn get_active_profile(app: tauri::AppHandle) -> Result<Profile, String> {
    let store = read_store(&app)?;

    if let Some(p) = store.profiles.iter().find(|p| p.id == store.active_profile_id) {
        return Ok(p.clone());
    }
    if let Some(p) = store.profiles.first() {
        return Ok(p.clone());
    }
    Err("Tidak ada profil sama sekali.".into())
}

#[tauri::command]
fn load_profile(app: tauri::AppHandle, id: String) -> Result<Profile, String> {
    let store = read_store(&app)?;
    store
        .profiles
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or_else(|| format!("Profil dengan id {id} tidak ditemukan."))
}

#[tauri::command]
fn create_profile(app: tauri::AppHandle, name: String) -> Result<Profile, String> {
    let mut store = read_store(&app)?;
    let new_p = default_profile(if name.trim().is_empty() { "Profil Baru" } else { &name });
    store.profiles.push(new_p.clone());
    store.active_profile_id = new_p.id.clone();
    write_store(&app, &store)?;
    Ok(new_p)
}

#[tauri::command]
fn delete_profile(app: tauri::AppHandle, id: String) -> Result<Vec<ProfileSummary>, String> {
    let mut store = read_store(&app)?;

    if let Some(p) = store.profiles.iter().find(|p| p.id == id) {
        cleanup_tasks_for_profile(&p.name);
    }

    store.profiles.retain(|p| p.id != id);

    if store.active_profile_id == id {
        store.active_profile_id = store.profiles.first().map(|p| p.id.clone()).unwrap_or_default();
    }

    write_store(&app, &store)?;

    Ok(store
        .profiles
        .iter()
        .map(|p| ProfileSummary { id: p.id.clone(), name: p.name.clone() })
        .collect())
}

fn upsert_profile_in_store(app: &tauri::AppHandle, profile: &Profile) -> Result<(), String> {
    let mut store = read_store(app)?;

    if let Some(existing) = store.profiles.iter_mut().find(|p| p.id == profile.id) {
        *existing = profile.clone();
    } else {
        store.profiles.push(profile.clone());
    }
    store.active_profile_id = profile.id.clone();

    write_store(app, &store)
}

// ====================================================
// SINKRONISASI .env dan ai-style.json (per profil)
// ====================================================

// Antrean per platform: queue_folder/posted_folder di profil adalah AKAR.
// Folder efektif per channel = <akar>\\<channel> bila subfolder itu ada,
// selain itu akar itu sendiri (kompatibel dengan folder antrean lama tanpa
// subfolder). Setup Otomatis membuat subfolder threads/instagram/facebook,
// jadi sesudah setup yang dipakai selalu subfolder channel-nya. Script Node
// tidak perlu tahu aturan ini: .env sudah berisi folder efektifnya.
fn effective_channel_folder(root: &str, channel: &str) -> String {
    let root = root.trim().trim_end_matches('\\');
    if root.is_empty() {
        return String::new();
    }
    let sub = format!("{root}\\{channel}");
    if std::path::Path::new(&sub).is_dir() {
        sub
    } else {
        root.to_string()
    }
}

fn sync_env_file(profile: &Profile) -> Result<(), String> {
    if profile.project_folder.trim().is_empty() {
        return Ok(());
    }

    let gemini_keys_joined = profile.gemini_api_keys.join(",");

    let content = format!(
        "THREADS_USER_ID={}\nTHREADS_ACCESS_TOKEN={}\nIG_USER_ID={}\nIG_ACCESS_TOKEN={}\nFB_PAGE_ID={}\nFB_PAGE_ACCESS_TOKEN={}\nR2_ACCOUNT_ID={}\nR2_ACCESS_KEY_ID={}\nR2_SECRET_ACCESS_KEY={}\nR2_BUCKET_NAME={}\nR2_PUBLIC_URL_BASE={}\nGEMINI_API_KEYS={}\nQUEUE_FOLDER={}\nPOSTED_FOLDER={}\nQUEUE_FOLDER_IG={}\nPOSTED_FOLDER_IG={}\nQUEUE_FOLDER_FB={}\nPOSTED_FOLDER_FB={}\n",
        profile.channels.threads.user_id,
        profile.channels.threads.access_token,
        profile.channels.instagram.user_id,
        profile.channels.instagram.access_token,
        profile.channels.facebook.page_id,
        profile.channels.facebook.page_access_token,
        profile.r2.account_id,
        profile.r2.access_key_id,
        profile.r2.secret_access_key,
        profile.r2.bucket_name,
        profile.r2.public_url_base,
        gemini_keys_joined,
        effective_channel_folder(&profile.queue_folder, "threads"),
        effective_channel_folder(&profile.posted_folder, "threads"),
        effective_channel_folder(&profile.queue_folder, "instagram"),
        effective_channel_folder(&profile.posted_folder, "instagram"),
        effective_channel_folder(&profile.queue_folder, "facebook"),
        effective_channel_folder(&profile.posted_folder, "facebook"),
    );

    let env_path = format!("{}\\.env", profile.project_folder.trim_end_matches('\\'));
    fs::write(&env_path, content).map_err(|e| format!("Gagal menulis .env: {e}"))
}

fn sync_ai_style_file(profile: &Profile) -> Result<(), String> {
    if profile.project_folder.trim().is_empty() {
        return Ok(());
    }

    #[derive(Serialize)]
    struct AiStyleFile {
        style_preset: String,
        max_sentences: u32,
        custom_instruction: String,
        emoji_reply: bool,
    }

    let style = AiStyleFile {
        style_preset: if profile.ai_style_preset.is_empty() {
            "ramah_sopan".to_string()
        } else {
            profile.ai_style_preset.clone()
        },
        max_sentences: if profile.ai_max_sentences == 0 { 2 } else { profile.ai_max_sentences },
        custom_instruction: profile.ai_custom_instruction.clone(),
        emoji_reply: profile.ai_emoji_reply,
    };

    let content = serde_json::to_string_pretty(&style)
        .map_err(|e| format!("Gagal membuat ai-style.json: {e}"))?;

    let path = format!("{}\\ai-style.json", profile.project_folder.trim_end_matches('\\'));
    fs::write(&path, content).map_err(|e| format!("Gagal menulis ai-style.json: {e}"))
}

#[tauri::command]
fn save_profile(app: tauri::AppHandle, profile: Profile) -> Result<(), String> {
    upsert_profile_in_store(&app, &profile)?;
    sync_env_file(&profile)?;
    sync_ai_style_file(&profile)?;
    Ok(())
}

// ====================================================
// MANAJEMEN TASK SCHEDULER
// ====================================================

const MAX_THREAD_POSTER_SLOTS: u32 = 30;

fn task_name_thread_poster(slug: &str, index: u32) -> String { format!("AkariuPost_{slug}_ThreadsPoster_{index}") }
fn task_name_reply_checker(slug: &str) -> String { format!("AkariuPost_{slug}_ThreadsReplyChecker") }
fn task_name_comment_responder(slug: &str) -> String { format!("AkariuPost_{slug}_ThreadsCommentResponder") }
fn task_name_refresh_token(slug: &str) -> String { format!("AkariuPost_{slug}_ThreadsRefreshToken") }
fn task_name_ig_poster(slug: &str, index: u32) -> String { format!("AkariuPost_{slug}_InstagramPoster_{index}") }
fn task_name_ig_responder(slug: &str) -> String { format!("AkariuPost_{slug}_InstagramResponder") }
fn task_name_ig_refresh_token(slug: &str) -> String { format!("AkariuPost_{slug}_InstagramRefreshToken") }
fn task_name_fb_poster(slug: &str, index: u32) -> String { format!("AkariuPost_{slug}_FacebookPoster_{index}") }
fn task_name_fb_responder(slug: &str) -> String { format!("AkariuPost_{slug}_FacebookResponder") }
fn task_name_fb_link_commenter(slug: &str) -> String { format!("AkariuPost_{slug}_FacebookLinkCommenter") }

fn run_schtasks(args: &[&str]) -> String {
    let output = hidden_command("schtasks").args(args).output();
    match output {
        Ok(out) => {
            if out.status.success() {
                format!("OK: schtasks {}", args.join(" "))
            } else {
                let stderr = String::from_utf8_lossy(&out.stderr);
                format!("GAGAL: schtasks {} -> {}", args.join(" "), stderr.trim())
            }
        }
        Err(e) => format!("ERROR menjalankan schtasks: {e}"),
    }
}

fn delete_task_silent(name: &str) {
    let _ = hidden_command("schtasks").args(["/Delete", "/TN", name, "/F"]).output();
}

fn cleanup_threads_tasks(slug: &str) {
    for i in 1..=MAX_THREAD_POSTER_SLOTS {
        delete_task_silent(&task_name_thread_poster(slug, i));
    }
    delete_task_silent(&task_name_reply_checker(slug));
    delete_task_silent(&task_name_comment_responder(slug));
    delete_task_silent(&task_name_refresh_token(slug));
}

fn cleanup_instagram_tasks(slug: &str) {
    for i in 1..=MAX_THREAD_POSTER_SLOTS {
        delete_task_silent(&task_name_ig_poster(slug, i));
    }
    delete_task_silent(&task_name_ig_responder(slug));
    delete_task_silent(&task_name_ig_refresh_token(slug));
}

fn cleanup_facebook_tasks(slug: &str) {
    for i in 1..=MAX_THREAD_POSTER_SLOTS {
        delete_task_silent(&task_name_fb_poster(slug, i));
    }
    delete_task_silent(&task_name_fb_responder(slug));
    delete_task_silent(&task_name_fb_link_commenter(slug));
}

fn cleanup_tasks_for_profile(profile_name: &str) {
    let slug = slugify(profile_name);
    cleanup_threads_tasks(&slug);
    cleanup_instagram_tasks(&slug);
    cleanup_facebook_tasks(&slug);
}

fn build_tr_value(node_exe: &str, script_path: &str) -> String {
    format!("\"{node_exe}\" \"{script_path}\"")
}

#[tauri::command]
fn apply_schedule(app: tauri::AppHandle, profile: Profile) -> Result<Vec<String>, String> {
    upsert_profile_in_store(&app, &profile)?;
    sync_env_file(&profile)?;
    sync_ai_style_file(&profile)?;

    let slug = slugify(&profile.name);
    let mut log: Vec<String> = Vec::new();

    if !profile.channels.threads.enabled && !profile.channels.instagram.enabled && !profile.channels.facebook.enabled {
        cleanup_tasks_for_profile(&profile.name);
        return Ok(vec![format!("[{}] Semua channel nonaktif, semua jadwal dicabut.", profile.name)]);
    }

    if profile.node_exe_path.trim().is_empty() { return Err("Path node.exe belum diisi.".into()); }
    if profile.project_folder.trim().is_empty() { return Err("Folder proyek belum diisi.".into()); }

    let node_exe = &profile.node_exe_path;
    let project = profile.project_folder.trim_end_matches('\\');

    // ---------- THREADS ----------
    if profile.channels.threads.enabled {
        for i in 1..=MAX_THREAD_POSTER_SLOTS {
            delete_task_silent(&task_name_thread_poster(&slug, i));
        }

        let script_path = format!("{project}\\thread-poster.js");
        let tr_value = build_tr_value(node_exe, &script_path);

        for (idx, time) in profile.schedule.threads.poster_times.iter().enumerate() {
            let name = task_name_thread_poster(&slug, (idx as u32) + 1);
            let result = run_schtasks(&[
                "/Create", "/SC", "DAILY", "/ST", time, "/TN", &name, "/TR", &tr_value, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Thread Poster @ {time}] {result}", profile.name));
        }

        let name_rc = task_name_reply_checker(&slug);
        delete_task_silent(&name_rc);
        if profile.schedule.threads.reply_checker_interval_minutes > 0 {
            let script_rc = format!("{project}\\reply-checker.js");
            let tr_rc = build_tr_value(node_exe, &script_rc);
            let interval = profile.schedule.threads.reply_checker_interval_minutes.to_string();
            let result = run_schtasks(&[
                "/Create", "/SC", "MINUTE", "/MO", &interval, "/TN", &name_rc, "/TR", &tr_rc, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Reply Checker tiap {interval} menit] {result}", profile.name));
        }

        let name_cr = task_name_comment_responder(&slug);
        delete_task_silent(&name_cr);
        if profile.ai_reply_threads() && profile.schedule.threads.comment_responder_interval_minutes > 0 {
            let script_cr = format!("{project}\\comment-responder.js");
            let tr_cr = build_tr_value(node_exe, &script_cr);
            let interval = profile.schedule.threads.comment_responder_interval_minutes.to_string();
            let result = run_schtasks(&[
                "/Create", "/SC", "MINUTE", "/MO", &interval, "/TN", &name_cr, "/TR", &tr_cr, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Comment Responder tiap {interval} menit] {result}", profile.name));
        }

        let name_rt = task_name_refresh_token(&slug);
        delete_task_silent(&name_rt);
        if !profile.schedule.threads.refresh_token_day.trim().is_empty() && !profile.schedule.threads.refresh_token_time.trim().is_empty() {
            let script_rt = format!("{project}\\refresh-token.js");
            let tr_rt = build_tr_value(node_exe, &script_rt);
            let result = run_schtasks(&[
                "/Create", "/SC", "WEEKLY", "/D", &profile.schedule.threads.refresh_token_day, "/ST", &profile.schedule.threads.refresh_token_time,
                "/TN", &name_rt, "/TR", &tr_rt, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Refresh Token Threads] {result}", profile.name));
        }
    } else {
        cleanup_threads_tasks(&slug);
        log.push(format!("[{} - Threads] Channel nonaktif, jadwal Threads dicabut.", profile.name));
    }

    // ---------- INSTAGRAM ----------
    if profile.channels.instagram.enabled {
        for i in 1..=MAX_THREAD_POSTER_SLOTS {
            delete_task_silent(&task_name_ig_poster(&slug, i));
        }

        let script_path = format!("{project}\\ig-poster.js");
        let tr_value = build_tr_value(node_exe, &script_path);

        for (idx, time) in profile.schedule.instagram.poster_times.iter().enumerate() {
            let name = task_name_ig_poster(&slug, (idx as u32) + 1);
            let result = run_schtasks(&[
                "/Create", "/SC", "DAILY", "/ST", time, "/TN", &name, "/TR", &tr_value, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Instagram Poster @ {time}] {result}", profile.name));
        }

        // Responder IG (trigger + auto-DM + AI) mengikuti sakelar AI
        // Instagram sendiri dan interval comment responder Threads.
        let name_resp = task_name_ig_responder(&slug);
        delete_task_silent(&name_resp);
        if profile.ai_reply_instagram() && profile.schedule.threads.comment_responder_interval_minutes > 0 {
            let script_resp = format!("{project}\\ig-responder.js");
            let tr_resp = build_tr_value(node_exe, &script_resp);
            let interval = profile.schedule.threads.comment_responder_interval_minutes.to_string();
            let result = run_schtasks(&[
                "/Create", "/SC", "MINUTE", "/MO", &interval, "/TN", &name_resp, "/TR", &tr_resp, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Instagram Responder tiap {interval} menit] {result}", profile.name));
        }

        let name_rt = task_name_ig_refresh_token(&slug);
        delete_task_silent(&name_rt);
        if !profile.schedule.instagram.refresh_token_day.trim().is_empty() && !profile.schedule.instagram.refresh_token_time.trim().is_empty() {
            if profile.schedule.instagram.refresh_token_day == profile.schedule.threads.refresh_token_day
                && profile.schedule.instagram.refresh_token_time == profile.schedule.threads.refresh_token_time
            {
                log.push("[Peringatan] Refresh token Instagram bersamaan dengan Threads; bedakan jamnya agar .env tidak ditulis bersamaan.".into());
            }
            let script_rt = format!("{project}\\ig-refresh-token.js");
            let tr_rt = build_tr_value(node_exe, &script_rt);
            let result = run_schtasks(&[
                "/Create", "/SC", "WEEKLY", "/D", &profile.schedule.instagram.refresh_token_day, "/ST", &profile.schedule.instagram.refresh_token_time,
                "/TN", &name_rt, "/TR", &tr_rt, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Refresh Token Instagram] {result}", profile.name));
        }
    } else {
        cleanup_instagram_tasks(&slug);
        log.push(format!("[{} - Instagram] Channel nonaktif, jadwal Instagram dicabut.", profile.name));
    }

    // ---------- FACEBOOK HALAMAN ----------
    if profile.channels.facebook.enabled {
        for i in 1..=MAX_THREAD_POSTER_SLOTS {
            delete_task_silent(&task_name_fb_poster(&slug, i));
        }

        let script_path = format!("{project}\\fb-poster.js");
        let tr_value = build_tr_value(node_exe, &script_path);

        for (idx, time) in profile.schedule.facebook.poster_times.iter().enumerate() {
            let name = task_name_fb_poster(&slug, (idx as u32) + 1);
            let result = run_schtasks(&[
                "/Create", "/SC", "DAILY", "/ST", time, "/TN", &name, "/TR", &tr_value, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Facebook Poster @ {time}] {result}", profile.name));
        }

        // Responder FB (trigger + AI, tanpa auto-DM) mengikuti sakelar AI
        // Facebook sendiri dan interval comment responder Threads.
        let name_resp = task_name_fb_responder(&slug);
        delete_task_silent(&name_resp);
        if profile.ai_reply_facebook() && profile.schedule.threads.comment_responder_interval_minutes > 0 {
            let script_resp = format!("{project}\\fb-responder.js");
            let tr_resp = build_tr_value(node_exe, &script_resp);
            let interval = profile.schedule.threads.comment_responder_interval_minutes.to_string();
            let result = run_schtasks(&[
                "/Create", "/SC", "MINUTE", "/MO", &interval, "/TN", &name_resp, "/TR", &tr_resp, "/RU", "SYSTEM", "/F",
            ]);
            log.push(format!("[{} - Facebook Responder tiap {interval} menit] {result}", profile.name));
        }

        // Komentar link pertama feed/reels/video jalan sendiri tiap menit,
        // tidak tergantung sakelar balasan AI dan tidak menunggu komentar.
        let name_link = task_name_fb_link_commenter(&slug);
        delete_task_silent(&name_link);
        let script_link = format!("{project}\\fb-link-commenter.js");
        let tr_link = build_tr_value(node_exe, &script_link);
        let result = run_schtasks(&[
            "/Create", "/SC", "MINUTE", "/MO", "1", "/TN", &name_link, "/TR", &tr_link, "/RU", "SYSTEM", "/F",
        ]);
        log.push(format!("[{} - Facebook Link Commenter tiap 1 menit] {result}", profile.name));
    } else {
        cleanup_facebook_tasks(&slug);
        log.push(format!("[{} - Facebook] Channel nonaktif, jadwal Facebook dicabut.", profile.name));
    }

    Ok(log)
}

// ====================================================
// SETUP OTOMATIS
// ====================================================

fn write_embedded_if_missing(project: &str, filename: &str, content: &str) -> String {
    let path = format!("{project}\\{filename}");
    if std::path::Path::new(&path).exists() { return format!("DILEWATI: {filename} sudah ada."); }
    match fs::write(&path, content) {
        Ok(_) => format!("OK: {filename} dibuat."),
        Err(e) => format!("GAGAL menulis {filename}: {e}"),
    }
}

fn write_embedded_always(project: &str, filename: &str, content: &str) -> String {
    let path = format!("{project}\\{filename}");
    match fs::write(&path, content) {
        Ok(_) => format!("OK: {filename} ditulis/diupdate."),
        Err(e) => format!("GAGAL menulis {filename}: {e}"),
    }
}

#[tauri::command]
fn setup_project(app: tauri::AppHandle, profile: Profile) -> Result<Vec<String>, String> {
    if profile.project_folder.trim().is_empty() { return Err("Isi dulu Folder Proyek.".into()); }
    if profile.node_exe_path.trim().is_empty() { return Err("Isi dulu Path node.exe.".into()); }

    let project = profile.project_folder.trim_end_matches('\\').to_string();
    let mut log: Vec<String> = Vec::new();

    if !std::path::Path::new(&project).exists() {
        fs::create_dir_all(&project).map_err(|e| format!("Gagal membuat folder: {e}"))?;
        log.push(format!("OK: folder proyek dibuat di {project}"));
    }

    log.push(write_embedded_always(&project, "thread-poster.js", SCRIPT_THREAD_POSTER));
    log.push(write_embedded_always(&project, "reply-checker.js", SCRIPT_REPLY_CHECKER));
    log.push(write_embedded_always(&project, "comment-responder.js", SCRIPT_COMMENT_RESPONDER));
    log.push(write_embedded_always(&project, "refresh-token.js", SCRIPT_REFRESH_TOKEN));
    log.push(write_embedded_always(&project, "reply-manual.js", SCRIPT_REPLY_MANUAL));
    log.push(write_embedded_always(&project, "ig-poster.js", SCRIPT_IG_POSTER));
    log.push(write_embedded_always(&project, "ig-responder.js", SCRIPT_IG_RESPONDER));
    log.push(write_embedded_always(&project, "ig-refresh-token.js", SCRIPT_IG_REFRESH_TOKEN));
    log.push(write_embedded_always(&project, "fb-poster.js", SCRIPT_FB_POSTER));
    log.push(write_embedded_always(&project, "fb-responder.js", SCRIPT_FB_RESPONDER));
    log.push(write_embedded_always(&project, "fb-link-commenter.js", SCRIPT_FB_LINK_COMMENTER));
    log.push(write_embedded_always(&project, "queue-order.js", SCRIPT_QUEUE_ORDER));
    // State urutan antrean tidak boleh tertimpa Setup Otomatis ulang.
    let queue_order_state = serde_json::to_string_pretty(&QueueOrderState::default()).unwrap_or_else(|_| "{}".to_string());
    log.push(write_embedded_if_missing(&project, "queue-order-state.json", &queue_order_state));
    for channel in ["threads", "instagram", "facebook"] {
        let archive = std::path::Path::new(&project).join("queue-manifest-archive").join(channel);
        if let Err(e) = fs::create_dir_all(&archive) {
            log.push(format!("GAGAL membuat arsip manifest {channel}: {e}"));
        }
    }
    log.push(write_embedded_if_missing(&project, "trigger-rules.json", SCRIPT_TRIGGER_RULES));
    log.push(write_embedded_if_missing(&project, "package.json", SCRIPT_PACKAGE_JSON));

    let queue_path = if profile.queue_folder.trim().is_empty() { format!("{project}\\queue") } else { profile.queue_folder.clone() };
    let posted_path = if profile.posted_folder.trim().is_empty() { format!("{project}\\posted") } else { profile.posted_folder.clone() };

    for (label, path) in [("queue", &queue_path), ("posted", &posted_path)] {
        if !std::path::Path::new(path).exists() {
            fs::create_dir_all(path).map_err(|e| format!("Gagal membuat {label}: {e}"))?;
            log.push(format!("OK: folder {label} dibuat di {path}"));
        }
        // Subfolder per platform di dalam akar queue/posted.
        for channel in ["threads", "instagram", "facebook"] {
            let sub = format!("{}\\{channel}", path.trim_end_matches('\\'));
            if !std::path::Path::new(&sub).exists() {
                fs::create_dir_all(&sub).map_err(|e| format!("Gagal membuat {label}/{channel}: {e}"))?;
                log.push(format!("OK: folder {label}/{channel} dibuat."));
            }
        }
    }

    let mut updated_profile = profile.clone();
    if updated_profile.queue_folder.trim().is_empty() { updated_profile.queue_folder = queue_path; }
    if updated_profile.posted_folder.trim().is_empty() { updated_profile.posted_folder = posted_path; }

    upsert_profile_in_store(&app, &updated_profile)?;
    sync_env_file(&updated_profile)?;
    sync_ai_style_file(&updated_profile)?;
    log.push("OK: .env dan ai-style.json ditulis.".into());

    let node_dir = std::path::Path::new(&profile.node_exe_path).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    let npm_path = format!("{node_dir}\\npm.cmd");
    log.push("Menjalankan npm install...".into());

    let npm_output = hidden_command(&npm_path).arg("install").current_dir(&project).output();
    match npm_output {
        Ok(out) => {
            if out.status.success() { log.push("OK: npm install selesai.".into()); }
            else { log.push(format!("GAGAL npm install -> {}", String::from_utf8_lossy(&out.stderr))); }
        }
        Err(e) => log.push(format!("ERROR npm install: {e}")),
    }

    Ok(log)
}

#[tauri::command]
fn detect_node_path() -> Result<String, String> {
    let output = hidden_command("where").arg("node").output().map_err(|e| format!("Error: {e}"))?;
    if !output.status.success() { return Err("node.exe tidak ditemukan di PATH.".into()); }
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(stdout.lines().next().unwrap_or("").trim().to_string())
}

// ====================================================
// BACA DATA UNTUK DASHBOARD LIVE (Threads + Instagram + Facebook)
// ====================================================

// Baca entri terakhir file posted-index (Threads: posted-index.json,
// Instagram: ig-posted-index.json) -> (postId, type, postedAt).
fn read_last_posted(project: &str, index_filename: &str) -> (Option<String>, Option<String>, Option<String>) {
    let posted_file = format!("{project}\\{index_filename}");
    if let Ok(content) = fs::read_to_string(&posted_file) {
        if let Ok(parsed) = serde_json::from_str::<Vec<serde_json::Value>>(&content) {
            if let Some(last) = parsed.last() {
                return (
                    last.get("postId").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    last.get("type").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    last.get("postedAt").and_then(|v| v.as_str()).map(|s| s.to_string()),
                );
            }
        }
    }
    (None, None, None)
}

// Nama dasar kelompok antrean dari nama file, per aturan penamaan channel.
fn queue_base_name(filename: &str, channel: &str) -> String {
    let base = filename.rsplit_once('.').map(|(b, _)| b).unwrap_or(filename);
    canonical_package_name(base, channel)
}

fn canonical_package_name(raw: &str, channel: &str) -> String {
    let mut name = raw.trim().to_string();
    for ext in [".txt", ".jpg", ".jpeg", ".png", ".mp4"] {
        if name.to_lowercase().ends_with(ext) {
            name.truncate(name.len() - ext.len());
            break;
        }
    }
    let strip_suffix = |value: &str, suffixes: &[&str]| -> String {
        let lower = value.to_lowercase();
        for suffix in suffixes {
            if lower.ends_with(suffix) {
                return value[..value.len() - suffix.len()].to_string();
            }
        }
        value.to_string()
    };
    let strip_numbered = |value: &str, marker: &str| -> String {
        let lower = value.to_lowercase();
        if let Some(idx) = lower.rfind(marker) {
            let tail = &lower[idx + marker.len()..];
            if !tail.is_empty() && tail.chars().all(|c| c.is_ascii_digit()) {
                return value[..idx].to_string();
            }
        }
        value.to_string()
    };
    if channel == "instagram" || channel == "facebook" {
        name = strip_suffix(&name, &["_link", "_noreply"]);
        name = strip_numbered(&name, "_slide");
        name = strip_suffix(&name, &["_link", "_noreply"]);
    } else {
        name = strip_suffix(&name, &["_reply"]);
        name = strip_numbered(&name, "_slide");
        name = strip_numbered(&name, "_part");
        name = strip_suffix(&name, &["_reply"]);
    }
    name.trim().to_string()
}

fn package_names_match(a: &str, b: &str, channel: &str) -> bool {
    let ca = canonical_package_name(a, channel).to_lowercase();
    let cb = canonical_package_name(b, channel).to_lowercase();
    if ca == cb { return true; }
    let strip_type = |value: &str| -> String {
        for suffix in ["_feed", "_reels", "_video", "_story"] {
            if value.ends_with(suffix) {
                return value[..value.len() - suffix.len()].to_string();
            }
        }
        value.to_string()
    };
    strip_type(&ca) == strip_type(&cb)
        || ca.starts_with(&format!("{cb}_"))
        || cb.starts_with(&format!("{ca}_"))
}

fn is_manifest_file(filename: &str) -> bool {
    let lower = filename.to_lowercase();
    // Nama baku antrean-*.txt; alias daftar-antrean*.txt diterima sebagai
    // pengaman agar kesalahan nama agen tidak menjadi konten teks.
    lower.ends_with(".txt")
        && (lower == "antrean.txt"
            || lower.starts_with("antrean-")
            || lower == "daftar-antrean.txt"
            || lower == "daftar_antrean.txt"
            || lower.starts_with("daftar-antrean-")
            || lower.starts_with("daftar_antrean-")
            || lower.starts_with("daftar-antrean_")
            || lower.starts_with("daftar_antrean_"))
}

fn valid_target_date(value: &str) -> String {
    let s = value.trim();
    let bytes = s.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' { return String::new(); }
    let parse = |a: usize, b: usize| s[a..b].parse::<i64>().unwrap_or(-1);
    let (y, m, d) = (parse(0, 4), parse(5, 7), parse(8, 10));
    if y < 1 || !(1..=12).contains(&m) || d < 1 { return String::new(); }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let days = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if d > days[(m - 1) as usize] { return String::new(); }
    s.to_string()
}

fn normalize_queue_type(value: &str, package_name: &str) -> String {
    let raw = value.trim().to_lowercase();
    let normalized = match raw.as_str() {
        "teks" | "text" => "text",
        "feed" | "foto" | "gambar" | "carousel" | "multi-foto" => "feed",
        "reels" | "reel" => "reels",
        "video" => "video",
        "story" => "story",
        "utas" | "thread" => "thread",
        _ => "",
    };
    if !normalized.is_empty() { return normalized.to_string(); }
    let lower = package_name.to_lowercase();
    if lower.ends_with("_reels") { "reels".into() }
    else if lower.ends_with("_video") { "video".into() }
    else if lower.ends_with("_story") { "story".into() }
    else if lower.ends_with("_feed") { "feed".into() }
    else if raw.is_empty() { "text".into() } else { raw }
}

fn queue_order_state_path(project: &str) -> std::path::PathBuf {
    std::path::Path::new(project).join("queue-order-state.json")
}

fn read_queue_order_state(project: &str) -> QueueOrderState {
    let path = queue_order_state_path(project);
    if let Ok(content) = fs::read_to_string(&path) {
        if content.trim().is_empty() { return QueueOrderState::default(); }
        match serde_json::from_str::<QueueOrderState>(&content) {
            Ok(mut state) => {
                state.version = 1;
                for channel in ["threads", "instagram", "facebook"] {
                    let ch = queue_channel_state_mut(&mut state, channel);
                    let max_seq = ch.manifest_entries.iter().map(|e| e.seq).max().unwrap_or(0);
                    if ch.next_seq <= max_seq { ch.next_seq = max_seq + 1; }
                }
                return state;
            }
            Err(_) => {
                let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
                let _ = fs::copy(&path, format!("{}.{millis}.bak", path.to_string_lossy()));
            }
        }
    }
    QueueOrderState::default()
}

fn write_queue_order_state(project: &str, state: &QueueOrderState) -> Result<(), String> {
    let path = queue_order_state_path(project);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Gagal membuat folder proyek: {e}"))?;
    }
    let content = serde_json::to_string_pretty(state).map_err(|e| format!("Gagal membuat queue-order-state.json: {e}"))?;
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let tmp = format!("{}.{millis}.tmp", path.to_string_lossy());
    fs::write(&tmp, content).map_err(|e| format!("Gagal menulis state antrean: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Gagal menyimpan state antrean: {e}"))
}

fn queue_channel_state<'a>(state: &'a QueueOrderState, channel: &str) -> &'a QueueChannelState {
    match channel {
        "instagram" => &state.channels.instagram,
        "facebook" => &state.channels.facebook,
        _ => &state.channels.threads,
    }
}

fn queue_channel_state_mut<'a>(state: &'a mut QueueOrderState, channel: &str) -> &'a mut QueueChannelState {
    match channel {
        "instagram" => &mut state.channels.instagram,
        "facebook" => &mut state.channels.facebook,
        _ => &mut state.channels.threads,
    }
}

fn manifest_content_hash(content: &str) -> String {
    // FNV-1a 64-bit, sama dengan queue-order.js.
    let mut hash: u64 = 14695981039346656037;
    for byte in content.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(1099511628211);
    }
    format!("{hash:016x}")
}

fn now_iso_approx() -> String {
    // Cukup untuk catatan impor; tanggal target tidak memakai nilai ini.
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    format!("unix:{secs}")
}

// Impor manifest antrean dari queue platform ke state persisten, lalu
// arsipkan file manifest. Hash yang sudah tercatat tidak diimpor ulang.
fn import_queue_manifests(project: &str, queue_effective: &str, channel: &str) -> QueueOrderState {
    let mut state = read_queue_order_state(project);
    if queue_effective.is_empty() { return state; }
    let queue_path = std::path::Path::new(queue_effective);
    let entries = match fs::read_dir(queue_path) {
        Ok(entries) => entries,
        Err(_) => return state,
    };
    let mut manifests: Vec<String> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            if is_manifest_file(&name) && entry.metadata().map(|m| m.is_file()).unwrap_or(false) {
                Some(name)
            } else { None }
        })
        .collect();
    manifests.sort();
    if manifests.is_empty() { return state; }

    let archive_dir = std::path::Path::new(project).join("queue-manifest-archive").join(channel);
    let _ = fs::create_dir_all(&archive_dir);
    let mut changed = false;

    for file_name in manifests {
        let full_path = queue_path.join(&file_name);
        let content = match fs::read_to_string(&full_path) {
            Ok(content) => content,
            Err(_) => continue,
        };
        let hash = manifest_content_hash(&content);
        let already = queue_channel_state(&state, channel)
            .imported_manifests.iter().any(|m| m.hash == hash);
        if !already {
            let mut parsed: Vec<(i64, usize, QueueManifestEntry)> = Vec::new();
            for (idx, line) in content.trim_start_matches('\u{feff}').lines().enumerate() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') { continue; }
                let parts: Vec<&str> = trimmed.split('|').map(|p| p.trim()).collect();
                if parts.len() < 2 || parts[1].is_empty() { continue; }
                let order = parts[0].parse::<i64>().unwrap_or((idx + 1) as i64);
                let name = canonical_package_name(parts[1], channel);
                if name.is_empty() { continue; }
                parsed.push((order, idx + 1, QueueManifestEntry {
                    name: name.clone(),
                    content_type: normalize_queue_type(parts.get(2).copied().unwrap_or(""), &name),
                    target_date: valid_target_date(parts.get(3).copied().unwrap_or("")),
                    manifest: file_name.clone(),
                    order,
                    seq: 0,
                    imported_at: now_iso_approx(),
                }));
            }
            parsed.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
            let channel_state = queue_channel_state_mut(&mut state, channel);
            for (_, _, entry) in parsed {
                if let Some(existing) = channel_state.manifest_entries.iter_mut()
                    .find(|e| package_names_match(&e.name, &entry.name, channel)) {
                    existing.content_type = entry.content_type;
                    if !entry.target_date.is_empty() { existing.target_date = entry.target_date; }
                } else {
                    let mut entry = entry;
                    entry.seq = channel_state.next_seq;
                    channel_state.next_seq += 1;
                    channel_state.manifest_entries.push(entry);
                }
            }
            channel_state.imported_manifests.push(ImportedManifest {
                file: file_name.clone(),
                hash: hash.clone(),
                imported_at: now_iso_approx(),
                archived_to: String::new(),
            });
            changed = true;
        }

        // Simpan state sebelum manifest dipindah agar impor tidak hilang
        // bila proses berhenti di tengah pengarsipan.
        if changed {
            let _ = write_queue_order_state(project, &state);
            changed = false;
        }
        let mut dest = archive_dir.join(&file_name);
        if dest.exists() {
            let millis = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
            let stem = file_name.trim_end_matches(".txt").trim_end_matches(".TXT");
            dest = archive_dir.join(format!("{stem}-{millis}.txt"));
        }
        let archived = fs::rename(&full_path, &dest).or_else(|_| {
            fs::copy(&full_path, &dest).and_then(|_| fs::remove_file(&full_path))
        });
        if archived.is_ok() {
            let channel_state = queue_channel_state_mut(&mut state, channel);
            if let Some(record) = channel_state.imported_manifests.iter_mut().find(|m| m.hash == hash) {
                record.archived_to = dest.to_string_lossy().to_string();
                changed = true;
            }
        }
    }
    if changed {
        let _ = write_queue_order_state(project, &state);
    }
    state
}

fn posted_package_names(project: &str, index_filename: &str, channel: &str) -> Vec<String> {
    read_posted_entries(project, index_filename)
        .into_iter()
        .filter_map(|e| e.name)
        .map(|name| canonical_package_name(&name, channel))
        .collect()
}

fn infer_queue_type(name: &str, filenames: &[String], channel: &str) -> String {
    let by_name = normalize_queue_type("", name);
    if by_name != "text" { return by_name; }
    let lower_files: Vec<String> = filenames.iter().map(|f| f.to_lowercase()).collect();
    if channel == "threads" && lower_files.iter().any(|f| f.contains("_part")) { return "thread".into(); }
    if lower_files.iter().any(|f| f.ends_with(".mp4")) { return "video".into(); }
    if lower_files.iter().any(|f| f.ends_with(".jpg") || f.ends_with(".jpeg") || f.ends_with(".png")) {
        return if channel == "threads" { "feed".into() } else { "feed".into() };
    }
    "text".into()
}

// Kelompok antrean terurut manual > manifest > nomor paket. Paket tidak
// terdaftar memakai perilaku lama: tanpa nomor dulu, lalu nomor paket.
fn scan_queue_folder(project: &str, queue_effective: &str, channel: &str, posted_index: &str) -> Vec<QueueEntry> {
    if queue_effective.is_empty() { return Vec::new(); }
    let state = import_queue_manifests(project, queue_effective, channel);
    let channel_state = queue_channel_state(&state, channel).clone();
    let posted_names = posted_package_names(project, posted_index, channel);

    struct GroupInfo {
        earliest: SystemTime,
        filenames: Vec<String>,
    }
    let mut groups: std::collections::HashMap<String, GroupInfo> = std::collections::HashMap::new();
    if let Ok(entries) = fs::read_dir(queue_effective) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    let filename = entry.file_name().to_string_lossy().to_string();
                    if is_manifest_file(&filename) { continue; }
                    let base_clean = queue_base_name(&filename, channel);
                    if base_clean.is_empty() { continue; }
                    let file_time = meta.modified().unwrap_or_else(|_| meta.created().unwrap_or_else(|_| SystemTime::now()));
                    let group = groups.entry(base_clean).or_insert_with(|| GroupInfo { earliest: file_time, filenames: Vec::new() });
                    if file_time < group.earliest { group.earliest = file_time; }
                    group.filenames.push(filename);
                }
            }
        }
    }

    struct Sortable {
        entry: QueueEntry,
        tier: u8,
        manual_index: usize,
        manifest_seq: i64,
        numbered: bool,
        number_key: String,
        earliest: SystemTime,
    }
    let mut sortable: Vec<Sortable> = groups.into_iter().map(|(name, group)| {
        let manual_index = channel_state.manual_order.iter()
            .position(|n| package_names_match(n, &name, channel));
        let manifest_entry = channel_state.manifest_entries.iter()
            .find(|e| package_names_match(&e.name, &name, channel));
        let duplicate = posted_names.iter().any(|n| package_names_match(n, &name, channel));
        let bytes = name.as_bytes();
        let numbered = bytes.len() > 11
            && bytes[..8].iter().all(|c| c.is_ascii_digit())
            && bytes[8] == b'-'
            && bytes[9..11].iter().all(|c| c.is_ascii_digit())
            && bytes[11] == b'-';
        let tier = if manual_index.is_some() { 0 } else if manifest_entry.is_some() { 1 } else { 2 };
        Sortable {
            entry: QueueEntry {
                content_type: manifest_entry.map(|e| e.content_type.clone())
                    .filter(|t| !t.is_empty())
                    .unwrap_or_else(|| infer_queue_type(&name, &group.filenames, channel)),
                target_date: manifest_entry.map(|e| e.target_date.clone()).filter(|d| !d.is_empty()),
                status: if duplicate { "dobel".into() } else { "antre".into() },
                order_source: match tier { 0 => "manual".into(), 1 => "manifest".into(), _ => "nomor".into() },
                name,
            },
            tier,
            manual_index: manual_index.unwrap_or(usize::MAX),
            manifest_seq: manifest_entry.map(|e| e.seq).unwrap_or(i64::MAX),
            numbered,
            number_key: if numbered { group.filenames.first().map(|_| String::new()).unwrap_or_default() } else { String::new() },
            earliest: group.earliest,
        }
    }).collect();
    // number_key diisi dari nama paket (bukan nama file pertama).
    for item in sortable.iter_mut() {
        if item.numbered && item.entry.name.len() >= 11 {
            item.number_key = item.entry.name[..11].to_string();
        }
    }
    sortable.sort_by(|a, b| {
        a.tier.cmp(&b.tier)
            .then_with(|| if a.tier == 0 { a.manual_index.cmp(&b.manual_index) } else { std::cmp::Ordering::Equal })
            .then_with(|| if a.tier == 1 { a.manifest_seq.cmp(&b.manifest_seq) } else { std::cmp::Ordering::Equal })
            .then_with(|| if a.tier == 2 { a.numbered.cmp(&b.numbered) } else { std::cmp::Ordering::Equal })
            .then_with(|| if a.tier == 2 { a.number_key.cmp(&b.number_key) } else { std::cmp::Ordering::Equal })
            .then_with(|| a.earliest.cmp(&b.earliest))
            .then_with(|| a.entry.name.cmp(&b.entry.name))
    });
    sortable.into_iter().map(|item| item.entry).collect()
}

fn today_wib_string() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0) + 7 * 3600;
    let days = secs.div_euclid(86400);
    // Algoritme civil-from-days (Howard Hinnant).
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}")
}

fn next_eligible_queue_name(entries: &[QueueEntry]) -> Option<String> {
    let today = today_wib_string();
    entries.iter()
        .find(|e| e.status == "antre" && e.target_date.as_deref().map(|d| d <= today.as_str()).unwrap_or(true))
        .map(|e| e.name.clone())
}

#[tauri::command]
fn move_queue_item(app: tauri::AppHandle, profile_id: String, channel: String, name: String, direction: String) -> Result<(), String> {
    if !["threads", "instagram", "facebook"].contains(&channel.as_str()) {
        return Err(format!("Channel tidak dikenal: {channel}"));
    }
    let delta: i64 = match direction.as_str() {
        "up" => -1,
        "down" => 1,
        _ => return Err("Arah geser harus up atau down.".into()),
    };
    let store = read_store(&app)?;
    let profile = store.profiles.iter().find(|p| p.id == profile_id).ok_or("Profil tidak ditemukan")?;
    if profile.project_folder.trim().is_empty() { return Err("Folder proyek belum diisi.".into()); }
    let project = profile.project_folder.trim_end_matches('\\').to_string();
    let queue = effective_channel_folder(&profile.queue_folder, &channel);
    let posted_index = match channel.as_str() {
        "instagram" => "ig-posted-index.json",
        "facebook" => "fb-posted-index.json",
        _ => "posted-index.json",
    };
    let entries = scan_queue_folder(&project, &queue, &channel, posted_index);
    let mut names: Vec<String> = entries.iter().map(|e| e.name.clone()).collect();
    let index = names.iter().position(|n| package_names_match(n, &name, &channel))
        .ok_or("Paket tidak ditemukan di antrean.")?;
    let target = index as i64 + delta;
    if target < 0 || target as usize >= names.len() {
        return Ok(());
    }
    names.swap(index, target as usize);
    let mut state = read_queue_order_state(&project);
    queue_channel_state_mut(&mut state, &channel).manual_order = names;
    write_queue_order_state(&project, &state)
}

// Semua entri posted-index untuk tab Kalender (terbaru di akhir).
fn read_posted_entries(project: &str, index_filename: &str) -> Vec<PostedEntry> {
    let posted_file = format!("{project}\\{index_filename}");
    if let Ok(content) = fs::read_to_string(&posted_file) {
        if let Ok(parsed) = serde_json::from_str::<Vec<serde_json::Value>>(&content) {
            return parsed
                .iter()
                .map(|e| PostedEntry {
                    name: e.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    post_id: e.get("postId").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    post_type: e.get("type").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    posted_at: e.get("postedAt").and_then(|v| v.as_str()).map(|s| s.to_string()),
                })
                .collect();
        }
    }
    Vec::new()
}

#[tauri::command]
fn get_dashboard_data(app: tauri::AppHandle, profile_id: String) -> Result<DashboardState, String> {
    let store = read_store(&app)?;
    let profile = store.profiles.iter().find(|p| p.id == profile_id).ok_or("Profil tidak ditemukan")?;

    let mut state = DashboardState {
        last_post_id: None,
        last_post_type: None,
        last_post_time: None,
        queue_count: 0,
        next_in_queue: None,
        ig_last_post_id: None,
        ig_last_post_type: None,
        ig_last_post_time: None,
        ig_queue_count: 0,
        ig_next_in_queue: None,
        fb_last_post_id: None,
        fb_last_post_type: None,
        fb_last_post_time: None,
        fb_queue_count: 0,
        fb_next_in_queue: None,
        queue_threads: Vec::new(),
        queue_instagram: Vec::new(),
        queue_facebook: Vec::new(),
        posted_threads: Vec::new(),
        posted_instagram: Vec::new(),
        posted_facebook: Vec::new(),
    };

    if profile.project_folder.trim().is_empty() {
        return Ok(state);
    }
    let project = profile.project_folder.trim_end_matches('\\');

    let (id, ty, time) = read_last_posted(project, "posted-index.json");
    state.last_post_id = id;
    state.last_post_type = ty;
    state.last_post_time = time;

    state.queue_threads = scan_queue_folder(project, &effective_channel_folder(&profile.queue_folder, "threads"), "threads", "posted-index.json");
    state.queue_count = state.queue_threads.iter().filter(|e| e.status == "antre").count();
    state.next_in_queue = next_eligible_queue_name(&state.queue_threads);
    state.posted_threads = read_posted_entries(project, "posted-index.json");

    let (id, ty, time) = read_last_posted(project, "ig-posted-index.json");
    state.ig_last_post_id = id;
    state.ig_last_post_type = ty;
    state.ig_last_post_time = time;

    state.queue_instagram = scan_queue_folder(project, &effective_channel_folder(&profile.queue_folder, "instagram"), "instagram", "ig-posted-index.json");
    state.ig_queue_count = state.queue_instagram.iter().filter(|e| e.status == "antre").count();
    state.ig_next_in_queue = next_eligible_queue_name(&state.queue_instagram);
    state.posted_instagram = read_posted_entries(project, "ig-posted-index.json");

    let (id, ty, time) = read_last_posted(project, "fb-posted-index.json");
    state.fb_last_post_id = id;
    state.fb_last_post_type = ty;
    state.fb_last_post_time = time;

    state.queue_facebook = scan_queue_folder(project, &effective_channel_folder(&profile.queue_folder, "facebook"), "facebook", "fb-posted-index.json");
    state.fb_queue_count = state.queue_facebook.iter().filter(|e| e.status == "antre").count();
    state.fb_next_in_queue = next_eligible_queue_name(&state.queue_facebook);
    state.posted_facebook = read_posted_entries(project, "fb-posted-index.json");

    Ok(state)
}

// ====================================================
// CEK TOKEN (Threads / Instagram / Facebook Halaman)
// Token dikirim ke proses node lewat environment variable, bukan argumen
// baris perintah, dan tidak pernah ditulis ke log. Node hanya memakai
// modul https bawaan, jadi tidak butuh folder proyek/npm install.
// ====================================================
#[derive(Serialize)]
struct TokenCheckResult {
    ok: bool,
    username: Option<String>,
    user_id: Option<String>,
    message: String,
}

#[tauri::command]
fn check_token(channel: String, access_token: String, node_exe_path: String) -> Result<TokenCheckResult, String> {
    if access_token.trim().is_empty() {
        return Ok(TokenCheckResult { ok: false, username: None, user_id: None, message: "Token belum diisi.".into() });
    }
    if node_exe_path.trim().is_empty() {
        return Err("Path node.exe belum diisi. Klik Deteksi di bagian Lokasi Program dulu.".into());
    }

    let url = match channel.as_str() {
        "threads" => "https://graph.threads.net/v1.0/me?fields=id,username",
        "instagram" => "https://graph.instagram.com/v23.0/me?fields=user_id,username",
        "facebook" => "https://graph.facebook.com/v23.0/me?fields=id,name",
        _ => return Err(format!("Channel tidak dikenal: {channel}")),
    };

    let script = r#"
const https = require('https');
const url = process.env.AKARIU_CHECK_URL + '&access_token=' + encodeURIComponent(process.env.AKARIU_CHECK_TOKEN || '');
https.get(url, { timeout: 20000 }, (res) => {
  let body = '';
  res.on('data', (c) => { body += c; });
  res.on('end', () => {
    try {
      const data = JSON.parse(body);
      if (res.statusCode >= 200 && res.statusCode < 300 && (data.id || data.user_id)) {
        console.log(JSON.stringify({ ok: true, username: data.username || data.name || null, user_id: String(data.user_id || data.id) }));
      } else {
        const msg = (data.error && data.error.message) || ('HTTP ' + res.statusCode);
        console.log(JSON.stringify({ ok: false, message: msg }));
      }
    } catch (e) {
      console.log(JSON.stringify({ ok: false, message: 'Respons tidak terbaca (HTTP ' + res.statusCode + ')' }));
    }
  });
}).on('error', (e) => {
  console.log(JSON.stringify({ ok: false, message: 'Gagal menghubungi server: ' + e.message }));
}).on('timeout', function () { this.destroy(); console.log(JSON.stringify({ ok: false, message: 'Timeout menghubungi server.' })); });
"#;

    let output = hidden_command(node_exe_path.trim())
        .arg("-e")
        .arg(script)
        .env("AKARIU_CHECK_URL", url)
        .env("AKARIU_CHECK_TOKEN", access_token.trim())
        .output()
        .map_err(|e| format!("Gagal menjalankan node.exe: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout.lines().last().unwrap_or("").trim();
    let parsed: serde_json::Value = serde_json::from_str(line)
        .map_err(|_| "Hasil cek token tidak terbaca.".to_string())?;

    let ok = parsed.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    let username = parsed.get("username").and_then(|v| v.as_str()).map(|s| s.to_string());
    let user_id = parsed.get("user_id").and_then(|v| v.as_str()).map(|s| s.to_string());
    let message = if ok {
        match (&username, channel.as_str()) {
            (Some(u), "facebook") => format!("Token HIDUP, Halaman {u}."),
            (Some(u), _) => format!("Token HIDUP, akun @{u}."),
            (None, _) => "Token HIDUP.".to_string(),
        }
    } else {
        let detail = parsed.get("message").and_then(|v| v.as_str()).unwrap_or("tidak diketahui");
        format!("Token MATI / ditolak: {detail}")
    };

    Ok(TokenCheckResult { ok, username, user_id, message })
}


// ====================================================
// BANTUAN INTERAKSI THREADS
// Cari postingan (keyword_search), draf balasan Gemini, kirim balasan.
// Token/key dikirim ke node lewat environment variable, tidak ke log.
// ====================================================
fn run_node_json(node_exe_path: &str, script: &str, envs: &[(&str, String)]) -> Result<serde_json::Value, String> {
    if node_exe_path.trim().is_empty() {
        return Err("Path node.exe belum diisi. Klik Deteksi di bagian Lokasi Program dulu.".into());
    }
    let mut cmd = hidden_command(node_exe_path.trim());
    cmd.arg("-e").arg(script);
    for (k, v) in envs { cmd.env(k, v); }
    let output = cmd.output().map_err(|e| format!("Gagal menjalankan node.exe: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout.lines().last().unwrap_or("").trim();
    serde_json::from_str(line).map_err(|_| "Hasil proses tidak terbaca.".to_string())
}

#[derive(Serialize)]
struct ThreadsPost {
    id: String,
    username: Option<String>,
    text: Option<String>,
    permalink: Option<String>,
    timestamp: Option<String>,
}

#[tauri::command]
fn threads_keyword_search(access_token: String, node_exe_path: String, keyword: String) -> Result<Vec<ThreadsPost>, String> {
    if access_token.trim().is_empty() { return Err("Token Threads belum diisi.".into()); }
    if keyword.trim().is_empty() { return Err("Kata kunci kosong.".into()); }
    let script = r#"
const https = require('https');
const q = encodeURIComponent(process.env.AKARIU_KEYWORD || '');
const url = 'https://graph.threads.net/v1.0/keyword_search?q=' + q + '&search_type=RECENT&fields=id,text,permalink,timestamp,username&limit=25&access_token=' + encodeURIComponent(process.env.AKARIU_TOKEN || '');
https.get(url, { timeout: 30000 }, (res) => {
  let body = '';
  res.on('data', (c) => { body += c; });
  res.on('end', () => {
    try {
      const data = JSON.parse(body);
      if (res.statusCode >= 200 && res.statusCode < 300) console.log(JSON.stringify({ ok: true, data: data.data || [] }));
      else console.log(JSON.stringify({ ok: false, message: (data.error && data.error.message) || ('HTTP ' + res.statusCode) }));
    } catch (e) { console.log(JSON.stringify({ ok: false, message: 'Respons tidak terbaca (HTTP ' + res.statusCode + ')' })); }
  });
}).on('error', (e) => console.log(JSON.stringify({ ok: false, message: 'Gagal menghubungi server: ' + e.message })));
"#;
    let v = run_node_json(&node_exe_path, script, &[("AKARIU_TOKEN", access_token.trim().to_string()), ("AKARIU_KEYWORD", keyword.trim().to_string())])?;
    if !v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false) {
        return Err(v.get("message").and_then(|x| x.as_str()).unwrap_or("Pencarian gagal.").to_string());
    }
    let mut posts = Vec::new();
    if let Some(arr) = v.get("data").and_then(|x| x.as_array()) {
        for p in arr {
            if let Some(id) = p.get("id").and_then(|x| x.as_str()) {
                posts.push(ThreadsPost {
                    id: id.to_string(),
                    username: p.get("username").and_then(|x| x.as_str()).map(|s| s.to_string()),
                    text: p.get("text").and_then(|x| x.as_str()).map(|s| s.to_string()),
                    permalink: p.get("permalink").and_then(|x| x.as_str()).map(|s| s.to_string()),
                    timestamp: p.get("timestamp").and_then(|x| x.as_str()).map(|s| s.to_string()),
                });
            }
        }
    }
    Ok(posts)
}

#[tauri::command]
fn threads_get_post(access_token: String, node_exe_path: String, post_id: String) -> Result<ThreadsPost, String> {
    if access_token.trim().is_empty() { return Err("Token Threads belum diisi.".into()); }
    if post_id.trim().is_empty() { return Err("ID postingan kosong.".into()); }
    let script = r#"
const https = require('https');
const id = encodeURIComponent(process.env.AKARIU_POST_ID || '');
const url = 'https://graph.threads.net/v1.0/' + id + '?fields=id,text,permalink,timestamp,username&access_token=' + encodeURIComponent(process.env.AKARIU_TOKEN || '');
https.get(url, { timeout: 30000 }, (res) => {
  let body = '';
  res.on('data', (c) => { body += c; });
  res.on('end', () => {
    try {
      const data = JSON.parse(body);
      if (res.statusCode >= 200 && res.statusCode < 300) console.log(JSON.stringify({ ok: true, data }));
      else console.log(JSON.stringify({ ok: false, message: (data.error && data.error.message) || ('HTTP ' + res.statusCode) }));
    } catch (e) { console.log(JSON.stringify({ ok: false, message: 'Respons tidak terbaca (HTTP ' + res.statusCode + ')' })); }
  });
}).on('error', (e) => console.log(JSON.stringify({ ok: false, message: 'Gagal menghubungi server: ' + e.message })));
"#;
    let v = run_node_json(&node_exe_path, script, &[("AKARIU_TOKEN", access_token.trim().to_string()), ("AKARIU_POST_ID", post_id.trim().to_string())])?;
    if !v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false) {
        return Err(v.get("message").and_then(|x| x.as_str()).unwrap_or("Postingan tidak terbaca.").to_string());
    }
    let d = v.get("data").cloned().unwrap_or(serde_json::Value::Null);
    Ok(ThreadsPost {
        id: d.get("id").and_then(|x| x.as_str()).unwrap_or(post_id.trim()).to_string(),
        username: d.get("username").and_then(|x| x.as_str()).map(|s| s.to_string()),
        text: d.get("text").and_then(|x| x.as_str()).map(|s| s.to_string()),
        permalink: d.get("permalink").and_then(|x| x.as_str()).map(|s| s.to_string()),
        timestamp: d.get("timestamp").and_then(|x| x.as_str()).map(|s| s.to_string()),
    })
}

#[tauri::command]
fn gemini_draft(gemini_api_keys: Vec<String>, node_exe_path: String, prompt: String) -> Result<String, String> {
    let keys: Vec<String> = gemini_api_keys.into_iter().map(|k| k.trim().to_string()).filter(|k| !k.is_empty()).collect();
    if keys.is_empty() { return Err("Gemini API key belum diisi di profil.".into()); }
    let script = r#"
const https = require('https');
const keys = (process.env.AKARIU_GEMINI_KEYS || '').split(',').filter(Boolean);
const prompt = process.env.AKARIU_PROMPT || '';
const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
let lastError = '';
function attempt(i, m) {
  if (i >= keys.length) { console.log(JSON.stringify({ ok: false, message: 'Semua Gemini key gagal: ' + lastError })); return; }
  if (m >= models.length) { attempt(i + 1, 0); return; }
  const payload = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
  const req = https.request('https://generativelanguage.googleapis.com/v1beta/models/' + models[m] + ':generateContent?key=' + encodeURIComponent(keys[i]),
    { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }, timeout: 60000 }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => {
      try {
        const data = JSON.parse(body);
        const text = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
        if (text) console.log(JSON.stringify({ ok: true, text: text.trim() }));
        else {
          lastError = 'model ' + models[m] + ' HTTP ' + res.statusCode + ': ' + ((data.error && data.error.message) || 'respons kosong');
          attempt(i, m + 1);
        }
      } catch (e) { lastError = 'model ' + models[m] + ': ' + e.message; attempt(i, m + 1); }
    });
  });
  req.on('error', (e) => { lastError = 'model ' + models[m] + ': ' + e.message; attempt(i, m + 1); });
  req.on('timeout', function () { this.destroy(); lastError = 'model ' + models[m] + ': timeout'; attempt(i, m + 1); });
  req.end(payload);
}
attempt(0, 0);
"#;
    let v = run_node_json(&node_exe_path, script, &[("AKARIU_GEMINI_KEYS", keys.join(",")), ("AKARIU_PROMPT", prompt)])?;
    if v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false) {
        Ok(v.get("text").and_then(|x| x.as_str()).unwrap_or("").to_string())
    } else {
        Err(v.get("message").and_then(|x| x.as_str()).unwrap_or("Gemini gagal.").to_string())
    }
}
#[tauri::command]
fn threads_reply(access_token: String, node_exe_path: String, user_id: String, post_id: String, text: String) -> Result<String, String> {
    if access_token.trim().is_empty() || user_id.trim().is_empty() { return Err("Token/User ID Threads belum diisi.".into()); }
    if text.trim().is_empty() { return Err("Teks balasan kosong.".into()); }
    if text.chars().count() > 500 { return Err("Balasan melebihi 500 karakter.".into()); }
    let script = r#"
const https = require('https');
const token = process.env.AKARIU_TOKEN || '';
const userId = process.env.AKARIU_USER_ID || '';
function post(path, params) {
  return new Promise((resolve) => {
    const payload = new URLSearchParams(Object.assign({}, params, { access_token: token })).toString();
    const req = https.request('https://graph.threads.net/v1.0' + path,
      { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(payload) }, timeout: 60000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => { try { resolve({ status: res.statusCode, data: JSON.parse(body) }); } catch (e) { resolve({ status: res.statusCode, data: {} }); } });
    });
    req.on('error', (e) => resolve({ status: 0, data: { error: { message: e.message } } }));
    req.end(payload);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const c = await post('/' + userId + '/threads', { media_type: 'TEXT', text: process.env.AKARIU_TEXT || '', reply_to_id: process.env.AKARIU_POST_ID || '' });
  if (!(c.status >= 200 && c.status < 300 && c.data.id)) {
    console.log(JSON.stringify({ ok: false, message: (c.data.error && c.data.error.message) || ('HTTP ' + c.status) })); return;
  }
  await sleep(3000);
  for (let i = 0; i < 6; i++) {
    const p = await post('/' + userId + '/threads_publish', { creation_id: c.data.id });
    if (p.status >= 200 && p.status < 300 && p.data.id) { console.log(JSON.stringify({ ok: true, id: String(p.data.id) })); return; }
    const msg = (p.data.error && p.data.error.message) || '';
    if (!/not ready|not available|wait/i.test(msg)) { console.log(JSON.stringify({ ok: false, message: msg || ('HTTP ' + p.status) })); return; }
    await sleep(5000);
  }
  console.log(JSON.stringify({ ok: false, message: 'Container balasan belum siap diterbitkan.' }));
})();
"#;
    let v = run_node_json(&node_exe_path, script, &[
        ("AKARIU_TOKEN", access_token.trim().to_string()),
        ("AKARIU_USER_ID", user_id.trim().to_string()),
        ("AKARIU_POST_ID", post_id.trim().to_string()),
        ("AKARIU_TEXT", text.trim().to_string()),
    ])?;
    if v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false) {
        Ok(v.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string())
    } else {
        Err(v.get("message").and_then(|x| x.as_str()).unwrap_or("Balasan gagal terkirim.").to_string())
    }
}

// ==== FITUR MATIKAN BOT (OFF) ====
#[tauri::command]
fn disable_schedule(profile_name: String) -> Result<String, String> {
    cleanup_tasks_for_profile(&profile_name);
    Ok("Bot berhasil DIMATIKAN. Semua jadwal telah dicabut dari Task Scheduler.".into())
}
#[derive(Serialize)]
struct FbPageTokenResult { ok: bool, page_id: Option<String>, page_name: Option<String>, page_access_token: Option<String>, message: String }

#[tauri::command]
fn fb_exchange_page_token(app_id: String, app_secret: String, user_token: String, page_id: String, node_exe_path: String) -> Result<FbPageTokenResult, String> {
    if app_id.trim().is_empty() || app_secret.trim().is_empty() || user_token.trim().is_empty() {
        return Ok(FbPageTokenResult { ok: false, page_id: None, page_name: None, page_access_token: None, message: "App ID, App Secret, dan token pengguna wajib diisi.".into() });
    }
    if node_exe_path.trim().is_empty() { return Err("Path node.exe belum diisi.".into()); }
    let script = r#"
const https = require('https');
function get(url){return new Promise((resolve)=>{https.get(url,{timeout:30000},(res)=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(b)})}catch(e){resolve({status:res.statusCode,data:{}})}})}).on('error',e=>resolve({status:0,data:{error:{message:e.message}}}))})}
(async()=>{
  const ex = await get('https://graph.facebook.com/v23.0/oauth/access_token?grant_type=fb_exchange_token&client_id='+encodeURIComponent(process.env.AKARIU_APP_ID)+'&client_secret='+encodeURIComponent(process.env.AKARIU_APP_SECRET)+'&fb_exchange_token='+encodeURIComponent(process.env.AKARIU_USER_TOKEN));
  if(!ex.data.access_token){console.log(JSON.stringify({ok:false,message:'Tukar token gagal: '+((ex.data.error&&ex.data.error.message)||('HTTP '+ex.status))}));return;}
  const acc = await get('https://graph.facebook.com/v23.0/me/accounts?fields=id,name,access_token&access_token='+encodeURIComponent(ex.data.access_token));
  const pages = acc.data.data||[];
  const wanted = (process.env.AKARIU_PAGE_ID||'').trim();
  const page = wanted ? pages.find(p=>String(p.id)===wanted) : pages[0];
  if(!page){console.log(JSON.stringify({ok:false,message:'Halaman tidak ditemukan di akun ini. Halaman tersedia: '+pages.map(p=>p.name+' ('+p.id+')').join(', ')}));return;}
  console.log(JSON.stringify({ok:true,page_id:String(page.id),page_name:page.name,page_access_token:page.access_token,message:'Token Halaman jangka panjang berhasil dibuat untuk '+page.name+'.'}));
})();
"#;
    let v = run_node_json(&node_exe_path, script, &[("AKARIU_APP_ID", app_id.trim().to_string()),("AKARIU_APP_SECRET", app_secret.trim().to_string()),("AKARIU_USER_TOKEN", user_token.trim().to_string()),("AKARIU_PAGE_ID", page_id.trim().to_string())])?;
    Ok(FbPageTokenResult {
        ok: v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false),
        page_id: v.get("page_id").and_then(|x| x.as_str()).map(|s| s.to_string()),
        page_name: v.get("page_name").and_then(|x| x.as_str()).map(|s| s.to_string()),
        page_access_token: v.get("page_access_token").and_then(|x| x.as_str()).map(|s| s.to_string()),
        message: v.get("message").and_then(|x| x.as_str()).unwrap_or("Gagal.").to_string(),
    })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            list_profiles,
            get_active_profile,
            load_profile,
            create_profile,
            delete_profile,
            save_profile,
            apply_schedule,
            setup_project,
            detect_node_path,
            disable_schedule, 
            get_dashboard_data,
            move_queue_item,
            check_token,
            threads_keyword_search,
            threads_get_post,
            gemini_draft,
            threads_reply,
            fb_exchange_page_token
        ])
        .run(tauri::generate_context!())
        .expect("Gagal menjalankan aplikasi Tauri");
}
