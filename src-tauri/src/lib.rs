use iota_stronghold::{KeyProvider, SnapshotPath, Stronghold};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fmt::Write as _,
    fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_updater::UpdaterExt;
use zeroize::Zeroizing;

const VAULT_CLIENT: &[u8] = b"wallet";
const VAULT_RECORD: &[u8] = b"credentials";
const EXTENSION_ORIGIN: &str = "chrome-extension://plhihfdabbmbaagoibbofaljnopekchb";
const PROTECTED_TOKEN_HEADER: &[u8] = b"WSP1";

#[derive(Clone, Deserialize, Serialize)]
struct StoredAccount {
    id: String,
    username: String,
    password: String,
}

#[derive(Clone, Deserialize, Serialize)]
struct StoredSite {
    id: String,
    url: String,
    name: String,
    accounts: Vec<StoredAccount>,
}

struct OpenVault {
    stronghold: Stronghold,
    snapshot_path: SnapshotPath,
    key_provider: KeyProvider,
}

#[derive(Clone)]
struct VaultState {
    path: PathBuf,
    open: Arc<Mutex<Option<OpenVault>>>,
}

fn derive_vault_key(password: &str) -> Vec<u8> {
    let config = argon2::Config {
        variant: argon2::Variant::Argon2id,
        version: argon2::Version::Version13,
        mem_cost: 65_536,
        time_cost: 3,
        lanes: 1,
        hash_length: 32,
        ..Default::default()
    };

    argon2::hash_raw(
        password.as_bytes(),
        b"com.wallet.segura.stronghold.v1",
        &config,
    )
    .expect("failed to derive the Stronghold key")
}

#[tauri::command]
async fn unlock_vault(
    state: State<'_, VaultState>,
    password: String,
) -> Result<Vec<StoredSite>, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let snapshot_path = SnapshotPath::from_path(&state.path);
        let key_provider = KeyProvider::try_from(Zeroizing::new(derive_vault_key(&password)))
            .map_err(|error| format!("No se pudo preparar la clave: {error}"))?;
        let stronghold = Stronghold::default();
        let snapshot_exists = snapshot_path.exists();
        if snapshot_path.exists() {
            stronghold
                .load_snapshot(&key_provider, &snapshot_path)
                .map_err(|_| "Contraseña maestra incorrecta o vault dañado".to_string())?;
        }

        let client = if snapshot_exists {
            stronghold
                .load_client(VAULT_CLIENT.to_vec())
                .map_err(|error| format!("No se pudo cargar el contenido del vault: {error}"))?
        } else {
            stronghold
                .create_client(VAULT_CLIENT.to_vec())
                .map_err(|error| format!("No se pudo crear el cliente del vault: {error}"))?
        };
        let sites = match client
            .store()
            .get(VAULT_RECORD)
            .map_err(|error| format!("No se pudieron leer las credenciales: {error}"))?
        {
            Some(data) => serde_json::from_slice(&data)
                .map_err(|_| "El contenido del vault no es válido".to_string())?,
            None => Vec::new(),
        };

        let mut open = state
            .open
            .lock()
            .map_err(|_| "El vault no está disponible".to_string())?;
        *open = Some(OpenVault {
            stronghold,
            snapshot_path,
            key_provider,
        });
        Ok(sites)
    })
    .await
    .map_err(|error| format!("La tarea de desbloqueo falló: {error}"))?
}

#[tauri::command]
async fn save_vault_sites(
    state: State<'_, VaultState>,
    sites: Vec<StoredSite>,
) -> Result<(), String> {
    let open = state.open.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let guard = open
            .lock()
            .map_err(|_| "El vault no está disponible".to_string())?;
        let vault = guard
            .as_ref()
            .ok_or_else(|| "El vault está bloqueado".to_string())?;
        let client = vault
            .stronghold
            .get_client(VAULT_CLIENT.to_vec())
            .map_err(|error| format!("No se pudo abrir el cliente del vault: {error}"))?;
        let value = serde_json::to_vec(&sites)
            .map_err(|_| "No se pudieron codificar las credenciales".to_string())?;
        client
            .store()
            .insert(VAULT_RECORD.to_vec(), value, None)
            .map_err(|error| format!("No se pudieron guardar las credenciales: {error}"))?;
        backup_snapshot(vault.snapshot_path.as_path())?;
        vault
            .stronghold
            .commit_with_keyprovider(&vault.snapshot_path, &vault.key_provider)
            .map_err(|error| format!("No se pudo persistir el vault: {error}"))?;
        Ok(())
    })
    .await
    .map_err(|error| format!("La tarea de guardado falló: {error}"))?
}

#[tauri::command]
async fn export_vault(state: State<'_, VaultState>, destination: String) -> Result<(), String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let destination = PathBuf::from(destination);
        let guard = state
            .open
            .lock()
            .map_err(|_| "El vault no está disponible".to_string())?;
        let vault = guard
            .as_ref()
            .ok_or_else(|| "El vault está bloqueado".to_string())?;

        if !vault.snapshot_path.exists() {
            return Err("El vault todavía no se ha guardado".to_string());
        }
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("No se pudo preparar la carpeta de destino: {error}"))?;
        }
        fs::copy(vault.snapshot_path.as_path(), &destination)
            .map_err(|error| format!("No se pudo exportar el respaldo cifrado: {error}"))?;
        Ok(())
    })
    .await
    .map_err(|error| format!("La tarea de exportación falló: {error}"))?
}

#[tauri::command]
async fn import_vault(
    state: State<'_, VaultState>,
    source: String,
    password: String,
) -> Result<Vec<StoredSite>, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let source = PathBuf::from(source);
        let metadata = fs::metadata(&source)
            .map_err(|error| format!("No se pudo abrir el respaldo: {error}"))?;
        if !metadata.is_file() || metadata.len() == 0 {
            return Err("El respaldo seleccionado está vacío o no es un archivo".to_string());
        }
        if metadata.len() > 100 * 1024 * 1024 {
            return Err("El respaldo supera el límite de 100 MB".to_string());
        }

        let source_snapshot = SnapshotPath::from_path(&source);
        let key_provider = KeyProvider::try_from(Zeroizing::new(derive_vault_key(&password)))
            .map_err(|error| format!("No se pudo preparar la clave: {error}"))?;
        let stronghold = Stronghold::default();
        stronghold
            .load_snapshot(&key_provider, &source_snapshot)
            .map_err(|_| "Contraseña incorrecta o respaldo cifrado dañado".to_string())?;
        let client = stronghold
            .load_client(VAULT_CLIENT.to_vec())
            .map_err(|_| "El archivo no es un respaldo válido de Wallet Segura".to_string())?;
        let data = client
            .store()
            .get(VAULT_RECORD)
            .map_err(|_| "No se pudieron leer las credenciales del respaldo".to_string())?
            .ok_or_else(|| "El respaldo no contiene credenciales".to_string())?;
        let sites: Vec<StoredSite> = serde_json::from_slice(&data)
            .map_err(|_| "El contenido del respaldo no es válido".to_string())?;

        if let Some(parent) = state.path.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("No se pudo preparar la carpeta del vault: {error}"))?;
        }

        let same_file = source
            .canonicalize()
            .ok()
            .zip(state.path.canonicalize().ok())
            .is_some_and(|(left, right)| left == right);
        if !same_file {
            let temporary = state.path.with_extension("hold.importing");
            if temporary.exists() {
                fs::remove_file(&temporary).map_err(|error| {
                    format!("No se pudo limpiar una importación anterior: {error}")
                })?;
            }
            fs::copy(&source, &temporary)
                .map_err(|error| format!("No se pudo preparar el respaldo importado: {error}"))?;
            backup_snapshot(&state.path)?;
            if state.path.exists() {
                fs::remove_file(&state.path)
                    .map_err(|error| format!("No se pudo reemplazar el vault actual: {error}"))?;
            }
            if let Err(error) = fs::rename(&temporary, &state.path) {
                let previous = PathBuf::from(format!("{}.bak.1", state.path.display()));
                if previous.exists() {
                    let _ = fs::copy(previous, &state.path);
                }
                return Err(format!("No se pudo activar el respaldo importado: {error}"));
            }
        }

        let mut open = state
            .open
            .lock()
            .map_err(|_| "El vault no está disponible".to_string())?;
        *open = Some(OpenVault {
            stronghold,
            snapshot_path: SnapshotPath::from_path(&state.path),
            key_provider,
        });
        Ok(sites)
    })
    .await
    .map_err(|error| format!("La tarea de importación falló: {error}"))?
}

#[tauri::command]
async fn lock_vault(state: State<'_, VaultState>) -> Result<(), String> {
    {
        let mut guard = state
            .open
            .lock()
            .map_err(|_| "El vault no está disponible".to_string())?;
        guard.take();
    }
    return Ok(());
    #[allow(unreachable_code)]
    let open = state.open.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let vault = open
            .lock()
            .map_err(|_| "El vault no está disponible".to_string())?
            .take();
        if let Some(vault) = vault {
            vault
                .stronghold
                .commit_with_keyprovider(&vault.snapshot_path, &vault.key_provider)
                .map_err(|error| format!("No se pudo cerrar el vault: {error}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|error| format!("La tarea de bloqueo falló: {error}"))?
}

fn backup_snapshot(path: &std::path::Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    for index in (1..=2).rev() {
        let source = PathBuf::from(format!("{}.bak.{index}", path.display()));
        let destination = PathBuf::from(format!("{}.bak.{}", path.display(), index + 1));
        if source.exists() {
            fs::copy(&source, &destination)
                .map_err(|error| format!("No se pudo rotar el respaldo: {error}"))?;
        }
    }
    fs::copy(path, PathBuf::from(format!("{}.bak.1", path.display())))
        .map_err(|error| format!("No se pudo crear el respaldo: {error}"))?;
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CredentialRequest {
    request_id: String,
    domain: String,
}

#[derive(Serialize)]
struct Credential {
    username: String,
    password: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AvailableUpdate {
    version: String,
    notes: Option<String>,
}

#[tauri::command]
async fn check_for_update(app: tauri::AppHandle) -> Result<Option<AvailableUpdate>, String> {
    let updater = app
        .updater()
        .map_err(|error| format!("No se pudo iniciar el actualizador: {error}"))?;
    let update = updater
        .check()
        .await
        .map_err(|error| format!("No se pudo buscar una actualización: {error}"))?;
    Ok(update.map(|release| AvailableUpdate {
        version: release.version,
        notes: release.body,
    }))
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    let updater = app
        .updater()
        .map_err(|error| format!("No se pudo iniciar el actualizador: {error}"))?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|error| format!("No se pudo descargar la actualización: {error}"))?
    else {
        return Ok(());
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|error| format!("No se pudo instalar la actualización: {error}"))?;
    app.restart();
}

enum BridgeReply {
    Credential(Credential),
    Rejected(String),
}

struct BridgeInner {
    secret: Mutex<PairingSecret>,
    sequence: AtomicU64,
    pending: Mutex<HashMap<String, mpsc::SyncSender<BridgeReply>>>,
}

struct PairingSecret {
    token: String,
    path: PathBuf,
}

#[derive(Clone)]
struct BridgeState(Arc<BridgeInner>);

impl BridgeState {
    fn new(pairing_token_path: &std::path::Path) -> std::io::Result<Self> {
        let token = load_or_create_pairing_token(pairing_token_path)?;
        Ok(Self(Arc::new(BridgeInner {
            secret: Mutex::new(PairingSecret {
                token,
                path: pairing_token_path.to_path_buf(),
            }),
            sequence: AtomicU64::new(1),
            pending: Mutex::new(HashMap::new()),
        })))
    }
}

fn load_or_create_pairing_token(path: &std::path::Path) -> std::io::Result<String> {
    if let Ok(stored) = fs::read(path) {
        let decrypted = if stored.starts_with(PROTECTED_TOKEN_HEADER) {
            unprotect_for_current_user(&stored[PROTECTED_TOKEN_HEADER.len()..])?
        } else {
            stored
        };
        let token = String::from_utf8_lossy(&decrypted);
        let token = token.trim();
        if token.len() == 32 && token.chars().all(|character| character.is_ascii_hexdigit()) {
            let token = token.to_ascii_lowercase();
            save_pairing_token(path, &token)?;
            return Ok(token);
        }
    }

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let token = generate_pairing_token();
    save_pairing_token(path, &token)?;
    Ok(token)
}

fn save_pairing_token(path: &std::path::Path, token: &str) -> std::io::Result<()> {
    let protected = protect_for_current_user(token.as_bytes())?;
    let mut contents = Vec::with_capacity(PROTECTED_TOKEN_HEADER.len() + protected.len());
    contents.extend_from_slice(PROTECTED_TOKEN_HEADER);
    contents.extend_from_slice(&protected);
    fs::write(path, contents)
}

#[cfg(windows)]
fn protect_for_current_user(value: &[u8]) -> std::io::Result<Vec<u8>> {
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB},
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: value.len() as u32,
        pbData: value.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let succeeded = unsafe {
        CryptProtectData(
            &input,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if succeeded == 0 {
        return Err(std::io::Error::last_os_error());
    }
    let protected =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe { LocalFree(output.pbData as _) };
    Ok(protected)
}

#[cfg(windows)]
fn unprotect_for_current_user(value: &[u8]) -> std::io::Result<Vec<u8>> {
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    let input = CRYPT_INTEGER_BLOB {
        cbData: value.len() as u32,
        pbData: value.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let succeeded = unsafe {
        CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if succeeded == 0 {
        return Err(std::io::Error::last_os_error());
    }
    let clear =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe { LocalFree(output.pbData as _) };
    Ok(clear)
}

#[cfg(not(windows))]
fn protect_for_current_user(value: &[u8]) -> std::io::Result<Vec<u8>> {
    Ok(value.to_vec())
}

#[cfg(not(windows))]
fn unprotect_for_current_user(value: &[u8]) -> std::io::Result<Vec<u8>> {
    Ok(value.to_vec())
}

fn generate_pairing_token() -> String {
    let mut bytes = [0_u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);
    let mut token = String::with_capacity(32);
    for byte in bytes {
        let _ = write!(&mut token, "{byte:02x}");
    }
    token
}

#[tauri::command]
fn get_pairing_code(state: State<'_, BridgeState>) -> String {
    state
        .0
        .secret
        .lock()
        .map(|secret| secret.token.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn regenerate_pairing_code(state: State<'_, BridgeState>) -> Result<String, String> {
    let mut secret = state
        .0
        .secret
        .lock()
        .map_err(|_| "El emparejamiento no está disponible")?;
    let token = generate_pairing_token();
    save_pairing_token(&secret.path, &token)
        .map_err(|error| format!("No se pudo proteger el nuevo código: {error}"))?;
    secret.token = token.clone();
    Ok(token)
}

#[tauri::command]
fn respond_credential_request(
    state: State<'_, BridgeState>,
    request_id: String,
    username: Option<String>,
    password: Option<String>,
    error: Option<String>,
) -> Result<(), String> {
    let sender = state
        .0
        .pending
        .lock()
        .map_err(|_| "El puente local no está disponible".to_string())?
        .remove(&request_id)
        .ok_or_else(|| "La solicitud ya expiró".to_string())?;

    let reply = match (username, password) {
        (Some(username), Some(password)) => {
            BridgeReply::Credential(Credential { username, password })
        }
        _ => BridgeReply::Rejected(error.unwrap_or_else(|| "Solicitud rechazada".to_string())),
    };
    sender
        .send(reply)
        .map_err(|_| "La solicitud ya expiró".to_string())
}

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_main_window(app);
    }));
    builder = builder.plugin(tauri_plugin_biometry::init());

    builder
        // Stronghold requires exactly 32 bytes. Argon2id turns the variable-length
        // master password into that fixed-size encryption key.
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            greet,
            unlock_vault,
            save_vault_sites,
            export_vault,
            import_vault,
            lock_vault,
            get_pairing_code,
            regenerate_pairing_code,
            respond_credential_request,
            check_for_update,
            install_update
        ])
        .setup(|app| {
            let vault_path = app.path().app_data_dir()?.join("wallet.hold");
            app.manage(VaultState {
                path: vault_path,
                open: Arc::new(Mutex::new(None)),
            });
            let bridge = BridgeState::new(&app.path().app_data_dir()?.join("pairing-token"))?;
            app.manage(bridge.clone());
            start_extension_bridge(app.handle().clone(), bridge);

            let open = MenuItem::with_id(app, "open", "Abrir Wallet Segura", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;

            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("Wallet Segura — ejecutándose en segundo plano")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;

            if let Some(window) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon() {
                    window.set_icon(icon.clone())?;
                }
                let close_window = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        // The frontend unloads Stronghold when it receives this event.
                        // Keeping the webview alive lets the tray reopen it instantly.
                        let _ = close_window.emit("wallet-lock-requested", ());
                        let _ = close_window.hide();
                    }
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn start_extension_bridge(app: tauri::AppHandle, state: BridgeState) {
    std::thread::spawn(move || {
        let listener = match TcpListener::bind("127.0.0.1:18945") {
            Ok(listener) => listener,
            Err(error) => {
                eprintln!("Wallet extension bridge could not start: {error}");
                return;
            }
        };
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            let state = state.clone();
            std::thread::spawn(move || handle_extension_request(stream, app, state));
        }
    });
}

#[derive(Deserialize)]
struct DomainRequest {
    domain: String,
}

fn handle_extension_request(mut stream: TcpStream, app: tauri::AppHandle, state: BridgeState) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let Some((method, path, headers, body)) = read_http_request(&mut stream) else {
        return write_http(&mut stream, 400, r#"{"error":"Solicitud inválida"}"#);
    };

    let valid_origin = headers
        .get("origin")
        .is_some_and(|origin| origin == EXTENSION_ORIGIN);
    if !valid_origin {
        return write_http(
            &mut stream,
            403,
            r#"{"error":"Origen de extensión no autorizado"}"#,
        );
    }
    if method == "OPTIONS" {
        return write_http(&mut stream, 204, "");
    }
    if method != "POST" || path != "/v1/credentials" {
        return write_http(&mut stream, 404, r#"{"error":"No encontrado"}"#);
    }

    let current_token = state
        .0
        .secret
        .lock()
        .map(|secret| secret.token.clone())
        .unwrap_or_default();
    let authorized = headers
        .get("authorization")
        .and_then(|value| value.strip_prefix("Bearer "))
        .is_some_and(|token| token == current_token);
    if !authorized {
        return write_http(&mut stream, 401, r#"{"error":"Código no válido"}"#);
    }

    let Ok(payload) = serde_json::from_slice::<DomainRequest>(&body) else {
        return write_http(&mut stream, 400, r#"{"error":"Dominio inválido"}"#);
    };
    let domain = payload
        .domain
        .trim()
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if domain.is_empty()
        || domain.len() > 253
        || !domain
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        return write_http(&mut stream, 400, r#"{"error":"Dominio inválido"}"#);
    }

    let request_id = state.0.sequence.fetch_add(1, Ordering::Relaxed).to_string();
    let (sender, receiver) = mpsc::sync_channel(1);
    if let Ok(mut pending) = state.0.pending.lock() {
        pending.insert(request_id.clone(), sender);
    } else {
        return write_http(&mut stream, 500, r#"{"error":"Puente no disponible"}"#);
    }

    show_main_window(&app);
    let request = CredentialRequest {
        request_id: request_id.clone(),
        domain,
    };
    if app.emit("wallet-credential-request", request).is_err() {
        if let Ok(mut pending) = state.0.pending.lock() {
            pending.remove(&request_id);
        }
        return write_http(&mut stream, 500, r#"{"error":"App no disponible"}"#);
    }

    match receiver.recv_timeout(Duration::from_secs(60)) {
        Ok(BridgeReply::Credential(credential)) => {
            let json = serde_json::to_string(&credential).unwrap_or_else(|_| "{}".to_string());
            write_http(&mut stream, 200, &json);
            hide_and_lock_main_window(&app);
        }
        Ok(BridgeReply::Rejected(reason)) => {
            let json = serde_json::json!({ "error": reason }).to_string();
            write_http(&mut stream, 403, &json);
        }
        Err(_) => {
            if let Ok(mut pending) = state.0.pending.lock() {
                pending.remove(&request_id);
            }
            write_http(&mut stream, 408, r#"{"error":"Solicitud expirada"}"#);
        }
    }
}

fn read_http_request(
    stream: &mut TcpStream,
) -> Option<(String, String, HashMap<String, String>, Vec<u8>)> {
    let mut data = Vec::with_capacity(2048);
    let mut chunk = [0_u8; 1024];
    let header_end;
    loop {
        let count = stream.read(&mut chunk).ok()?;
        if count == 0 || data.len() + count > 16_384 {
            return None;
        }
        data.extend_from_slice(&chunk[..count]);
        if let Some(position) = data.windows(4).position(|window| window == b"\r\n\r\n") {
            header_end = position + 4;
            break;
        }
    }
    let head = std::str::from_utf8(&data[..header_end]).ok()?;
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split_whitespace();
    let method = first.next()?.to_string();
    let path = first.next()?.to_string();
    let mut headers = HashMap::new();
    for line in lines.filter(|line| !line.is_empty()) {
        let (name, value) = line.split_once(':')?;
        headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
    }
    let content_length = headers
        .get("content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if content_length > 8_192 {
        return None;
    }
    while data.len() < header_end + content_length {
        let count = stream.read(&mut chunk).ok()?;
        if count == 0 {
            return None;
        }
        data.extend_from_slice(&chunk[..count]);
    }
    Some((
        method,
        path,
        headers,
        data[header_end..header_end + content_length].to_vec(),
    ))
}

fn write_http(stream: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        408 => "Request Timeout",
        _ => "Internal Server Error",
    };
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nAccess-Control-Allow-Origin: {EXTENSION_ORIGIN}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn hide_and_lock_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("wallet-lock-requested", ());
        let _ = window.hide();
    }
}

#[cfg(test)]
mod tests {
    use super::{
        backup_snapshot, derive_vault_key, load_or_create_pairing_token, PROTECTED_TOKEN_HEADER,
        VAULT_CLIENT, VAULT_RECORD,
    };
    use iota_stronghold::{KeyProvider, SnapshotPath, Stronghold};
    use std::{convert::TryFrom, fs};
    use zeroize::Zeroizing;

    #[test]
    fn stronghold_key_has_required_length_and_is_deterministic() {
        let first = derive_vault_key("una contraseña maestra larga");
        let second = derive_vault_key("una contraseña maestra larga");
        assert_eq!(first.len(), 32);
        assert_eq!(first, second);
    }

    #[test]
    fn pairing_token_is_reused_after_restart() {
        let path =
            std::env::temp_dir().join(format!("wallet-pairing-token-{}", rand::random::<u64>()));
        let first = load_or_create_pairing_token(&path).unwrap();
        let second = load_or_create_pairing_token(&path).unwrap();

        assert_eq!(first, second);
        assert_eq!(first.len(), 32);
        let stored = fs::read(&path).unwrap();
        assert!(stored.starts_with(PROTECTED_TOKEN_HEADER));
        assert!(!stored
            .windows(first.len())
            .any(|window| window == first.as_bytes()));
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn existing_snapshot_restores_the_persisted_client() {
        let path = std::env::temp_dir().join(format!(
            "wallet-test-{}-{}.hold",
            std::process::id(),
            rand::random::<u64>()
        ));
        let snapshot_path = SnapshotPath::from_path(&path);
        let key = || KeyProvider::try_from(Zeroizing::new(vec![7_u8; 32])).unwrap();

        let writer = Stronghold::default();
        let client = writer.create_client(VAULT_CLIENT.to_vec()).unwrap();
        client
            .store()
            .insert(VAULT_RECORD.to_vec(), b"saved".to_vec(), None)
            .unwrap();
        writer
            .commit_with_keyprovider(&snapshot_path, &key())
            .unwrap();

        let reader = Stronghold::default();
        reader.load_snapshot(&key(), &snapshot_path).unwrap();
        let client = reader.load_client(VAULT_CLIENT.to_vec()).unwrap();
        assert_eq!(
            client.store().get(VAULT_RECORD).unwrap(),
            Some(b"saved".to_vec())
        );

        fs::remove_file(path).unwrap();
    }

    #[test]
    fn backups_are_rotated_before_overwrite() {
        let path = std::env::temp_dir().join(format!(
            "wallet-backup-test-{}-{}.hold",
            std::process::id(),
            rand::random::<u64>()
        ));
        fs::write(&path, b"first").unwrap();
        backup_snapshot(&path).unwrap();
        fs::write(&path, b"second").unwrap();
        backup_snapshot(&path).unwrap();

        assert_eq!(
            fs::read(format!("{}.bak.1", path.display())).unwrap(),
            b"second"
        );
        assert_eq!(
            fs::read(format!("{}.bak.2", path.display())).unwrap(),
            b"first"
        );

        fs::remove_file(&path).unwrap();
        fs::remove_file(format!("{}.bak.1", path.display())).unwrap();
        fs::remove_file(format!("{}.bak.2", path.display())).unwrap();
    }
}
