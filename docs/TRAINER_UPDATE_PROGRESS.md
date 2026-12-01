# Trainer Update — progreso

Rama: `feature/trainer-update` · Base: `main` (`d1b884f`)

## Fases

| Fase | Estado | Dependencias |
|---|---|---|
| 1. Persistencia Cosmos DB | Completa | — |
| 2. Cuentas y sesiones | Pendiente | 1 |
| 3. Perfil de entrenador | Pendiente | 2 |
| 4. Integración online | Pendiente | 1, 2 |
| 5. Equipos en la nube | Pendiente | 2 |
| 6. Progresión | Pendiente | 2, 4 |
| 7. Ranking ELO | Pendiente | 4, 6 |
| 8. Seguridad, privacidad y regresión | Pendiente | 1–7 |

## Decisiones y estado técnico

- `online/store.mjs` ofrece acceso compartido a documentos, consultas y lotes transaccionales Cosmos con partición `/pk`.
- La capa solo lee la base de datos y el contenedor existentes; nunca los crea. Admite clave explícita por variable de entorno o credencial de identidad administrada.
- Documentos previstos: `account`, `session`, `profile`, `team`, `stats`, `match`, `ranking`, `result` y `pair`. Cada registro declara `id` y `pk`.
- Dependencias incorporadas: `@azure/cosmos` y `@azure/identity`. No se aprovisionaron recursos ni se incluyeron credenciales.
- Autenticación acordada: Bearer sobre HTTPS, token del navegador solo en memoria, CORS limitado a `https://neggy.dev`, sin cookie ni Web Storage; el registro permanecerá desactivado hasta configurar y revisar la seguridad.

## Verificación

- `node --test tests/trainer-store.cjs`: 2/2 pruebas aprobadas.
- `npm install`: completado; auditoría de dependencias sin vulnerabilidades reportadas.
- No se verificó conexión real a Cosmos DB: requiere un contenedor preconfigurado y credenciales externas.

## Configuración externa pendiente

Definir `COSMOS_ENDPOINT`, `COSMOS_DATABASE`, `COSMOS_CONTAINER`; asignar al App Service una identidad con permisos de datos sobre la base y el contenedor existentes, o configurar `COSMOS_KEY` como secreto de App Service. El contenedor debe usar `/pk` como clave de partición.
