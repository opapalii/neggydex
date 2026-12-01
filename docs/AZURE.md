# Desplegar el backend de Neggydex

1. Fusiona la PR en `main`. En el portal de Azure, abre el App Service Linux existente de Neggydex. En **Settings → Configuration → General settings**, selecciona Node.js 22 LTS, escribe `npm start` en **Startup Command**, deja **HTTPS Only** activado y guarda. En Linux, Azure habilita WebSockets automáticamente.
2. En **Settings → Environment variables → App settings**, añade `MAX_WS_CONNECTIONS=5` y `ONLINE_ORIGIN=https://neggy.dev`. Deja que Azure proporcione `PORT`. Si el App Service ya tiene `SCM_DO_BUILD_DURING_DEPLOYMENT` habilitado, ponlo en `false` porque GitHub Actions empaqueta las dependencias de producción.
3. En **Deployment Center → Settings**, selecciona **GitHub** como origen y **GitHub Actions** como proveedor. Autoriza tu cuenta de GitHub, selecciona **opapalii → neggydex → main**, elige **Basic authentication** y pulsa **Save**. Si la opción está deshabilitada, activa **SCM Basic Auth Publishing Credentials** en **General settings**. Este flujo usa el perfil de publicación del servicio existente. Azure guarda el perfil como secreto de GitHub.
4. Abre el workflow que Azure acaba de generar en `.github/workflows/`. Conserva su disparador para `main` y sustituye su bloque `jobs:` por el de abajo. Usa el nombre del App Service que figura en **Overview** y el nombre del secreto y el nombre de la aplicación que figuran en el workflow generado. Si `main` está protegida, aplica la edición mediante una PR.

```yaml
jobs:
  deploy:
    uses: ./.github/workflows/azure-backend.yml
    with:
      app-name: neggydex-server
    secrets:
      publish-profile: ${{ secrets.AZUREAPPSERVICE_PUBLISHPROFILE_NOMBRE_GENERADO }}
```

5. En **GitHub → Actions**, comprueba que la ejecución de `main` termina correctamente. Verifica que `/health` devuelve `{"status":"ok"}` y abre **Combate → PvP online → Online** en dos navegadores con alias distintos.

```sh
curl -fsS https://neggydex-server-cwb5gkawgpemeue7.spaincentral-01.azurewebsites.net/health
```

El plan F1 admite cinco WebSockets simultáneos. Neggydex usa uno por jugador y permite dos combates simultáneos. Las salas y partidas están en memoria. Si Azure reinicia la aplicación, hay que volver a conectar. El servidor necesita acceso a PokeAPI para validar equipos que aún no estén en caché.

[Deployment Center y GitHub Actions](https://learn.microsoft.com/en-us/azure/app-service/deploy-continuous-deployment) · [Límite WebSocket en App Service Linux](https://learn.microsoft.com/en-us/troubleshoot/azure/app-service/faq-app-service-linux#are-websockets-supported)
