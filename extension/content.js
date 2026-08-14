function setNativeValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

// executeScript can run more than once in the same tab; install one listener only.
if (!globalThis.walletSeguraAutofillLoaded) {
  globalThis.walletSeguraAutofillLoaded = true;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type !== "WALLET_AUTOFILL") return;
    const password = document.querySelector('input[type="password"]');
    const user = document.querySelector('input[type="email"], input[autocomplete="username"], input[type="text"]');
    if (!(password instanceof HTMLInputElement)) {
      sendResponse({ ok: false, error: "No encontré un campo de contraseña." });
      return;
    }
    if (user instanceof HTMLInputElement && message.credential.username) {
      setNativeValue(user, message.credential.username);
    }
    setNativeValue(password, message.credential.password);
    sendResponse({ ok: true });
  });
}
