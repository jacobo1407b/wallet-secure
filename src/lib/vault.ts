import { invoke } from "@tauri-apps/api/core";
import { checkStatus, getData, hasData, setData } from "@choochmeque/tauri-plugin-biometry-api";

const BIOMETRY_RECORD = { domain: "com.wallet.segura", name: "vault-master-key" };
const UNLOCK_TIMEOUT_MS = 60_000;

export interface Account { id: string; username: string; password: string; }
export interface Site { id: string; url: string; name: string; accounts: Account[]; }

function withTimeout<T>(operation: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), milliseconds);
    operation.then(
      value => { window.clearTimeout(timer); resolve(value); },
      error => { window.clearTimeout(timer); reject(error); },
    );
  });
}

async function syncWindowsHello(password: string) {
  try {
    const status = await checkStatus();
    if (status.isAvailable) {
      await setData({ ...BIOMETRY_RECORD, data: password });
    }
  } catch (error) {
    // Password unlock remains available when enrollment is cancelled or the
    // current Windows device does not support secure biometric storage.
    console.warn("Windows Hello could not be enabled", error);
  }
}

async function unlockVault(password: string, syncBiometrics: boolean): Promise<Site[]> {
  if (!password) throw new Error("Introduce tu contraseña maestra.");
  const sites = await withTimeout(
    invoke<Site[]>("unlock_vault", { password }),
    UNLOCK_TIMEOUT_MS,
    "El desbloqueo excedió 60 segundos. Comprueba la contraseña o reinicia la aplicación.",
  );
  if (syncBiometrics) await syncWindowsHello(password);
  return sites;
}

export async function unlockWithPassword(password: string): Promise<Site[]> {
  return unlockVault(password, true);
}

export async function createVault(password: string): Promise<Site[]> {
  if (password.length < 12) throw new Error("La contraseña maestra debe tener al menos 12 caracteres.");
  const sites = await unlockWithPassword(password);
  await saveSites(sites);
  localStorage.setItem("wallet-vault-created", "true");
  return sites;
}

export async function canUnlockWithBiometrics() {
  return (await checkStatus()).isAvailable && await hasData(BIOMETRY_RECORD);
}

export async function unlockWithBiometrics(): Promise<Site[]> {
  const { data: password } = await getData({
    ...BIOMETRY_RECORD,
    reason: "Desbloquear tu vault de contraseñas",
    cancelTitle: "Cancelar",
  });
  try {
    return await unlockVault(password, false);
  } catch (error) {
    console.warn("The password stored in Windows Hello could not unlock the vault", error);
    throw new Error(
      "La contraseña guardada en Windows Hello ya no coincide. Desbloquea una vez con tu contraseña maestra para actualizarla.",
    );
  }
}

export async function saveSites(sites: Site[]) {
  await invoke("save_vault_sites", { sites });
}

export async function exportVault(destination: string) {
  await invoke("export_vault", { destination });
}

export async function importVault(source: string, password: string): Promise<Site[]> {
  if (!password) throw new Error("Introduce la contraseña maestra del respaldo.");
  const sites = await withTimeout(
    invoke<Site[]>("import_vault", { source, password }),
    UNLOCK_TIMEOUT_MS,
    "La importación excedió 60 segundos. Comprueba la contraseña e inténtalo nuevamente.",
  );
  await syncWindowsHello(password);
  localStorage.setItem("wallet-vault-created", "true");
  return sites;
}

export async function lockVault() {
  try { await invoke("lock_vault"); }
  catch (error) { console.warn("The vault could not be closed cleanly", error); }
}

export function vaultHasBeenCreated() {
  return localStorage.getItem("wallet-vault-created") === "true";
}
