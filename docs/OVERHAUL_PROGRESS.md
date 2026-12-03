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

El procedimiento vigente para el operador está en [Verificación de persistencia en Azure](AZURE_TRAINER_CHECK.md).

**Estado de Azure.** La consulta HTTPS desde el entorno falló con 403 del proxy antes de llegar al App Service. La identidad, los metadatos de Cosmos y la persistencia real siguen pendientes de verificación. El reinicio se probó localmente reconstruyendo el servicio y el almacén simulado a partir de sus documentos serializados.

**Pruebas de la fase 11.** Pasaron 53 de 54 pruebas de regresión, incluida una partida Online por WebSocket. En LAN, Chromium no encontró una ruta para generar la oferta WebRTC. Las pruebas focalizadas confirmaron importación y deduplicación, aislamiento, recuperación tras cortes de red, conflicto entre dispositivos, cambio de contraseña y borrado en Chromium a 390 y 1440 px con HTTP local y un almacén simulado. La última comprobación del editor pasó sus tres pruebas de flujo.

## Fase 12 · Auditoría independiente de cuentas

Base de la revisión con Ponytail en `8dcd4ef`. Se siguieron las rutas HTTP hasta Cosmos y las acciones del navegador hasta cada escritura. El modelo previsto es el App Service Linux existente. Los límites de frecuencia se aplican por proceso.

| Área | Resultado de la revisión y corrección |
| --- | --- |
| Autenticación y acceso | Se verificaron scrypt con sal individual, comparación en tiempo constante, tokens de 256 bits almacenados por hash, caducidad y revocación. El servidor obtiene el propietario de la sesión para leer la tarjeta, los favoritos y los equipos. Se limitó la confianza en el indicador HTTPS al proxy de App Service y se usa el origen configurado. |
| Aislamiento en la pestaña | Dos formularios de acceso podían competir por la sesión. La importación al combate podía copiar un equipo privado al borrador de invitado. El cierre dejaba contraseñas escritas en el formulario. Se serializa la entrada, se aísla el borrador de combate y se limpian los campos al salir. |
| Cambios pendientes y conflictos | Una tarjeta antigua podía sobrescribir otra edición. Si se perdía la confirmación de una escritura y el usuario deshacía el cambio, la sincronización podía restaurarlo. Se comprueba la versión de tarjeta, se reconcilian las escrituras sin confirmar y se descartan respuestas de sesiones cerradas. El aviso de salida cubre también la tarjeta y el borrador de equipo. |
| Persistencia y coste | Un fallo de transporte después de un alta confirmada podía liberar su nombre. Ahora se consulta la cuenta antes de compensar. Si el resultado sigue siendo incierto se conserva la reserva para revisión. Se reutiliza el cliente tras errores de metadatos, se espacian sus reintentos y se comprueba el estado de las operaciones del lote. Un TTL positivo por defecto pone en riesgo datos permanentes y bloquea la apertura del almacén. Las sesiones nuevas incluyen TTL individual. |
| Registro y fuerza bruta | Continúan los límites por dirección y usuario, el tamaño máximo de petición y los tres trabajos de contraseña simultáneos. Se añadió un máximo global de 30 solicitudes de alta por 15 minutos e instancia y se acotó el coste de depurar la tabla de contadores. El registro cerrado rechaza la petición antes de procesar contraseñas. |

**Pruebas locales.** 22 de 22 pruebas de cuentas, cliente y almacén. Chromium comprobó el aislamiento del combate, la cancelación y confirmación de salida, la llegada tardía de respuestas y la recuperación tras perder una confirmación. La suite general pasó 58 de 59, incluida la partida Online por WebSocket. La partida LAN por WebRTC agotó el tiempo esperando la oferta ICE. Chromium tiene restringido el UDP directo. `npm audit --omit=dev` informó de cero vulnerabilidades conocidas.

**Bloqueo de apertura.** La persistencia real, el RBAC efectivo de la identidad del sistema, el TTL y las RU requieren la comprobación manual en Azure. Las consultas de borrado recorren particiones para localizar sesiones, y la lectura de la cuenta incluye su colección. El coste real dependerá del tamaño de los datos. El procedimiento se ensayó localmente con procesos independientes, una API HTTP y un almacén simulado. [Comandos para Cloud Shell y el App Service](AZURE_TRAINER_CHECK.md)
