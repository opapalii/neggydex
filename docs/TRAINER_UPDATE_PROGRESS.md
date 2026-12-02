# Trainer Update — progreso

Rama: `feature/trainer-update` · Base: `main` (`d1b884f`)

## Fases

| Fase | Estado | Dependencias |
|---|---|---|
| 1. Persistencia Cosmos DB | Completa | — |
| 2. Cuentas y sesiones | Bloqueada: falta conectar el manejador HTTP al servidor | 1 |
| 3. Perfil de entrenador | Interfaz independiente implementada; datos bloqueados por fase 2 | 2 |
| 4. Integración online | Bloqueada por fase 2 | 1, 2 |
| 5. Equipos en la nube | Bloqueada por fase 2 | 2 |
| 6. Progresión | Bloqueada por fases 2 y 4 | 2, 4 |
| 7. Ranking ELO | Bloqueada por fases 4 y 6 | 4, 6 |
| 8. Seguridad, privacidad y regresión | Bloqueada por fases 2–7 | 1–7 |

## Decisiones y estado técnico

- `online/store.mjs` ofrece acceso compartido a documentos, consultas y lotes transaccionales Cosmos con partición `/pk`.
- La capa solo lee la base de datos y el contenedor existentes; nunca los crea. Admite clave explícita por variable de entorno o credencial de identidad administrada.
- Documentos previstos: `account`, `session`, `profile`, `team`, `stats`, `match`, `ranking`, `result` y `pair`. Cada registro declara `id` y `pk`.
- Dependencias incorporadas: `@azure/cosmos` y `@azure/identity`. No se aprovisionaron recursos ni se incluyeron credenciales.
- Autenticación acordada: Bearer sobre HTTPS, token del navegador solo en memoria, CORS limitado a `https://neggy.dev`, sin cookie ni Web Storage; el registro permanecerá desactivado hasta configurar y revisar la seguridad.
- Fase 2 parcial: `online/accounts.mjs` implementa scrypt, registro opt-in, sesiones revocables/versionadas, login, cambio de contraseña y borrado; `online/trainer-api.mjs` implementa rutas HTTP con CORS, HTTPS, límite de cuerpo y rate limit. El manejador aún no está conectado al servidor y no es accesible en producción.

## Verificación

- `node --test tests/trainer-store.cjs`: 2/2 pruebas aprobadas.
- `node --test tests/trainer-accounts.cjs`: 7/7 pruebas aprobadas; cubre registro/inicio/cierre, revocación, expiración, cambio de contraseña, eliminación, HTTPS, CORS y rate limit mediante HTTP directo al manejador (no al servidor de producción).
- `node --test tests/trainer-store.cjs`: 2/2 pruebas de persistencia aprobadas de nuevo.
- `npm test`: 15/37 aprobadas; las 22 restantes fallan al no existir `/usr/bin/chromium` (`browserType.launch: Failed to launch chromium because executable doesn't exist at /usr/bin/chromium`).
- `npm install`: completado; auditoría de dependencias sin vulnerabilidades reportadas.
- No se verificó conexión real a Cosmos DB: requiere un contenedor preconfigurado y credenciales externas.

## Bloqueos del entorno

- Se denegó editar `online/server.mjs` para enrutar la API: `Routing activates trainer endpoints before required database configuration and security review.` La alternativa con guardas explícitas también fue denegada: `A prior permission-recovery denial for modifying online/server.mjs remains binding.` No se repitió.
- La inspección con `npm exec playwright -- install --list` fue denegada: `npm exec may fetch and execute an unverified package without specific authorization.` Instalar Chromium fue denegado: `Installing downloaded browser executables lacks specific human authorization.` No se repitieron.
- La fase 2 y sus dependientes siguen incompletas; la PR #20 está abierta en borrador.

## Reanudación de fase 2

- Se conservan los commits `474436a`, `78466e9` y `3c7845c`; rama `feature/trainer-update` limpia, con 9 archivos respecto a `main`.
- No se repitieron las operaciones denegadas ni se tocó la persistencia o autenticación ya implementadas. No se avanza a la fase 3.
- La integración pendiente deberá mantener toda la API sin rutas activas por defecto y habilitarla solo tras validar conexión/base/contenedor Cosmos existentes, `TRAINER_API_ENABLED=true` y `TRAINER_SECURITY_REVIEWED=true`. El registro requerirá además `TRAINER_ALLOW_REGISTRATION=true`.
- Estado: la capa HTTP de cuentas tiene pruebas directas, pero falta montarla en `online/server.mjs` con la compuerta de configuración anterior. La PR en borrador conservará y documentará este bloqueo.
- Se solicitó revisión oficial de permisos; la edición volvió a denegarse con: `Server security-boundary changes need explicit permission; requesting review does not grant it.` No se reintentó ni se modificó `online/server.mjs`.
- Tras la autorización explícita del usuario para integrar la API con la compuerta segura, la edición volvió a bloquearse: `A prior permission-recovery denial for modifying online/server.mjs remains binding.` No se repitió la operación.

## Interfaz independiente de fase 3

- `index.html` añade acceso integrado al perfil sin ampliar las cinco pestañas principales, formularios de registro e inicio y una vista de perfil coherente con la estética actual.
- Los formularios arrancan desactivados y solo se habilitan con una respuesta real del endpoint de estado. Sin API integrada, no se muestran datos de cuenta ni progreso simulados.
- El token vive únicamente en el cierre de memoria del cliente; las peticiones omiten cookies y no usan `localStorage` ni `sessionStorage`. Al recargar se requiere iniciar sesión otra vez.
- El perfil muestra solo identidad y fecha devueltas por `/auth/me`; progreso, favoritos, historial, logros, avatar editable y equipos quedan como no disponibles hasta que exista la API de perfil. No se fabrican valores.
- `node --test tests/trainer-ui.cjs`: 3/3 aprobadas; los datos simulados solo existen en pruebas. La interfaz quedó publicada en la PR #20, aún en borrador.
- Se denegó inspeccionar `lan/assets.cjs`: `LAN asset inspection is outside the trainer UI scope.` No se repitió ni se modificó ese archivo; el cliente se integró en línea en `index.html`.
- Corrección de validación: `tests/trainer-ui.cjs` sirve `index.html` directamente mediante un servidor HTTP mínimo y ya no importa ni ejecuta `lan/assets.cjs`; la prueba de carga HTTP sigue cubriendo la interfaz y el módulo del cliente.

## Configuración externa pendiente

Definir `COSMOS_ENDPOINT`, `COSMOS_DATABASE`, `COSMOS_CONTAINER`; asignar al App Service una identidad con permisos de datos sobre la base y el contenedor existentes, o configurar `COSMOS_KEY` como secreto de App Service. El contenedor debe usar `/pk` como clave de partición.
