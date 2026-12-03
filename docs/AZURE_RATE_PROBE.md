# Diagnóstico temporal de los límites en App Service

El patrón observado encaja con una clave compartida. En la PR #26, si el modo Azure está activo y `Client-IP` falta o no es una IP válida, el límite usa `unknown`. Eso incluye valores con puerto o listas. También puede haber un proxy común, contadores previos o un `429` fuera del límite de inicio de sesión. El resultado actual no permite distinguirlos. [Código desplegado según la PR #26](https://github.com/opapalii/neggydex/pull/26)

La rama instrumenta la ruta existente y deja las respuestas y la lógica de límites intactas. Solo registra la forma de cinco cabeceras, huellas HMAC con una clave aleatoria por proceso, el contador seleccionado y el estado HTTP. No imprime direcciones, tokens, credenciales, cuerpos ni el marcador de correlación. Caduca como máximo a los diez minutos y admite hasta ocho solicitudes marcadas por proceso. Solo funciona con el registro cerrado.

## 1. Preparar y activar desde Azure Cloud Shell

Ejecuta estos pasos manualmente durante la ventana autorizada. Mantén abierta la misma sesión de Cloud Shell para retirar la sonda. Necesitas Node 22, `npm`, `zip` y acceso de operador al App Service. Confirma la suscripción con `az account show -o table`. Verifica el SHA de la revisión que está desplegada antes de prepararla como restauración. Si desconoces ese SHA, si el registro está abierto o si no hay acceso a logs privados, detén la prueba antes de desplegar.

```bash
set -euo pipefail
APP=neggydex-server
APP_RG=$(az resource list --name "$APP" --resource-type Microsoft.Web/sites --query '[0].resourceGroup' -o tsv)
test -n "$APP_RG"
HOST=$(az webapp show -g "$APP_RG" -n "$APP" --query defaultHostName -o tsv)

verificar_registro() {
  local registro
  registro=$(az webapp config appsettings list -g "$APP_RG" -n "$APP" \
    --query "[?name=='TRAINER_ALLOW_REGISTRATION'].value | [0]" -o tsv) || return
  test "$registro" != true || return 1
  curl -fsS --max-time 20 "https://$HOST/api/trainer/auth/status" |
    jq -e '.available == true and .registrationEnabled == false'
}
verificar_registro
node -e 'if (process.versions.node.split(".")[0] !== "22") process.exit(1)'
read -rp 'SHA completo de la revisión estable desplegada: ' ESTABLE
[[ "$ESTABLE" =~ ^[0-9a-f]{40}$ ]]
PROBE_DIR=$(mktemp -d)
git clone --branch diag/phase-15-azure-rate-limits https://github.com/opapalii/neggydex.git "$PROBE_DIR/repo"
SONDA=$(git -C "$PROBE_DIR/repo" rev-parse HEAD)
git -C "$PROBE_DIR/repo" merge-base --is-ancestor "$ESTABLE" "$SONDA"
git -C "$PROBE_DIR/repo" diff --stat "$ESTABLE" "$SONDA"

empaquetar() {
  mkdir "$PROBE_DIR/$2"
  git -C "$PROBE_DIR/repo" archive "$1" | tar -xf - -C "$PROBE_DIR/$2"
  (cd "$PROBE_DIR/$2" && npm ci --omit=dev && zip -qr "$PROBE_DIR/$2.zip" .)
}
empaquetar "$ESTABLE" estable
empaquetar "$SONDA" sonda
```

Revisa que la diferencia corresponda al diagnóstico antes de ejecutar el despliegue manual. Genera el marcador después de desplegar, para aprovechar la ventana completa. Usa el mismo marcador en las dos redes. Evita copiarlo a conversaciones o logs.

```bash
verificar_registro
az webapp deploy -g "$APP_RG" -n "$APP" --type zip --restart true --src-path "$PROBE_DIR/sonda.zip" --output none
verificar_registro
MARCADOR=$(openssl rand -hex 16)
CADUCIDAD=$(($(date +%s%3N) + 600000))
az webapp config appsettings set -g "$APP_RG" -n "$APP" \
  --settings "TRAINER_RATE_PROBE=${MARCADOR}:${CADUCIDAD}" --output none
```

Abre otra sesión de Cloud Shell en la misma suscripción para observar solo las líneas de la sonda en el canal privado de logs existente. Si el canal no devuelve las anotaciones, retira la sonda según el paso 3.

```bash
APP=neggydex-server
APP_RG=$(az resource list --name "$APP" --resource-type Microsoft.Web/sites --query '[0].resourceGroup' -o tsv)
az webapp log tail -g "$APP_RG" -n "$APP" |
  grep --line-buffered -E '"evento":"trainer-rate-(probe|counter)"'
```

## 2. Enviar una solicitud desde cada red

Desde Cloud Shell, con el hostname público verificado en `HOST`, envía una sola petición marcada como `a`.

```bash
curl -sS --max-time 20 -o /dev/null -w '%{http_code}\n' \
  -H "X-Neggy-Probe: ${MARCADOR}.a" -H 'Content-Type: application/json' \
  --data-binary '{' "https://$HOST/api/trainer/auth/login"
```

Desde PowerShell, con el mismo hostname y marcador, envía una petición desde la otra red marcada como `b`.

```powershell
$HostApp = Read-Host 'Hostname público de App Service'
$Marcador = Read-Host 'Marcador de la sonda'
curl.exe -sS --max-time 20 -o NUL -w '%{http_code}\n' -H "X-Neggy-Probe: $Marcador.b" -H 'Content-Type: application/json' --data-binary '{' "https://$HostApp/api/trainer/auth/login"
```

## 3. Interpretar, desactivar y retirar

- Compara solo anotaciones con el mismo `worker`. Las claves distintas dentro de ese proceso indican contadores distintos. Si la clave coincide y el origen es `compartido`, la forma de `client-ip` muestra si faltó o si su formato no pasó la validación. Si coincide y el origen es `client-ip`, ambos valores se normalizaron a la misma dirección.
- Compara las anotaciones `trainer-rate-counter` para saber si bloqueó `trainer-api` o `login`. Si Node registró un estado diferente del que vio el cliente, o no aparece una de las sondas, revisa el ingreso y la instancia antes de sacar conclusiones.
- Comparte solo la forma, el origen, el estado y si las claves coinciden. Mantén cerrado el registro hasta confirmar la causa.

Vuelve a la primera sesión de Cloud Shell. Elimina la configuración primero para detener la sonda y luego restaura el paquete que preparaste antes de empezar. Aunque la ventana ya haya expirado, retira ambos.

```bash
az webapp config appsettings delete -g "$APP_RG" -n "$APP" \
  --setting-names TRAINER_RATE_PROBE --output none
az webapp deploy -g "$APP_RG" -n "$APP" --type zip --restart true --src-path "$PROBE_DIR/estable.zip" --output none
SONDA_ACTIVA=$(az webapp config appsettings list -g "$APP_RG" -n "$APP" \
  --query "[?name=='TRAINER_RATE_PROBE'].name | [0]" -o tsv)
test -z "$SONDA_ACTIVA"
verificar_registro
unset MARCADOR CADUCIDAD
```

Detén la sesión de logs con Ctrl+C. En PowerShell ejecuta `Remove-Variable Marcador -ErrorAction SilentlyContinue`.

Prueba local realizada con solicitudes sintéticas. La sonda mostró la misma clave para dos peticiones sin `Client-IP`, aun con huellas distintas en la otra cabecera, e ignoró peticiones sin marcador. La prueba comprobó que las anotaciones no contenían direcciones en bruto, el marcador ni el valor de Authorization.
