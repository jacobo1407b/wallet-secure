import { CheckCircle, Copy, Download, LogOut, Moon, Plus, RefreshCw, Search, Sun, Upload, X } from "lucide-react";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import SiteItem from "./SiteItem";
import { requestBiometric } from "../lib/biometric";
import { exportVault, importVault, saveSites, type Account, type Site } from "../lib/vault";

interface Props { sites: Site[]; setSites: (sites: Site[]) => void; theme: "dark" | "light"; toggleTheme: () => void; onLock: () => void; }
const EMPTY = { name: "", url: "", username: "", password: "" };

function hostname(value: string) {
  try { return new URL(value.includes("://") ? value : `https://${value}`).hostname.toLowerCase().replace(/^www\./, ""); }
  catch { return value.trim().toLowerCase().replace(/^www\./, "").replace(/\/$/, ""); }
}

export default function Dashboard({ sites, setSites, theme, toggleTheme, onLock }: Props) {
  const [search, setSearch] = useState("");
  const [targetSiteId, setTargetSiteId] = useState<string | null>(null);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [siteForm, setSiteForm] = useState({ name: "", url: "" });
  const [transferBusy, setTransferBusy] = useState(false);
  const [importSource, setImportSource] = useState<string | null>(null);
  const [importPassword, setImportPassword] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [codeCopied, setCodeCopied] = useState(false);
  const [regeneratingCode, setRegeneratingCode] = useState(false);
  const modalOpen = targetSiteId !== null;
  const targetSite = targetSiteId && targetSiteId !== "new" ? sites.find(site => site.id === targetSiteId) : undefined;

  useEffect(() => { invoke<string>("get_pairing_code").then(setPairingCode).catch(() => setPairingCode("No disponible")); }, []);
  const filtered = sites.filter(site => `${site.name} ${site.url}`.toLowerCase().includes(search.toLowerCase()));

  const openNewSite = () => { setEditingAccountId(null); setForm(EMPTY); setError(""); setTargetSiteId("new"); };
  const openNewAccount = (site: Site) => { setEditingAccountId(null); setForm({ ...EMPTY, name: site.name, url: site.url }); setError(""); setTargetSiteId(site.id); };
  const openEditAccount = (site: Site, account: Account) => {
    setEditingAccountId(account.id);
    setForm({ name: site.name, url: site.url, username: account.username, password: account.password });
    setError("");
    setTargetSiteId(site.id);
  };
  const openEditSite = (site: Site) => {
    setEditingSiteId(site.id);
    setSiteForm({ name: site.name, url: site.url });
    setError("");
  };
  const closeModal = () => { if (!saving) { setTargetSiteId(null); setEditingAccountId(null); setForm(EMPTY); setError(""); } };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true); setError("");
    const account = { id: editingAccountId ?? crypto.randomUUID(), username: form.username.trim(), password: form.password };
    const domain = hostname(form.url);
    const existingIndex = targetSite ? sites.findIndex(site => site.id === targetSite.id) : sites.findIndex(site => hostname(site.url) === domain && domain !== "");
    const next = existingIndex >= 0
      ? sites.map((site, index) => index === existingIndex ? {
          ...site,
          accounts: editingAccountId
            ? site.accounts.map(existing => existing.id === editingAccountId ? account : existing)
            : [...site.accounts, account],
        } : site)
      : [...sites, { id: crypto.randomUUID(), name: form.name.trim(), url: form.url.trim(), accounts: [account] }];
    try {
      if (editingAccountId) await requestBiometric(`Guardar cambios de ${form.username.trim()}`);
      await saveSites(next);
      setSites(next);
      setTargetSiteId(null); setEditingAccountId(null); setForm(EMPTY);
    }
    catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo guardar en el vault."); }
    finally { setSaving(false); }
  };

  const deleteAccount = async (site: Site, account: Account) => {
    const confirmed = window.confirm(`¿Eliminar la cuenta “${account.username || "Sin usuario"}” de ${site.name}? Esta acción no se puede deshacer.`);
    if (!confirmed) return;
    setActionError("");
    try {
      await requestBiometric(`Eliminar ${account.username || "cuenta"} de ${site.name}`);
      const next = sites
        .map(candidate => candidate.id === site.id ? { ...candidate, accounts: candidate.accounts.filter(item => item.id !== account.id) } : candidate)
        .filter(candidate => candidate.accounts.length > 0);
      await saveSites(next);
      setSites(next);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "No se pudo eliminar la cuenta.");
    }
  };

  const saveSite = async (event: React.FormEvent) => {
    event.preventDefault();
    const site = sites.find(candidate => candidate.id === editingSiteId);
    if (!site) return;
    const name = siteForm.name.trim();
    const url = siteForm.url.trim();
    const domain = hostname(url);
    if (!name || !domain) { setError("Introduce un nombre y una URL válidos."); return; }
    if (sites.some(candidate => candidate.id !== site.id && hostname(candidate.url) === domain)) {
      setError("Ya existe otro sitio con ese dominio.");
      return;
    }
    setSaving(true); setError("");
    try {
      await requestBiometric(`Editar ${site.name}`);
      const next = sites.map(candidate => candidate.id === site.id ? { ...candidate, name, url } : candidate);
      await saveSites(next);
      setSites(next);
      setEditingSiteId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo actualizar el sitio.");
    } finally { setSaving(false); }
  };

  const deleteSite = async (site: Site) => {
    const accounts = site.accounts.length;
    const confirmed = window.confirm(`¿Eliminar “${site.name}” y ${accounts} ${accounts === 1 ? "credencial asociada" : "credenciales asociadas"}? Esta acción no se puede deshacer.`);
    if (!confirmed) return;
    setActionError(""); setActionSuccess("");
    try {
      await requestBiometric(`Eliminar ${site.name} y todas sus credenciales`);
      const next = sites.filter(candidate => candidate.id !== site.id);
      await saveSites(next);
      setSites(next);
      setActionSuccess(`${site.name} y sus credenciales fueron eliminados.`);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "No se pudo eliminar el sitio.");
    }
  };

  const exportBackup = async () => {
    setActionError(""); setActionSuccess(""); setTransferBusy(true);
    try {
      await requestBiometric("Exportar un respaldo cifrado del vault");
      const date = new Date().toISOString().slice(0, 10);
      const destination = await saveDialog({
        title: "Exportar respaldo cifrado",
        defaultPath: `wallet-segura-${date}.wsvault`,
        filters: [{ name: "Respaldo cifrado de Wallet Segura", extensions: ["wsvault"] }],
      });
      if (!destination) return;
      await exportVault(destination);
      setActionSuccess("Respaldo cifrado exportado correctamente.");
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "No se pudo exportar el respaldo.");
    } finally { setTransferBusy(false); }
  };

  const chooseBackup = async () => {
    setActionError(""); setActionSuccess("");
    try {
      const source = await open({
        title: "Seleccionar respaldo cifrado",
        multiple: false,
        directory: false,
        filters: [{ name: "Respaldo cifrado de Wallet Segura", extensions: ["wsvault"] }],
      });
      if (typeof source === "string") {
        setImportSource(source);
        setImportPassword("");
      }
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "No se pudo seleccionar el respaldo.");
    }
  };

  const importBackup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!importSource) return;
    setTransferBusy(true); setError("");
    try {
      const imported = await importVault(importSource, importPassword);
      setSites(imported);
      setImportSource(null); setImportPassword("");
      setActionSuccess(`Respaldo importado: ${imported.length} ${imported.length === 1 ? "sitio" : "sitios"}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo importar el respaldo.");
    } finally { setTransferBusy(false); }
  };

  const copyCode = async () => { await navigator.clipboard.writeText(pairingCode); setCodeCopied(true); window.setTimeout(() => setCodeCopied(false), 2000); };
  const regenerateCode = async () => {
    if (!window.confirm("¿Revocar el emparejamiento actual? Tendrás que introducir el nuevo código en todos los navegadores.")) return;
    setRegeneratingCode(true); setActionError("");
    try { setPairingCode(await invoke<string>("regenerate_pairing_code")); }
    catch (caught) { setActionError(caught instanceof Error ? caught.message : String(caught)); }
    finally { setRegeneratingCode(false); }
  };

  return <div className="relative mx-auto flex min-h-screen max-w-4xl flex-col p-6">
    <header className="mb-8 flex items-center justify-between"><h1 className="bg-gradient-to-r from-cyan-400 to-blue-500 bg-clip-text text-3xl font-bold text-transparent">Mis Contraseñas</h1><div className="flex gap-3"><button onClick={toggleTheme} aria-label="Cambiar tema" className="rounded-full p-2 hover:bg-gray-200 dark:hover:bg-gray-800">{theme === "dark" ? <Sun /> : <Moon />}</button><button onClick={onLock} title="Bloquear vault" className="rounded-full p-2 text-red-500 hover:bg-red-100 dark:hover:bg-red-950"><LogOut /></button></div></header>

    <div className="mb-4 rounded-xl border border-cyan-200 bg-cyan-50 p-4 text-cyan-950 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-100"><div className="flex items-center justify-between gap-4"><div><p className="text-sm font-semibold">Código de emparejamiento</p><p className="mt-1 break-all font-mono text-sm">{pairingCode || "Generando…"}</p><p className="mt-1 text-xs opacity-70">Introdúcelo una sola vez en la extensión. Se conserva protegido por Windows.</p></div><div className="flex gap-1"><button disabled={!pairingCode || pairingCode === "No disponible"} onClick={() => void copyCode()} className="rounded-lg p-2 hover:bg-cyan-100 disabled:opacity-50 dark:hover:bg-cyan-900" title="Copiar código">{codeCopied ? <CheckCircle className="text-green-500" /> : <Copy />}</button><button disabled={regeneratingCode} onClick={() => void regenerateCode()} className="rounded-lg p-2 hover:bg-cyan-100 disabled:opacity-50 dark:hover:bg-cyan-900" title="Revocar y generar otro código"><RefreshCw className={`h-5 w-5 ${regeneratingCode ? "animate-spin" : ""}`} /></button></div></div></div>

    <div className="mb-4 flex flex-wrap gap-3"><button disabled={transferBusy} onClick={() => void exportBackup()} className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium shadow-sm hover:border-cyan-500 hover:text-cyan-600 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-cyan-500"><Download className="h-4 w-4" />Exportar respaldo cifrado</button><button disabled={transferBusy} onClick={() => void chooseBackup()} className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium shadow-sm hover:border-cyan-500 hover:text-cyan-600 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-cyan-500"><Upload className="h-4 w-4" />Importar respaldo</button></div>

    <div className="mb-8 flex gap-4"><div className="relative flex-1"><Search className="absolute left-4 top-3.5 h-5 w-5 text-gray-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar sitios web..." className="w-full rounded-xl border border-gray-200 bg-white py-3 pl-12 pr-4 text-gray-900 shadow-sm outline-none focus:ring-2 focus:ring-cyan-500 dark:border-gray-700 dark:bg-gray-800 dark:text-white" /></div><button onClick={openNewSite} className="flex items-center gap-2 rounded-xl bg-cyan-600 px-5 py-3 font-medium text-white hover:bg-cyan-500"><Plus className="h-5 w-5" />Añadir</button></div>

    {actionError && <p className="mb-4 rounded-lg bg-red-100 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300" role="alert">{actionError}</p>}
    {actionSuccess && <p className="mb-4 rounded-lg bg-green-100 p-3 text-sm text-green-700 dark:bg-green-950/40 dark:text-green-300" role="status">{actionSuccess}</p>}
    <div className="space-y-4">{filtered.map(site => <SiteItem key={site.id} site={site} onAddAccount={() => openNewAccount(site)} onEditSite={() => openEditSite(site)} onDeleteSite={() => void deleteSite(site)} onEditAccount={account => openEditAccount(site, account)} onDeleteAccount={account => void deleteAccount(site, account)} />)}{filtered.length === 0 && <p className="mt-20 text-center text-gray-500">No se encontraron sitios.</p>}</div>

    {modalOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><form onSubmit={save} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 text-gray-900 shadow-2xl dark:bg-gray-800 dark:text-white"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">{editingAccountId ? `Editar cuenta de ${targetSite?.name}` : targetSite ? `Nueva cuenta en ${targetSite.name}` : "Añadir contraseña"}</h2><button type="button" disabled={saving} onClick={closeModal}><X /></button></div>
      {!targetSite && <><label className="block text-sm">Nombre del sitio<input required value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="Facebook" className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" /></label><label className="block text-sm">URL<input required value={form.url} onChange={event => setForm({ ...form, url: event.target.value })} placeholder="facebook.com" className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" /></label></>}
      <label className="block text-sm">Usuario / Email<input required value={form.username} onChange={event => setForm({ ...form, username: event.target.value })} placeholder="usuario@email.com" className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" /></label><label className="block text-sm">Contraseña<input required type="password" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} placeholder="••••••••" className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" /></label>
      {error && <p className="text-sm text-red-400">{error}</p>}<button disabled={saving} className="w-full rounded-lg bg-cyan-600 py-2.5 font-medium text-white hover:bg-cyan-500 disabled:opacity-50">{saving ? "Guardando…" : "Guardar en vault"}</button></form></div>}

    {editingSiteId && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><form onSubmit={saveSite} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 text-gray-900 shadow-2xl dark:bg-gray-800 dark:text-white"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">Editar sitio</h2><button type="button" disabled={saving} onClick={() => setEditingSiteId(null)}><X /></button></div><label className="block text-sm">Nombre del sitio<input required value={siteForm.name} onChange={event => setSiteForm({ ...siteForm, name: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" /></label><label className="block text-sm">URL<input required value={siteForm.url} onChange={event => setSiteForm({ ...siteForm, url: event.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" /></label>{error && <p className="text-sm text-red-400">{error}</p>}<button disabled={saving} className="w-full rounded-lg bg-cyan-600 py-2.5 font-medium text-white hover:bg-cyan-500 disabled:opacity-50">{saving ? "Guardando…" : "Guardar cambios"}</button></form></div>}

    {importSource && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"><form onSubmit={importBackup} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 text-gray-900 shadow-2xl dark:bg-gray-800 dark:text-white"><div className="flex items-center justify-between"><h2 className="text-xl font-bold">Importar respaldo cifrado</h2><button type="button" disabled={transferBusy} onClick={() => { setImportSource(null); setError(""); }}><X /></button></div><p className="text-sm text-gray-600 dark:text-gray-300">Esto reemplazará todos los sitios y credenciales del vault actual. Se conservará una copia local de seguridad antes del cambio.</p><label className="block text-sm">Contraseña maestra del respaldo<input autoFocus required type="password" value={importPassword} onChange={event => setImportPassword(event.target.value)} placeholder="Contraseña usada en el otro dispositivo" className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" /></label>{error && <p className="text-sm text-red-400">{error}</p>}<button disabled={transferBusy || !importPassword} className="w-full rounded-lg bg-cyan-600 py-2.5 font-medium text-white hover:bg-cyan-500 disabled:opacity-50">{transferBusy ? "Validando e importando…" : "Reemplazar con este respaldo"}</button></form></div>}
  </div>;
}
