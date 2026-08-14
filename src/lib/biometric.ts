import { authenticate, checkStatus } from "@choochmeque/tauri-plugin-biometry-api";

/**
 * Solicita autenticación biométrica con Windows Hello / huella / PIN.
 * Usa el API oficial del plugin @choochmeque/tauri-plugin-biometry-api.
 * @param reason - Texto que se muestra en el diálogo de Windows Hello
 * @throws Error si la autenticación falla o el usuario la cancela
 */
export async function requestBiometric(reason: string): Promise<void> {
  await authenticate(reason, {
    // Permite usar PIN de Windows si la huella no está disponible
    allowDeviceCredential: true,
    cancelTitle: "Cancelar",
  });
}

/**
 * Verifica si la biometría está disponible en este dispositivo.
 */
export async function isBiometricAvailable(): Promise<boolean> {
  try {
    const status = await checkStatus();
    return status.isAvailable;
  } catch {
    return false;
  }
}
