import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import LockScreen from "./components/LockScreen";
import Dashboard from "./components/Dashboard";
import { requestBiometric } from "./lib/biometric";
import { lockVault, type Site } from "./lib/vault";

interface CredentialRequest { requestId: string; domain: string; }
interface AvailableUpdate { version: string; notes?: string; }

function hostname(value: string) {
  try {
    return new URL(value.includes("://") ? value : `https://${value}`)
      .hostname.toLowerCase().replace(/^www\./, "");
  } catch { return ""; }
}

export default function App() {
  const [sites, setSites] = useState<Site[] | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [pendingRequest, setPendingRequest] = useState<CredentialRequest | null>(null);
  const [credentialRequest, setCredentialRequest] = useState<{ request: CredentialRequest; site: Site } | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<AvailableUpdate | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const pendingRef = useRef<CredentialRequest | null>(null);
  const credentialRef = useRef<{ request: CredentialRequest; site: Site } | null>(null);

  useEffect(() => { document.documentElement.classList.toggle("dark", theme === "dark"); }, [theme]);
  useEffect(() => { pendingRef.current = pendingRequest; }, [pendingRequest]);
  useEffect(() => { credentialRef.current = credentialRequest; }, [credentialRequest]);

  const rejectRequest = (request: CredentialRequest, error: string) => {
    void invoke("respond_credential_request", { requestId: request.requestId, error }).catch(() => undefined);
  };

  const lock = () => {
    const waiting = pendingRef.current;
    const selecting = credentialRef.current;
    if (waiting) rejectRequest(waiting, "El vault fue bloqueado");
    if (selecting) rejectRequest(selecting.request, "El vault fue bloqueado");
    setPendingRequest(null);
    setCredentialRequest(null);
    setSites(null);
    void lockVault();
  };

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen("wallet-lock-requested", lock).then(stop => {
      if (disposed) stop(); else unlisten = stop;
    });
    return () => { disposed = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      invoke<AvailableUpdate | null>("check_for_update")
        .then(update => { if (update) setAvailableUpdate(update); })
        .catch(() => undefined);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, []);

  const applyUpdate = async () => {
    setInstallingUpdate(true); setUpdateError("");
    try {
      setSites(null);
      await lockVault();
      await invoke("install_update");
    } catch (caught) {
      setUpdateError(caught instanceof Error ? caught.message : String(caught));
      setInstallingUpdate(false);
    }
  };

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen<CredentialRequest>("wallet-credential-request", ({ payload: request }) => {
      const previous = pendingRef.current;
      if (previous) rejectRequest(previous, "Sustituida por una solicitud más reciente");
      setPendingRequest(request);
    }).then(stop => { if (disposed) stop(); else unlisten = stop; });
    return () => { disposed = true; unlisten?.(); };
  }, []);

  // A request received while the app is hidden remains pending. Once the user
  // unlocks, resolve the exact domain and then show the authorization dialog.
  useEffect(() => {
    if (!pendingRequest || sites === null) return;
    const requestDomain = pendingRequest.domain.replace(/^www\./, "");
    const matchingSites = sites.filter(candidate => hostname(candidate.url) === requestDomain);
    const accounts = matchingSites.flatMap(candidate => candidate.accounts);
    const firstSite = matchingSites[0];
    if (!firstSite || accounts.length === 0) {
      rejectRequest(pendingRequest, "No hay credenciales para este dominio");
      setPendingRequest(null);
      return;
    }
    const site = { ...firstSite, accounts };
    setCredentialRequest({ request: pendingRequest, site });
    setPendingRequest(null);
  }, [pendingRequest, sites]);

  const answerCredentialRequest = async (account?: Site["accounts"][number]) => {
    if (!credentialRequest) return;
    const { request, site } = credentialRequest;
    setCredentialRequest(null);
    if (!account) {
      rejectRequest(request, "Cancelado por el usuario");
      return;
    }
    try {
      await requestBiometric(`Autocompletar ${account.username} en ${site.name}`);
      await invoke("respond_credential_request", {
        requestId: request.requestId,
        username: account.username,
        password: account.password,
      });
    } catch {
      rejectRequest(request, "Autenticación cancelada o fallida");
    }
  };

  return <div className={`min-h-screen ${theme === "dark" ? "bg-gray-900 text-white" : "bg-gray-50 text-gray-900"}`}>
    {sites === null
      ? <LockScreen onUnlock={setSites} pendingExtensionDomain={pendingRequest?.domain} />
      : <Dashboard sites={sites} setSites={setSites} theme={theme} toggleTheme={() => setTheme(current => current === "dark" ? "light" : "dark")} onLock={lock} />}

    {credentialRequest && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-gray-900 shadow-2xl dark:bg-gray-800 dark:text-white">
        <h2 className="text-xl font-bold">Solicitud de la extensión</h2>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-300">Selecciona la cuenta que quieres usar en <strong>{credentialRequest.request.domain}</strong>.</p>
        <div className="mt-5 space-y-2">{credentialRequest.site.accounts.map(account =>
          <button key={account.id} onClick={() => void answerCredentialRequest(account)} className="w-full rounded-lg border border-gray-200 p-3 text-left hover:border-cyan-500 hover:bg-cyan-50 dark:border-gray-600 dark:hover:bg-gray-700">
            <span className="block font-medium">{account.username || "Sin usuario"}</span>
            <span className="text-xs text-gray-500">Autorizar con Windows Hello</span>
          </button>)}</div>
        <button onClick={() => void answerCredentialRequest()} className="mt-4 w-full rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700">Cancelar</button>
      </div>
    </div>}

    {availableUpdate && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-gray-900 shadow-2xl dark:bg-gray-800 dark:text-white">
        <h2 className="text-xl font-bold">Actualización disponible</h2>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-300">Wallet Segura {availableUpdate.version} está lista para instalarse.</p>
        {availableUpdate.notes && <p className="mt-3 rounded-lg bg-gray-100 p-3 text-sm dark:bg-gray-700">{availableUpdate.notes}</p>}
        {updateError && <p className="mt-3 text-sm text-red-500">{updateError}</p>}
        <button disabled={installingUpdate} onClick={() => void applyUpdate()} className="mt-5 w-full rounded-lg bg-cyan-600 py-2.5 font-medium text-white hover:bg-cyan-500 disabled:opacity-50">{installingUpdate ? "Instalando actualización…" : "Actualizar ahora"}</button>
        <button disabled={installingUpdate} onClick={() => setAvailableUpdate(null)} className="mt-2 w-full rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700">Más tarde</button>
      </div>
    </div>}
  </div>;
}
