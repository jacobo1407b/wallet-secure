# Distribución empresarial

ID estable de la extensión: `plhihfdabbmbaagoibbofaljnopekchb`.

La clave pública está incluida en `extension/manifest.json`. La clave privada de
`enterprise/keys/wallet-extension-private.pem` mantiene ese ID al crear cada CRX:
debe moverse a un almacén secreto corporativo, limitarse al equipo de publicación
y nunca distribuirse dentro de la extensión o del instalador de Wallet.

Para producción, configure Chrome/Edge con `ExtensionSettings` usando el ID
anterior, `installation_mode: force_installed`, la URL HTTPS corporativa del XML
de actualización y `override_update_url: true`. El paquete CRX y el XML deben
publicarse en esa ubicación; el `update_url` también puede añadirse al manifest
cuando la URL definitiva sea conocida.

Wallet solo admite solicitudes con origen
`chrome-extension://plhihfdabbmbaagoibbofaljnopekchb` y escucha exclusivamente
en `127.0.0.1:18945`.
