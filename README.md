# Wallet Segura

Gestor local de contraseñas para Windows, construido con Tauri, React y Stronghold.

## Almacenamiento y desbloqueo

- Las credenciales se guardan en un snapshot cifrado de Stronghold (`wallet.hold`) dentro del directorio de datos de la aplicación.
- El vault se cifra con una contraseña maestra de al menos 12 caracteres y una clave derivada con Argon2id.
- Windows Hello ofrece un desbloqueo opcional ligado al dispositivo.
- Bloquear u ocultar la app descarga Stronghold de memoria.
- Antes de cada escritura se conservan tres respaldos cifrados (`wallet.hold.bak.1` a `.bak.3`) en el directorio de datos de la aplicación.
- Cerrar la ventana la oculta en la bandeja. La opción **Salir** termina el proceso.

## Extensión del navegador

1. Abre `chrome://extensions`, activa el modo desarrollador y carga la carpeta `extension/` como extensión descomprimida.
2. Desbloquea Wallet Segura y copia el código de emparejamiento del panel.
3. En una página de inicio de sesión, abre la extensión, pega el código y pulsa **Autocompletar esta pestaña**.
4. Wallet Segura mostrará el dominio y las cuentas disponibles. Elige una y autoriza con Windows Hello.

La extensión sólo recibe la cuenta seleccionada para el dominio exacto solicitado. No observa ni captura formularios en segundo plano. El código cambia al reiniciar la aplicación.

Un sitio puede contener varias cuentas. Expande el sitio y usa **Añadir otra cuenta**; la extensión mostrará todas las cuentas asociadas al dominio para elegir una.

## Desarrollo y verificación

```powershell
npm.cmd run tauri dev
npm.cmd run build
cargo check --manifest-path src-tauri/Cargo.toml
```
