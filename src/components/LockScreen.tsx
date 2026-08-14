import { Fingerprint, LoaderCircle, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import {
  canUnlockWithBiometrics,
  createVault,
  unlockWithBiometrics,
  unlockWithPassword,
  vaultHasBeenCreated,
  type Site,
} from "../lib/vault";

export default function LockScreen({ onUnlock, pendingExtensionDomain }: { onUnlock: (sites: Site[]) => void; pendingExtensionDomain?: string }) {
  const [isNew] = useState(!vaultHasBeenCreated());
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [biometry, setBiometry] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    canUnlockWithBiometrics().then(setBiometry).catch(() => setBiometry(false));
  }, []);

  useEffect(() => {
    if (!busy) { setSlow(false); return; }
    const timer = window.setTimeout(() => setSlow(true), 5_000);
    return () => window.clearTimeout(timer);
  }, [busy]);

  const run = async (action: () => Promise<Site[]>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onUnlock(await action());
    } catch (caught) {
      const detail = caught instanceof Error ? caught.message : typeof caught === "string" ? caught : "";
      setError(detail ? `No fue posible abrir el vault: ${detail}` : "No fue posible abrir el vault.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (isNew && password !== confirmation) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    void run(() => isNew ? createVault(password) : unlockWithPassword(password));
  };

  return <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-gray-900 to-black p-4 text-white">
    <form onSubmit={submit} aria-busy={busy} className="w-full max-w-sm rounded-3xl border border-white/20 bg-white/10 p-8 shadow-2xl backdrop-blur-lg">
      <div className="mb-6 flex justify-center">
        <div className="rounded-full bg-cyan-500/20 p-4">
          {busy ? <LoaderCircle className="h-12 w-12 animate-spin text-cyan-400" /> : <Lock className="h-12 w-12 text-cyan-400" />}
        </div>
      </div>
      <h1 className="text-center text-2xl font-bold">Wallet Segura</h1>
      <p className="mb-6 mt-2 text-center text-sm text-gray-300">
        {busy
          ? slow ? "El cifrado está tardando más de lo habitual; continúa trabajando…" : "Derivando la clave y descifrando el vault…"
          : isNew ? "Crea una contraseña maestra para cifrar tu vault local." : "Desbloquea tus contraseñas almacenadas localmente."}
      </p>
      {!busy && pendingExtensionDomain && <p className="mb-4 rounded-lg border border-cyan-700 bg-cyan-950/60 p-3 text-center text-sm text-cyan-100">
        La extensión solicita una cuenta para <strong>{pendingExtensionDomain}</strong>. Desbloquea el vault para autorizarla.
      </p>}

      <fieldset disabled={busy} className="disabled:pointer-events-none disabled:opacity-60">
        <label className="mb-1 block text-sm">Contraseña maestra</label>
        <input autoFocus required minLength={12} type="password" value={password} onChange={event => setPassword(event.target.value)} className="w-full rounded-lg border border-gray-600 bg-gray-900 p-3 disabled:cursor-wait" placeholder="Mínimo 12 caracteres" />

        {isNew && <>
          <label className="mb-1 mt-4 block text-sm">Confirmar contraseña</label>
          <input required minLength={12} type="password" value={confirmation} onChange={event => setConfirmation(event.target.value)} className="w-full rounded-lg border border-gray-600 bg-gray-900 p-3 disabled:cursor-wait" />
        </>}

        <button type="submit" className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-600 py-3 font-medium hover:bg-cyan-500 disabled:cursor-wait">
          {busy && <LoaderCircle className="h-5 w-5 animate-spin" />}
          {busy ? isNew ? "Creando vault…" : "Abriendo vault…" : isNew ? "Crear vault" : "Desbloquear"}
        </button>

        {!isNew && biometry && <button type="button" onClick={() => void run(unlockWithBiometrics)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-500 py-3 text-cyan-300 hover:bg-cyan-500/10 disabled:cursor-wait">
          <Fingerprint className="h-5 w-5" /> Usar Windows Hello
        </button>}
      </fieldset>

      {error && <p className="mt-3 text-sm text-red-300" role="alert">{error}</p>}
    </form>
  </div>;
}
