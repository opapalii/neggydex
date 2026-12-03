# Verificar las cuentas en Azure con el registro cerrado

Usa Bash en Azure Cloud Shell. El primer bloque solo consulta los recursos existentes. El segundo se ejecuta en el **contenedor Linux del App Service** y escribe una cuenta desechable en Cosmos DB. Mantén abierta la terminal hasta confirmar su borrado. Los procesos de Node son independientes y el servicio sigue atendiendo tráfico. Programa esta prueba cuando el código auditado ya esté disponible por el proceso de publicación autorizado.

| Variable del App Service | Valor esperado para la comprobación |
| --- | --- |
| `COSMOS_ENDPOINT` | `https://neggydex-db.documents.azure.com:443/` |
| `COSMOS_DATABASE` / `COSMOS_CONTAINER` | `neggydex` / `accounts` |
| `TRAINER_API_ENABLED` / `TRAINER_SECURITY_REVIEWED` | `true` / `true`, cuando el backend auditado esté autorizado y disponible |
| `TRAINER_ALLOW_REGISTRATION` | `false` o ausente |
| `ONLINE_ORIGIN` | `https://neggy.dev` (valor predeterminado) |

El servidor usa la identidad administrada del sistema. El operador necesita acceso para consultar el App Service, su configuración, los roles nativos de Cosmos y Azure Monitor, además del terminal SSH indicado abajo.

## 1. Comprobar destino y permisos en Cloud Shell

Selecciona la suscripción correcta cuando se solicite. Los nombres de recurso proceden de la configuración documentada del proyecto. Confirma los grupos que devuelve Azure.

```bash
set -euo pipefail
az account list --query '[].{Nombre:name,ID:id}' -o table
read -rp 'ID de la suscripción de Neggydex: ' SUBSCRIPTION_ID
az account set --subscription "$SUBSCRIPTION_ID"
export APP=neggydex-server COSMOS_ACCOUNT=neggydex-db
export COSMOS_DATABASE=neggydex COSMOS_CONTAINER=accounts
APP_RG=$(az resource list --name "$APP" --resource-type Microsoft.Web/sites --query '[0].resourceGroup' -o tsv)
COSMOS_RG=$(az cosmosdb list --query "[?name=='$COSMOS_ACCOUNT'].resourceGroup | [0]" -o tsv)
test -n "$APP_RG" && test -n "$COSMOS_RG"
printf 'App Service: %s/%s\nCosmos: %s/%s\n' "$APP_RG" "$APP" "$COSMOS_RG" "$COSMOS_ACCOUNT"
site=$(az webapp show -g "$APP_RG" -n "$APP" --query '{host:defaultHostName,https:httpsOnly,principal:identity.principalId}' -o json)
HOST=$(jq -er '.host' <<<"$site")
PRINCIPAL=$(jq -er '.principal' <<<"$site")
jq -e '.https == true' <<<"$site"
az webapp list-instances -g "$APP_RG" -n "$APP" --query '[].name' -o tsv
export COSMOS_ENDPOINT=$(az cosmosdb show -g "$COSMOS_RG" -n "$COSMOS_ACCOUNT" --query documentEndpoint -o tsv)
container=$(az cosmosdb sql container show -g "$COSMOS_RG" -a "$COSMOS_ACCOUNT" -d "$COSMOS_DATABASE" -n "$COSMOS_CONTAINER" --query resource -o json)
jq -e '{particion:.partitionKey.paths,ttl:.defaultTtl}' <<<"$container"
jq -e '.partitionKey.paths == ["/pk"] and (.defaultTtl == null or .defaultTtl == -1)' <<<"$container"

roles=$(az cosmosdb sql role assignment list -g "$COSMOS_RG" -a "$COSMOS_ACCOUNT" --query "[?principalId=='$PRINCIPAL'].{scope:scope,role:roleDefinitionId}" -o json)
jq -e 'length > 0' <<<"$roles"
jq -r '.[] | [.scope,.role] | @tsv' <<<"$roles"
while read -r role; do
  az cosmosdb sql role definition show -g "$COSMOS_RG" -a "$COSMOS_ACCOUNT" --id "${role##*/}" --query '{rol:roleName,acciones:permissions[].dataActions}' -o json
done < <(jq -r '.[].role' <<<"$roles" | sort -u)

settings=$(az webapp config appsettings list -g "$APP_RG" -n "$APP" --query "[?name=='COSMOS_ENDPOINT'||name=='COSMOS_DATABASE'||name=='COSMOS_CONTAINER'||name=='TRAINER_API_ENABLED'||name=='TRAINER_SECURITY_REVIEWED'||name=='TRAINER_ALLOW_REGISTRATION'].{key:name,value:value}" -o json | jq 'from_entries')
jq -e --arg ep "$COSMOS_ENDPOINT" --arg db "$COSMOS_DATABASE" --arg ct "$COSMOS_CONTAINER" '
  def endpoint: rtrimstr("/") | rtrimstr(":443");
  (.COSMOS_ENDPOINT|endpoint)==($ep|endpoint) and .COSMOS_DATABASE==$db and .COSMOS_CONTAINER==$ct
  and .TRAINER_API_ENABLED=="true" and .TRAINER_SECURITY_REVIEWED=="true"
  and (.TRAINER_ALLOW_REGISTRATION // "false")=="false"' <<<"$settings"
curl --fail --silent --show-error --max-time 20 -H 'Origin: https://neggy.dev' "https://$HOST/api/trainer/auth/status" |
  jq -e '.available==true and .registrationEnabled==false'
```

Antes de continuar, comprueba los **alcances efectivos** de las asignaciones del principal de la identidad del sistema. El SDK necesita `Microsoft.DocumentDB/databaseAccounts/readMetadata` para el descubrimiento de la cuenta y los metadatos de `neggydex/accounts`. Si el SDK devuelve 403 en el recurso `/`, revisa en particular la lectura de metadatos a nivel de cuenta. Mantén las operaciones sobre documentos acotadas al contenedor. La prueba con la identidad confirma el alcance efectivo. Para los documentos del contenedor necesita `items/read`, `items/create`, `items/replace` e `items/delete`. El borrado de la cuenta utiliza consultas, que requieren `containers/executeQuery` y `containers/readChangeFeed`. Los comodines del rol integrado Data Contributor incluyen estas operaciones. Revisa cada acción junto con su asignación. Un error 403 o un requisito de permisos pendiente detiene la prueba. [Referencia de Microsoft sobre el plano de datos](https://learn.microsoft.com/azure/cosmos-db/reference-data-plane-security)

El TTL por defecto `-1` conserva los documentos permanentes y permite expirar las sesiones nuevas mediante su TTL individual. Con TTL deshabilitado, las sesiones caducan para autenticación, pero sus documentos siguen ocupando espacio hasta el borrado de la cuenta. Las sesiones históricas sin TTL también requieren evaluar la retención antes de abrir el registro.

## 2. Escribir, releer desde otro proceso y limpiar

Desde **Cloud Shell**, abre el terminal del App Service. Si la suscripción impide SSH, la comprobación queda pendiente.

```bash
az webapp ssh --resource-group "$APP_RG" --name "$APP"
```

En **Bash del App Service**, ejecuta el bloque siguiente. Comprueba primero las sumas de los módulos del backend auditado. Se usan las variables heredadas del App Service. `IDENTITY_ENDPOINT` e `IDENTITY_HEADER` las proporciona Azure. La contraseña y el token de prueba solo estarán en este terminal y sus procesos hijos.

```bash
set +x
set -e
cd /home/site/wwwroot
sha256sum -c <<'HASHES'
4d9a2a6cf276554ada51c0771f9ff3201a184719efcc398e65e159b8f3454c74  online/accounts.mjs
a1a4a34cb8a9dca0d3dcd09dc1fc46628e4a8b3246b6095a7541bfb92a1792bf  online/store.mjs
761ad949a2bf413185ce66409e490a65589735092976fa28c75ea31613648406  online/trainer-library.mjs
b74ec2f261f77ced522985dc133988e98415bb282a5c56bb3d558a37f3993194  online/trainer-api.mjs
72a1c486c8725bd3940e5258c32e329271612e462a9e821d3e7aa871a58454a5  online/server.mjs
fc94fe197f55fd086c1318da2c27286f8aa4bab0ce8fa143be56d106bf10b753  online/trainer-errors.mjs
HASHES
```

Tras obtener seis resultados correctos, copia el bloque completo. La función vuelve a validar el destino y el registro en cada proceso. La habilitación del constructor para crear la cuenta desechable se limita a ese proceso. Conserva el nombre impreso si hay una interrupción.

```bash
export PROBE_USER="fase12_$(openssl rand -hex 8)"
export PROBE_PASSWORD="$(openssl rand -hex 32)"
printf 'Cuenta de verificación: %s\n' "$PROBE_USER"
probe() {
  node --input-type=module - "$1" <<'JS'
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCosmosStore} from './online/store.mjs';
import {createTrainerAccounts} from './online/accounts.mjs';
const e=process.env, step=process.argv[2];
try {
  assert.equal(new URL(e.COSMOS_ENDPOINT).origin,'https://neggydex-db.documents.azure.com');
  assert.equal(e.COSMOS_DATABASE,'neggydex');
  assert.equal(e.COSMOS_CONTAINER,'accounts');
  assert.equal(e.TRAINER_ALLOW_REGISTRATION??'false','false');
  assert.equal(e.TRAINER_API_ENABLED,'true');
  assert.equal(e.TRAINER_SECURITY_REVIEWED,'true');
  assert.ok(e.IDENTITY_ENDPOINT && e.IDENTITY_HEADER);
  assert.match(e.PROBE_USER,/^fase12_[0-9a-f]{16}$/);
  assert.match(e.PROBE_PASSWORD,/^[0-9a-f]{64}$/);
  const store=createCosmosStore();
  await store.ready();
  const accounts=createTrainerAccounts({store,registrationEnabled:step==='create'});
  const team={id:'fase12',name:'Equipo de prueba',m:[{id:25,mv:[]},null,null,null,null,null]};
  const card={displayName:'Prueba Fase 12',avatarPokemon:25,cardTheme:'coral',region:'Kanto'};
  if(step==='create'){
    const {session,account}=await accounts.register(e.PROBE_USER,e.PROBE_PASSWORD);
    process.stdout.write(session.token+' '+account.userId);
  } else if(step==='write'){
    await accounts.saveCard(e.PROBE_TOKEN,card);
    await accounts.library(e.PROBE_TOKEN,{version:0,favorites:[25],teams:[team]});
  } else if(step==='read'){
    const {session}=await accounts.login(e.PROBE_USER,e.PROBE_PASSWORD);
    const {account,profile}=await accounts.authenticate(session.token);
    assert.equal(account.username,e.PROBE_USER);
    assert.equal(account.userId,e.PROBE_ID);
    for(const [key,value] of Object.entries(card))assert.equal(profile[key],value);
    assert.deepEqual(await accounts.library(session.token),{version:1,favorites:[25],teams:[team]});
    const base='https://neggydex-server-cwb5gkawgpemeue7.spaincentral-01.azurewebsites.net';
    const response=await fetch(base+'/api/trainer/auth/me',{
      headers:{Authorization:'Bearer '+session.token},redirect:'error',signal:AbortSignal.timeout(15000)
    });
    assert.equal(response.status,200);
    const me=await response.json();
    assert.equal(me.username,e.PROBE_USER);
    for(const [key,value] of Object.entries(card))assert.equal(me.card[key],value);
    assert.deepEqual(me.library,{version:1,favorites:[25],teams:[team]});
    await accounts.logout(session.token);
    await assert.rejects(accounts.authenticate(session.token),{statusCode:401});
  } else if(step==='clean'){
    const digest=createHash('sha256').update(e.PROBE_TOKEN).digest('hex');
    const session=await store.get(digest,'session:'+digest);
    if(session){
      assert.equal(session.userId,e.PROBE_ID);
      await accounts.deleteAccount(e.PROBE_TOKEN);
    }
    const params=[{name:'@owner',value:e.PROBE_ID}];
    assert.equal((await store.query({query:'SELECT c.id FROM c WHERE c.pk=@owner',parameters:params},e.PROBE_ID)).length,0);
    assert.equal((await store.query({query:"SELECT c.id FROM c WHERE c.type='session' AND c.userId=@owner",parameters:params})).length,0);
    assert.equal(await accounts.isUsernameReserved(e.PROBE_USER),false);
    await assert.rejects(accounts.authenticate(e.PROBE_TOKEN),{statusCode:401});
  } else throw Error('Paso desconocido');
} catch(error) {
  console.error('Falló la prueba',step,'tipo',error.name,'estado',error.statusCode??error.code??error.cause?.code??'sin código');
  process.exitCode=1;
}
JS
}
if receipt=$(probe create); then
  read -r PROBE_TOKEN PROBE_ID <<<"$receipt"
  unset receipt
  export PROBE_TOKEN PROBE_ID
  if probe write && probe read; then
    echo 'Persistencia confirmada en dos procesos del App Service.'
  else
    echo 'Persistencia sin confirmar. Se intentará limpiar la cuenta de prueba.'
  fi
  if probe clean; then
    echo 'Limpieza confirmada.'
    unset PROBE_TOKEN PROBE_ID PROBE_PASSWORD PROBE_USER
  else
    echo 'Limpieza pendiente. Conserva esta sesión y repite probe clean tras resolver el error.'
  fi
else
  echo 'Alta sin confirmar. Conserva la sesión y el nombre para revisar el resultado antes de repetir.'
fi
```

Si `create` perdió la respuesta, comprueba el nombre de prueba con el operador antes de repetir el alta. Un fallo de borrado parcial puede necesitar el token de la primera sesión para reanudar. Sal del terminal SSH después de ver ambas confirmaciones.

## 3. Revisar consumo y decidir

De vuelta en Cloud Shell, consulta las RU y los 429 del contenedor durante la ventana de la prueba. Las métricas pueden tardar unos minutos e incluir otras solicitudes.

```bash
ACCOUNT_ID=$(az cosmosdb show -g "$COSMOS_RG" -n "$COSMOS_ACCOUNT" --query id -o tsv)
FILTER="DatabaseName eq '$COSMOS_DATABASE' and CollectionName eq '$COSMOS_CONTAINER'"
az monitor metrics list --resource "$ACCOUNT_ID" --metric TotalRequestUnits --aggregation Total --interval PT1M --offset 1h --filter "$FILTER" --query 'value[].timeseries[].data[?total!=null].[timeStamp,total]' -o json
az monitor metrics list --resource "$ACCOUNT_ID" --metric TotalRequests --aggregation Count --interval PT1M --offset 1h --filter "$FILTER and StatusCode eq '429'" --query 'value[].timeseries[].data[?count!=null].[timeStamp,count]' -o json
```

Registra fecha, revisión, principal, alcance, resultado de relectura y limpieza, RU y 429. Mantén cerrado el registro si falta evidencia de cualquiera de esos puntos. Los límites de alta y contraseña viven en el proceso. Antes de abrirlo, confirma el número de instancias y la dirección que el proxy presenta al servidor. Un reinicio restablece los contadores. El presupuesto apropiado de RU depende del tráfico y la capacidad del recurso existente.

## Fase 15 · Límites por cliente en App Service

El socket identifica al interlocutor TCP inmediato. Detrás de App Service puede corresponder al proxy y agrupar varios clientes. El código puede usar `Client-IP` con `TRAINER_TRUST_AZURE_CLIENT_IP=true` dentro de App Service. Azure documenta que su frontal sobrescribe esa cabecera. Los límites ignoran `X-Forwarded-For` y `X-Client-IP`. Si falta una IP válida en el modo Azure, se aplica un contador compartido. Fuera de ese modo se usa el socket. [Cabeceras de Azure App Service para Linux](https://github.com/Azure/app-service-linux-docs/blob/master/Things_You_Should_Know/headers.md#client-ip)

Antes de autorizar el registro público, confirma que todas las rutas hacia el proceso pasan por el frontal de App Service que sobrescribe `Client-IP`. En una comprobación operativa autorizada con el registro cerrado, verifica desde dos redes con IPs públicas distintas que el frontal entrega un único valor válido por petición, que coincide con la IP de salida y que cada cliente tiene su propio contador al activar el modo Azure. Verifica también que las cabeceras enviadas por el cliente no alteran ese contador. Registra el resultado sin conservar IPs en bruto ni añadir un endpoint de diagnóstico público. Si la ruta de entrada o el resultado quedan sin confirmar, el registro sigue cerrado.

El presupuesto de registro es de 10 intentos por cliente y 30 totales cada 15 minutos por proceso. Confirma el número de instancias y que ese presupuesto es aceptable. Los reinicios restablecen los contadores.

### Comandos de Cloud Shell para la fase 15

En la suscripción de Neggydex, consulta la configuración sin imprimir secretos. Revisa los hostnames y las restricciones para identificar el frontal que recibe cada ruta pública. La configuración de Azure no muestra la cabecera que recibe Node en cada solicitud.

```bash
APP=neggydex-server
APP_RG=$(az resource list --name "$APP" --resource-type Microsoft.Web/sites --query '[0].resourceGroup' -o tsv)
test -n "$APP_RG"
HOST=$(az webapp show -g "$APP_RG" -n "$APP" --query defaultHostName -o tsv)
az webapp show -g "$APP_RG" -n "$APP" --query '{host:defaultHostName,hostnames:hostNames,publicNetworkAccess:publicNetworkAccess,httpsOnly:httpsOnly}' -o json
az webapp config access-restriction show -g "$APP_RG" -n "$APP" -o json
az webapp list-instances -g "$APP_RG" -n "$APP" --query 'length(@)' -o tsv
az webapp config appsettings list -g "$APP_RG" -n "$APP" --query "[?name=='TRAINER_TRUST_AZURE_CLIENT_IP'||name=='TRAINER_ALLOW_REGISTRATION'].{name:name,value:value}" -o table
curl -fsS --max-time 20 "https://$HOST/api/trainer/auth/status" | jq -e '.available == true and .registrationEnabled == false'
```

Para comprobar los contadores sin tocar Azure, en el checkout de esta PR dentro de Cloud Shell usa Node 22 o superior y ejecuta la regresión. Las direcciones sintéticas representan clientes distintos detrás del frontal y la prueba comprueba también que las cabeceras enviadas directamente por el cliente se ignoran cuando no hay un frontal de confianza.

```bash
npm ci
node --test --test-name-pattern='request limits|registration admission' tests/trainer-accounts.cjs
```

La comprobación real requiere que la revisión de la fase 15 ya esté desplegada y que `TRAINER_TRUST_AZURE_CLIENT_IP` ya esté en `true`. Conserva `TRAINER_ALLOW_REGISTRATION` desactivada. Con una sola instancia y en una ventana autorizada, ejecuta el primer bloque desde Cloud Shell y el segundo desde otra red con una IP pública distinta, dentro de los mismos 15 minutos. Los cuerpos JSON inválidos se rechazan antes de autenticar o escribir datos. Usa el hostname público verificado arriba en ambos clientes.

```bash
for i in {1..11}; do
  curl -sS --max-time 20 -o /dev/null -w '%{http_code}\n' \
    -H 'Content-Type: application/json' --data-binary '{' \
    "https://$HOST/api/trainer/auth/login"
done
```

```bash
read -rp 'Hostname de App Service verificado en Cloud Shell: ' HOST
curl -sS --max-time 20 -o /dev/null -w '%{http_code}\n' \
  -H 'Content-Type: application/json' --data-binary '{' \
  "https://$HOST/api/trainer/auth/login"
```

Con contadores iniciales vacíos se esperan diez `400` y un `429` en la primera red, y un `400` en la segunda. Esto verifica la separación de contadores. La sobrescritura de `Client-IP` se apoya en el contrato documentado de Azure y debe confirmarse para el ingreso real antes de autorizar el registro. Si no está disponible la observación autorizada del valor recibido por el trabajador, deja esa comprobación pendiente y el registro cerrado.
