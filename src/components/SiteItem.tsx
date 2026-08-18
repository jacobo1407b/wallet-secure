import { CheckCircle, ChevronDown, ChevronUp, Copy, Eye, EyeOff, Globe, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { requestBiometric } from "../lib/biometric";
import type { Account, Site } from "../lib/vault";

interface Props {
  site: Site;
  onAddAccount: () => void;
  onEditSite: () => void;
  onDeleteSite: () => void;
  onEditAccount: (account: Account) => void;
  onDeleteAccount: (account: Account) => void;
}

export default function SiteItem({ site, onAddAccount, onEditSite, onDeleteSite, onEditAccount, onDeleteAccount }: Props) {
  const [expanded, setExpanded] = useState(false);
  return <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white dark:border-gray-700 dark:bg-gray-800">
    <div className="flex items-center gap-2 p-4">
      <button onClick={() => setExpanded(value => !value)} className="flex min-w-0 flex-1 items-center justify-between text-left">
        <div className="flex min-w-0 items-center gap-4"><div className="rounded-xl bg-gray-100 p-3 dark:bg-gray-700"><Globe className="h-6 w-6 text-cyan-500" /></div><div className="min-w-0"><h3 className="truncate text-lg font-semibold">{site.name}</h3><p className="truncate text-sm text-gray-500">{site.url}</p></div></div>
        <div className="ml-3 flex items-center gap-3"><span className="rounded-full bg-gray-100 px-3 py-1 text-xs dark:bg-gray-700">{site.accounts.length} {site.accounts.length === 1 ? "cuenta" : "cuentas"}</span>{expanded ? <ChevronUp /> : <ChevronDown />}</div>
      </button>
      <button onClick={onEditSite} className="rounded-lg p-2 text-gray-400 hover:bg-blue-50 hover:text-blue-500 dark:hover:bg-gray-700" title="Editar sitio"><Pencil className="h-5 w-5" /></button>
      <button onClick={onDeleteSite} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/40" title="Eliminar sitio y sus cuentas"><Trash2 className="h-5 w-5" /></button>
    </div>
    {expanded && <div className="space-y-3 border-t border-gray-100 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
      {site.accounts.map(account => <AccountItem key={account.id} account={account} siteName={site.name} onEdit={() => onEditAccount(account)} onDelete={() => onDeleteAccount(account)} />)}
      <button onClick={onAddAccount} className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-cyan-500 p-3 text-sm font-medium text-cyan-600 hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-cyan-950/30"><Plus className="h-4 w-4" />Añadir otra cuenta</button>
    </div>}
  </div>;
}

function AccountItem({ account, siteName, onEdit, onDelete }: { account: Account; siteName: string; onEdit: () => void; onDelete: () => void }) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const protectedAction = async (action: () => Promise<void> | void) => {
    setBusy(true);
    try { await requestBiometric(`Autoriza el acceso a ${siteName}`); await action(); }
    finally { setBusy(false); }
  };
  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-600 dark:bg-gray-700/50">
    <div className="min-w-0"><p className="text-xs uppercase text-gray-500">Usuario</p><p className="truncate font-medium">{account.username || "Sin usuario"}</p></div>
    <div className="flex items-center gap-1"><span className="mr-2 font-mono tracking-widest">{visible ? account.password : "••••••••"}</span>
      <button disabled={busy} onClick={() => visible ? setVisible(false) : void protectedAction(() => setVisible(true))} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-cyan-500 dark:hover:bg-gray-600" title={visible ? "Ocultar contraseña" : "Ver contraseña"}>{visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button>
      <button disabled={busy} onClick={() => void protectedAction(async () => { await navigator.clipboard.writeText(account.password); setCopied(true); window.setTimeout(() => setCopied(false), 2000); })} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-cyan-500 dark:hover:bg-gray-600" title="Copiar contraseña">{copied ? <CheckCircle className="h-5 w-5 text-green-500" /> : <Copy className="h-5 w-5" />}</button>
      <button disabled={busy} onClick={onEdit} className="rounded-lg p-2 text-gray-400 hover:bg-blue-50 hover:text-blue-500 dark:hover:bg-gray-600" title="Editar cuenta"><Pencil className="h-5 w-5" /></button>
      <button disabled={busy} onClick={onDelete} className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/40" title="Eliminar cuenta"><Trash2 className="h-5 w-5" /></button>
    </div>
  </div>;
}
