# Validación y publicación de 17H, Ranked y Social

Ejecuta la prueba desde el checkout revisado con Node.js 22 o superior y Azure CLI. Usa un **contenedor de prueba existente y autorizado**, separado del de cuentas reales. La clave de partición debe ser `/pk`. El TTL por defecto debe estar deshabilitado o ser `-1`. Usa una identidad con permisos de datos para metadatos, lectura, creación, consulta, reemplazo condicional y borrado en ese contenedor. [Permisos del plano de datos de Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/reference-data-plane-security)

El guion usa `COSMOS_SMOKE_*`, exige confirmar el destino completo y rechaza el contenedor de producción documentado del proyecto. Cada ejecución reserva cinco particiones con un identificador aleatorio y una marca de propiedad. Las dos cuentas desechables carecen de credenciales, sesiones y reservas de nombre. Los tres pasos abren clientes de Cosmos independientes. La limpieza comprueba la marca y la lista de documentos antes del borrado y verifica que las cinco particiones queden vacías.

## Ejecutar desde PowerShell

```powershell
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Falló npm ci.' }
az login
if ($LASTEXITCODE -ne 0) { throw 'Falló el inicio de sesión de Azure CLI.' }
az account show --query '{Suscripcion:name,Tenant:tenantId}' -o table

$env:COSMOS_SMOKE_ENDPOINT = Read-Host 'Endpoint HTTPS de la cuenta Cosmos de prueba'
$env:COSMOS_SMOKE_DATABASE = Read-Host 'Base de datos de prueba'
$env:COSMOS_SMOKE_CONTAINER = Read-Host 'Contenedor de prueba existente'
$target = Read-Host 'Confirma host.documents.azure.com/base/contenedor'
$run = 'smoke-' + [guid]::NewGuid().ToString('N').Substring(0,24)
Write-Host "ID de ejecución $run"

try {
    node scripts/check-cosmos-ranked.mjs seed $run --confirm-target $target --azure-cli
    if ($LASTEXITCODE -ne 0) { throw 'Seed sin confirmar.' }
    node scripts/check-cosmos-ranked.mjs recover $run --confirm-target $target --azure-cli
    if ($LASTEXITCODE -ne 0) { throw 'Recuperación sin confirmar.' }
} finally {
    node scripts/check-cosmos-ranked.mjs cleanup $run --confirm-target $target --azure-cli
    if ($LASTEXITCODE -ne 0) { throw "Limpieza sin confirmar. Conserva el ID $run y el destino probado." }
    node scripts/check-cosmos-ranked.mjs cleanup $run --confirm-target $target --azure-cli
    if ($LASTEXITCODE -ne 0) { throw "Relectura de limpieza sin confirmar para $run." }
}
```

Si la terminal se cierra, recupera los mismos valores de destino y `run`, y ejecuta los dos comandos `cleanup`. Conserva el ID, la revisión de Git, la fecha y el estado de cada paso hasta recibir dos confirmaciones de limpieza. El guion se detiene ante 403, 429 o particiones con documentos inesperados. Repite la limpieza con el mismo ID cuando se haya resuelto el error.

- `seed` comprueba el ELO de Individual y VGC, un lote rechazado por ETag obsoleto y la ausencia de su escritura parcial. Deja una entrega de Ranked pendiente de 17H, un resultado casual en su propia cola y una solicitud Social en una partición exclusiva de prueba.
- `recover` comprueba las consultas de clasificación e historial, repite el resultado en paralelo y lo vuelve a presentar por la cola de 17H. Cada cuenta termina con dos combates verificados, una victoria y un recibo por combate. También comprueba la concesión concurrente y el equipamiento de una recompensa Ranked. En Social verifica la solicitud tras reinicio, la aceptación concurrente, la lectura pública y el bloqueo.
- `cleanup` comprueba que las cinco particiones estén vacías después del borrado. Una segunda ejecución, con otro cliente de Cosmos, vuelve a comprobar el estado.

## Comprobaciones antes de publicar

Para **17H**, registra el resultado real del guion, comprueba los permisos efectivos de la identidad administrada del App Service y verifica los metadatos y las RU del contenedor previsto. La validación con Azure CLI demuestra los permisos de la identidad local. Para la comprobación de la identidad administrada, usa la misma prueba con un destino de prueba autorizado y omite `--azure-cli` cuando la identidad esté disponible. La guía anterior también contiene consultas de solo lectura para la configuración y los roles del App Service. [Verificación previa de cuentas en Azure](AZURE_TRAINER_CHECK.md#1-comprobar-destino-y-permisos-en-cloud-shell)

Para **Ranked**, comprueba el lote y las consultas de la misma versión en Cosmos real, registra RU y 429 de los recursos existentes y repite LAN personalizado y VGC con un navegador que obtenga candidatos ICE. Revisa las fechas UTC y los formatos aprobados antes de introducir un calendario. Comprueba que el servicio de matchmaking se ejecute en una sola instancia y respete el cupo de WebSocket previsto. Mantén `TRAINER_ALLOW_REGISTRATION` ausente o en `false`. [Calendario de ejemplo](examples/ranked-seasons.json)

El ejemplo del repositorio se analiza localmente con este comando. El servidor solo lee la variable `RANKED_SEASONS` de su entorno.

```powershell
node --input-type=module -e "import {readFileSync} from 'node:fs'; import {rankedSeasons} from './online/ranked-rules.mjs'; console.table(rankedSeasons(readFileSync('docs/examples/ranked-seasons.json','utf8')));"
```

El workflow de Azure puede desplegar al integrar en `main`. Coordina esa publicación con el operador después de las comprobaciones y conserva `RANKED_SEASONS` ausente hasta confirmar la compatibilidad del cliente y el backend publicados.


## Orden de integración y salida

1. Ejecuta `seed`, `recover` y ambas comprobaciones de `cleanup` con el candidato completo de la PR #33. Registra el resultado real y verifica RBAC, RU y 429. Repite las dos partidas WebRTC LAN aplazadas. Comprueba en dos cuentas de prueba el aviso fuera de Amigos, la invitación, la revocación del perfil público y el bloqueo.
2. Integra primero la PR #33 en `feature/ranked-update`. Confirma que su SHA es ancestro de la cabecera de la PR #32 y que la comparación incluye 18B–18G y 19. Integra después #32 en `feature/trainer-profile-overhaul`. Usa un método que conserve la ascendencia durante estos dos pasos.
3. Tras aprobar el candidato, lleva esa rama integrada a `main` mediante el flujo de publicación autorizado. El push a `main` puede desplegar Azure. Comprueba la revisión efectiva del frontend y el backend, HTTPS, el estado de cuentas con registro cerrado, un desafío Online y las vistas Trainer League, Ranked y Amigos. Si falla la comprobación, detén la activación y coordina la reversión mediante el mismo flujo.
4. Activa Ranked únicamente cuando cliente y servidor sean compatibles y se aprueben las fechas UTC y sus formatos. Conserva el calendario ausente durante el resto de la validación. Social usa la configuración existente de cuentas y cada usuario autoriza la publicación de su perfil.
