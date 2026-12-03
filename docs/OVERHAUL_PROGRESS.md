# Renovación de NeggyDex

Base verificada en GitHub: `main` en `f45d78d`. El ZIP difería en tres archivos. Se conservaron el ajuste de CSS y su prueba de cabecera.

| Fase | Resultado |
| --- | --- |
| 1 · Estabilidad | Se acotó el menú a `#hd`. El perfil mantiene su cabecera en el flujo a 390, 768 y 1440 px. La prueba de Enter pasó de dos consultas a una para un movimiento sin tipo en caché. Se revalidan el cupo y los duplicados al completar la consulta. |
| 2 · Sistema visual | Navegación lateral e inferior, Silkscreen local con licencia OFL y portada de costa dibujada a 384 × 168 píxeles. Capturas revisadas a 390, 768 y 1440 px. Ocho pruebas de teclado, perfil, motivos y arena pasaron. |
| 3 · Pokédex | Catálogo con placas por especie, favoritos con estado accesible y ficha roja con paisaje de tipo. El foco vuelve al control de origen. Siete pruebas de datos, movimientos y teclado pasaron. |
| 4 · Calculadora | Puestos de ataque y defensa, intercambio en la cabecera y lectura de daño separada. Tres pruebas del flujo de equipos y cálculo pasaron. Composición revisada en los tres tamaños. |
| 5 · Cuentas | API integrada en el servidor Online tras habilitación explícita, revisión de seguridad y lectura del contenedor con partición /pk. Registro cerrado por defecto. Se corrige el envío de formularios. Dieciséis pruebas locales de cuentas, almacén y Online pasaron. |
| 6 · Entrenador | Tarjeta privada con nombre, sprite por número y tres fondos. Un recorrido en Chromium inicia sesión, edita y comprueba la tarjeta tras salir y volver a entrar, con API local y almacén en memoria. Las estadísticas proceden del servidor. |
| 7 · Combate y juegos | Estadio pixelado compartido por la preparación y la arena. Recreativa y puestos de equipo revisados en tres anchos. Se acotó el estado vacío del catálogo que ocupaba los seis huecos de equipo. Quince pruebas de combate y juegos pasaron. |
| 8 · Regresión | Se revisaron 33 capturas de Chromium en 11 vistas a 390, 768 y 1440 px, sin desbordamiento horizontal. Se ajustaron la altura de la arena móvil, el contraste de los tipos y los estados de teclado del autocompletado. El filtro por nombre pasó de 1025 especies a una en 21–29 ms con el catálogo en caché, incluida la actualización visual. |

**Validación local.** Pasaron 50 de 51 pruebas, incluidas la regresión de Enter y una partida Online entre dos navegadores por WebSocket. En la prueba LAN, Chromium no produjo un candidato ICE para la oferta. La política del entorno restringe el UDP directo. La partida WebRTC de extremo a extremo sigue pendiente.

**Cuentas y seguridad.** La API y las tarjetas se probaron con almacén local en memoria. Cosmos DB y la configuración del servidor de producción siguen pendientes de verificación. El registro público queda desactivado por defecto. La auditoría de npm informó de cero vulnerabilidades conocidas en dependencias de producción.

**Fase 9 · Prototipos.** Tres prototipos locales de la Pokédex comparten seis especies para comparar navegación, selección y fichas. [Marea](../prototipos/pokedex/marea.html) presenta una consola de dos cuerpos. [Cuaderno de Kanto](../prototipos/pokedex/herbario.html) organiza las fichas como láminas de campo. [Frecuencia Kanto](../prototipos/pokedex/onda.html) utiliza un dial nocturno. Los tres panoramas son originales, generados para esta fase. Los sprites proceden de [PokeAPI/sprites](https://github.com/PokeAPI/sprites), la misma fuente que la aplicación. La fuente Silkscreen conserva su licencia OFL. Se revisaron las tres propuestas en Chromium a 390, 768 y 1440 px. Se aprobó Marea con aportaciones del cuaderno y del dial nocturno.

**Integración de Marea.** El índice utiliza los filtros de las 1025 especies. Las fichas combinan el marco del dispositivo con paisajes por tipo. La región del Pokémon de la tarjeta determina su composición y el tema guardado determina la tinta. El constructor adopta ranuras de equipo, la calculadora y la arena muestran hábitats y el multijugador y los juegos comparten el paisaje urbano nocturno. Para servir los nuevos gráficos por LAN se amplió la lista de archivos estáticos.

**Verificación.** 36 capturas de 12 vistas en Chromium a 1440, 768 y 390 px con datos en caché y una cuenta de muestra. Regresión completa con 50 de 51 pruebas aprobadas, incluida la partida Online entre navegadores. Sigue pendiente la partida LAN por la falta de candidato ICE. Tras los últimos ajustes pasaron las tres pruebas de flujos de campo y las quince de entrenador.

**Fase 10 · Experiencia y personalización.** Apariencia clara, oscura o automática antes del primer renderizado, menú plegable, sonidos y movimiento configurables. El catálogo incorpora filtros desplegables, limpieza, vista compacta y cinco pestañas por ficha. El terreno sustituye a las plataformas de la arena. La calculadora muestra mínimo, máximo y probabilidad de KO al acertar según los PS actuales y las 16 tiradas. La tarjeta conserva región y color independientemente del compañero. Se comprobó su persistencia tras iniciar otra sesión con el almacén local de pruebas. Los panoramas ocupan 105 992 bytes menos.

**Validación.** 78 capturas de 13 vistas o estados en dos temas a 390, 768 y 1440 px. Búsqueda, limpieza, persistencia de vista y cambio de tema comprobados en los tres tamaños. Los seis controles muestreados alcanzaron al menos 11,4:1 de contraste. Regresión final con 51 de 52 pruebas aprobadas, incluida la partida Online entre navegadores. Chromium no produjo la oferta WebRTC para la prueba LAN. Su verificación extremo a extremo sigue pendiente.

## Fase 11 · Trainer Cloud Update

- Inicio y cierre de sesión, registro condicionado, cambio de contraseña, eliminación y tarjeta usan la API de entrenador. Favoritos y equipos se comparten entre dispositivos. Los invitados mantienen sus datos locales. La importación copia y deduplica sin reemplazar equipos.
- La colección usa lecturas por partición y escrituras con versión y ETag. El cliente agrupa cambios durante 600 ms, reintenta 429 de forma limitada y combina cambios independientes. Las ediciones simultáneas del mismo equipo conservan la versión remota y requieren resolver los cambios pendientes. Sin conexión, los cambios privados sin confirmar permanecen en la pestaña. Antes de cerrar o recargar se avisa de esa condición. Otra sesión recibe los datos confirmados.
- Máximo de 20 equipos de 4 KiB cada uno, nombres de 80 caracteres, seis plazas y cuatro movimientos por plaza. Los 96 KiB de colección dejan margen para los 1025 favoritos y limitan el coste de cada escritura. Se conservan las propiedades adicionales de los miembros y movimientos. El motor y el editor conservan el soporte que ya tenían para ellas.
- La revisión local cubrió scrypt, caducidad y revocación, límites por IP, usuario y sesión, concurrencia de scrypt, validación, particiones privadas, HTTPS, CORS y borrado. `npm audit --omit=dev` informó de cero vulnerabilidades conocidas. En producción, el límite por IP depende de la dirección visible al proceso de App Service. Confirma su alcance antes de abrir el registro.

### Verificación y activación en Azure tras autorizar el despliegue

1. Comprueba en Azure Portal que **HTTPS Only** esté habilitado y que la identidad administrada del sistema de `neggydex-server` sea la asignada en Cosmos DB. Comprueba los permisos **del plano de datos**. La identidad necesita `Microsoft.DocumentDB/databaseAccounts/readMetadata` al alcance que requiera el SDK y permisos de lectura, consulta y escritura sobre `neggydex/accounts`. Si falla la lectura con 403, verifica la asignación y su alcance antes de activar la API.
2. En la consola del proceso del App Service, desde el directorio con el código desplegado, comprueba la conexión y la clave de partición con la identidad administrada.

   ```sh
   node --input-type=module -e "import { createCosmosStore } from './online/store.mjs'; await createCosmosStore().ready(); console.log('Cosmos listo')"
   ```

3. Tras verificar la configuración y revisar el acceso, usa las variables ya existentes `COSMOS_ENDPOINT=https://neggydex-db.documents.azure.com:443/`, `COSMOS_DATABASE=neggydex` y `COSMOS_CONTAINER=accounts`. Configura `TRAINER_API_ENABLED=true`, `TRAINER_SECURITY_REVIEWED=true` y `TRAINER_ALLOW_REGISTRATION=false`. Reinicia el App Service y comprueba el estado.

   ```sh
   curl -fsS -H 'Origin: https://neggy.dev' https://neggydex-server-cwb5gkawgpemeue7.spaincentral-01.azurewebsites.net/api/trainer/auth/status
   ```

   Espera `{"available":true,"registrationEnabled":false}`. Comprueba en la respuesta que `Access-Control-Allow-Origin` sea `https://neggy.dev` y que un origen distinto reciba 403.
4. Si necesitas una cuenta de prueba y aún no existe ninguna, créala desde la consola del proceso usando el servicio existente. Introduce una contraseña temporal de al menos 12 bytes mediante entrada oculta desde Bash. Esta acción escribe documentos de prueba en el contenedor existente.

   ```sh
   read -rs -p 'Contraseña temporal de la cuenta de prueba: ' trainer_test_password
   printf '\n'
   printf '%s' "$trainer_test_password" | node --input-type=module -e "import { readFileSync } from 'node:fs'; import { createCosmosStore } from './online/store.mjs'; import { createTrainerAccounts } from './online/accounts.mjs'; await createTrainerAccounts({store:createCosmosStore(),registrationEnabled:true}).register('Fase11Prueba',readFileSync(0,'utf8'));"
   unset trainer_test_password
   ```

5. Con esa cuenta, cambia la tarjeta y guarda un favorito y un equipo. Reinicia el App Service y abre la cuenta desde otro navegador. Verifica los tres datos, la revocación tras cambiar la contraseña y el borrado final de la cuenta de prueba. Mantén `TRAINER_ALLOW_REGISTRATION=false` en esta fase. La apertura pública requiere autorización posterior y una verificación real satisfactoria.

**Estado de Azure.** La consulta HTTPS desde el entorno falló con 403 del proxy antes de llegar al App Service. La identidad, los metadatos de Cosmos y la persistencia real siguen pendientes de verificación. El reinicio se probó localmente reconstruyendo el servicio y el almacén simulado a partir de sus documentos serializados.

**Pruebas de la fase 11.** Pasaron 53 de 54 pruebas de regresión, incluida una partida Online por WebSocket. En LAN, Chromium no encontró una ruta para generar la oferta WebRTC. Las pruebas focalizadas confirmaron importación y deduplicación, aislamiento, recuperación tras cortes de red, conflicto entre dispositivos, cambio de contraseña y borrado en Chromium a 390 y 1440 px con HTTP local y un almacén simulado. La última comprobación del editor pasó sus tres pruebas de flujo.
