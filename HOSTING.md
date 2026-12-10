# Publicación gratuita temporal

La aplicación utiliza Cloudflare Workers Free para publicar la interfaz y la API, y D1 Free para guardar los horarios compartidos. El cálculo sigue ejecutándose en el navegador. No requiere cuentas para los usuarios: todos usan una sola contraseña y pueden ver y modificar todos los horarios.

El plan gratuito tiene límites diarios de peticiones y de lecturas y escrituras de D1. Si se agotan, la aplicación puede dejar de funcionar hasta que se restablezcan; no se activa ningún plan de pago automáticamente. Consulta los límites vigentes de [Workers](https://developers.cloudflare.com/workers/platform/limits/) y [D1](https://developers.cloudflare.com/d1/platform/pricing/). Se necesita una cuenta gratuita de Cloudflare para publicar y administrar el servicio.

## Configuración y publicación

Ejecuta estos pasos desde la raíz del repositorio, con Node.js y npm instalados:

1. Instala las dependencias con `npm ci`, inicia sesión con `npx wrangler@4 login` y crea la base de datos con `npx wrangler@4 d1 create turnos-goe`.
2. Copia el `database_id` que devuelve el comando en `wrangler.toml`, en lugar de `REPLACE_WITH_D1_DATABASE_ID`. Si el nombre del proyecto ya está ocupado en la cuenta, cambia también `name` en ese archivo.
3. Crea las tablas con `npx wrangler@4 d1 migrations apply turnos-goe --remote`.
4. Configura la contraseña del equipo con `npx wrangler@4 secret put APP_PASSWORD`. Usa una contraseña larga y única y compártela por un canal privado.
5. Configura una clave independiente y aleatoria de al menos 32 caracteres con `npx wrangler@4 secret put SESSION_SECRET`. Ambos valores se guardan como secretos de Cloudflare; no los incluyas en el repositorio ni en el código de la interfaz.
6. Ejecuta `npm run build:web` y luego `npx wrangler@4 deploy --config wrangler.toml`. Comparte la dirección `workers.dev` que devuelve el comando y la contraseña por separado. No es necesario comprar un dominio.

### Si publicas desde Git en el panel de Cloudflare

El repositorio es un monorepositorio. En **Workers & Pages → tu Worker → Settings → Builds**, configura:

- **Root directory:** la raíz del repositorio (`/`), donde están `package.json` y `wrangler.toml`.
- **Build command:** `npm run build:web`.
- **Deploy command:** `npx wrangler@4 deploy --config wrangler.toml`.

Confirma que `wrangler.toml`, `server/`, `apps/web/` y `packages/` estén incluidos en el commit y en la rama que Cloudflare construye. Los archivos locales sin seguimiento de Git no llegan a Cloudflare. El identificador real de D1 debe estar configurado en `wrangler.toml`; las contraseñas se configuran como secretos de Worker, no en el repositorio. Después vuelve a ejecutar el despliegue. Si Cloudflare intenta detectar automáticamente la aplicación en la raíz del workspace, usa los comandos explícitos anteriores y verifica que el archivo de configuración esté presente en la rama desplegada.

Si Wrangler indica que no existe `assets.directory`, el paso de compilación no generó `apps/web/dist`. Ese directorio se crea con `npm run build:web` y está excluido de Git; no debe subirse al repositorio. En Cloudflare verifica que **Build command** sea exactamente `npm run build:web`, que **Root directory** sea `/` y que el registro muestre que la compilación terminó antes del despliegue. En una terminal local, ejecuta desde la raíz `npm ci`, luego `npm run build:web` y finalmente `npx wrangler@4 deploy --config wrangler.toml`.

Prueba el inicio de sesión y crea y recupera un horario desde dos navegadores. Los cambios compartidos se guardan en D1; si dos personas modifican el mismo horario, prevalece el último guardado. Los datos guardados anteriormente en un navegador se pueden importar desde la aplicación.

El almacenamiento del navegador está aislado por dirección web: el botón para importar datos de este sitio solo puede leer datos guardados anteriormente en la misma dirección y navegador. Para traer datos de `localhost` o de otra dirección, primero exporta cada horario a JSON desde ese sitio anterior y después impórtalo en la nueva dirección.

## Prueba local

Ejecuta `npx wrangler@4 d1 migrations apply turnos-goe --local`, construye la interfaz con `npm run build:web` y crea un archivo local `.dev.vars` con `APP_PASSWORD=una-contraseña-local` y `SESSION_SECRET=una-clave-local-de-al-menos-32-caracteres`, una variable por línea. Después ejecuta `npx wrangler@4 dev` y abre la dirección que muestra Wrangler. `.dev.vars` y `.wrangler/` están ignorados por Git. Vuelve a ejecutar la compilación tras cambiar la interfaz.

## Cambio de contraseña y retirada

Para cambiar la contraseña o revocar todas las sesiones, vuelve a ejecutar `npx wrangler@4 secret put APP_PASSWORD` o `npx wrangler@4 secret put SESSION_SECRET`. Los cambios invalidan las sesiones existentes. El cierre de sesión en un navegador borra su cookie; no identifica a usuarios individuales.

Al terminar la semana de uso, descarga todos los horarios desde la aplicación y verifica el archivo antes de borrar nada. Después elimina el Worker y la base de datos D1 desde el panel de Cloudflare, o consulta los comandos actuales de Wrangler. Eliminar la base de datos borra los horarios compartidos y no se puede deshacer; los archivos exportados y las copias locales siguen siendo responsabilidad del equipo. La aplicación no se elimina automáticamente.
