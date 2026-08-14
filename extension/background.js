const API = "http://127.0.0.1:18945/v1/credentials";
const ENTERPRISE_EXTENSION_ID = "plhihfdabbmbaagoibbofaljnopekchb";

async function showResult(tabId, ok, text) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: ok ? "#16a34a" : "#dc2626" });
  await chrome.action.setBadgeText({ tabId, text: ok ? "✓" : "!" });
  await chrome.action.setTitle({ tabId, title: `Wallet Segura: ${text}` });
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: "" }).catch(() => undefined), 5000);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== "REQUEST_AUTOFILL") return;

  // Returning true keeps the service-worker message channel alive. The fetch
  // continues even when opening the desktop app closes the extension popup.
  (async () => {
    let tabId;
    try {
      if (chrome.runtime.id !== ENTERPRISE_EXTENSION_ID) {
        throw new Error("La extensión no tiene la identidad empresarial esperada. Vuelve a instalar el paquete oficial.");
      }
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tab?.id;
      if (!tabId || !tab.url) throw new Error("No pude identificar la pestaña activa.");
      const url = new URL(tab.url);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("Esta página no admite autocompletado.");

      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      const response = await fetch(API, {
        method: "POST",
        headers: { Authorization: `Bearer ${message.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ domain: url.hostname }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || (response.status === 401 ? "Código de emparejamiento no válido." : "La app no autorizó la solicitud."));
      }

      const credential = await response.json();
      const result = await chrome.tabs.sendMessage(tabId, { type: "WALLET_AUTOFILL", credential });
      if (!result?.ok) throw new Error(result?.error || "No se pudieron rellenar los campos.");
      await chrome.storage.local.set({ pairingToken: message.token });
      await showResult(tabId, true, "campos rellenados");
      sendResponse({ ok: true, message: "Campos rellenados. Revisa antes de iniciar sesión." });
    } catch (error) {
      const rawDetail = error instanceof Error ? error.message : "Error de conexión.";
      const detail = rawDetail === "Failed to fetch"
        ? "Wallet Segura no está ejecutándose o no es compatible con esta versión de la extensión."
        : rawDetail;
      if (tabId) await showResult(tabId, false, detail);
      sendResponse({ ok: false, error: detail });
    }
  })();
  return true;
});
