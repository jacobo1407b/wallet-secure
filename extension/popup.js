const tokenInput = document.querySelector("#token");
const status = document.querySelector("#status");
const button = document.querySelector("#fill");

chrome.storage.local.get("pairingToken", ({ pairingToken }) => { tokenInput.value = pairingToken || ""; });

button.addEventListener("click", async () => {
  const token = tokenInput.value.trim();
  if (!token) { status.textContent = "Introduce el código de emparejamiento."; return; }
  button.disabled = true;
  status.textContent = "Esperando autorización en Wallet Segura…";
  try {
    const result = await chrome.runtime.sendMessage({ type: "REQUEST_AUTOFILL", token });
    status.textContent = result?.ok ? result.message : result?.error || "No fue posible completar la solicitud.";
  } catch {
    // The popup normally closes when the desktop app gains focus. The service
    // worker continues and reports the result on the extension badge.
  } finally {
    button.disabled = false;
  }
});
