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

## Fase 13 · Battle Engine Overhaul

Base `3396eac`. Offline, LAN y Online comparten las reglas de Individual y Dobles. El motor calcula el orden de cambios, prioridad y velocidad, fija el desempate antes de ordenar y genera eventos por acción. El servidor Online valida y resuelve cada revisión una vez. Los clientes reproducen esos eventos a su propio ritmo en la arena Marea. El registro, los PS y los efectos siguen la misma secuencia.

| Área | Cambios |
| --- | --- |
| Sustituciones | El entrenador elige los sustitutos cuando un activo se debilita o sale por un movimiento de pivote. En Dobles se elige por posición y se reserva cada Pokémon una sola vez. Los pivotes pueden interrumpir y reanudar el turno. Rugido, Remolino, Cola Dragón y Llave Corsé fuerzan la entrada de un sustituto aleatorio cuando hay banquillo. |
| Arena | Movimientos por tipo y categoría, PP, potencia, precisión, descripción, objetivos, PS, etapas y estados. Animaciones propias con variantes para Lanzallamas, Surf, Rayo, Terremoto, Bola Sombra, Puño Hielo y Protección. Velocidad Normal, Rápida o Instantánea y movimiento reducido independiente, incluida la preferencia del sistema. Pantallas de victoria, derrota y empate. |
| IA | Tres dificultades. Evalúa daño, estados, prioridades, presión de KO, cambios defensivos, sustitutos y objetivos. Estima estadísticas a partir de la especie visible y utiliza el porcentaje de PS, los tipos y los estados públicos. |
| Multijugador | Revisión de fase separada del número de turno. Elecciones cancelables hasta la resolución. El rival recibe el porcentaje de PS y datos de Pokémon revelados, con reservas ocultas hasta su entrada. Salas privadas, búsqueda casual, desafíos, rendición y revancha. Online conserva la sala en memoria durante 30 segundos si se corta la conexión y permite retomarla desde la misma pestaña con un token aleatorio. LAN conserva las recuperaciones breves del mismo canal WebRTC. |
| Rendimiento | Medición local con Node 24, 2 000 turnos de Dobles de cuatro ataques y equipos de seis. Mediana de 0,021 ms y percentil 95 de 0,059 ms para resolver un turno y generar sus eventos. Una respuesta de ejemplo ocupa 3 587 bytes JSON e incluye 13 eventos. La medida excluye red, PokeAPI y renderizado. El servidor conserva una sola tanda de eventos y el límite de conexiones vigente. |

**Fidelidad.** Se usa la tabla de tipos, los objetos y las Megaformas existentes. Se añaden movimientos de pivote, arrastre de rivales, daño de área, clima, terrenos, Espacio Raro y un conjunto de habilidades iniciales (Intimidación, Levitación, Llovizna, Sequía, Chorro Arena y Nevada). La quemadura del 12,5 %, la parálisis con velocidad al 25 % y la tasa crítica base siguen las reglas de sexta generación del proyecto. Los terrenos seleccionados usan el multiplicador del 30 % reciente y algunas especies y movimientos son posteriores. La arena conserva su formato personalizado de equipos y movimientos.

**Pendientes.** Orden y redondeos exactos de una generación, catálogo completo de habilidades y objetos, peligros de entrada, Viento Afín, redirección, sustituto, transferencia de mejoras, movimientos con carga o recarga, potencia dinámica, efectos específicos de muchos movimientos, cambio de habilidad con Mega y mecánicas de Z, Dinamax y Teracristalización. La reconexión LAN después de perder el canal requiere una nueva partida. Online recupera el último estado en memoria dentro del plazo. Un reinicio o una revisión perdida pueden impedir recuperar el combate o el historial visual completo.

**Evaluación de Showdown.** El simulador publica su código bajo MIT. El paquete `pokemon-showdown@0.11.11` informa de 146 974 686 bytes descomprimidos. Adoptarlo añadiría datos y dependencias, además de la adaptación del protocolo, el formato personalizado y la interfaz. El cliente de Showdown emplea AGPLv3. La fase usa su distribución y claridad como referencia y conserva el acceso a sprites ya integrado. Las animaciones nuevas se implementaron sobre la arena propia. [Licencia del simulador](https://github.com/smogon/pokemon-showdown/blob/master/LICENSE) · [Licencia del cliente](https://github.com/smogon/pokemon-showdown-client/blob/master/LICENSE) · [Paquete npm](https://www.npmjs.com/package/pokemon-showdown/v/0.11.11)

**Capturas.** Partida de Dobles con panoramas de Marea y sprites Gen V de PokeAPI. Se probaron 1350 px y 390 px en ambos temas.

| Vista | Claro | Oscuro |
| --- | --- | --- |
| Escritorio | [Acciones](battle-phase13/1350-light-acciones.jpg) · [Objetivos](battle-phase13/1350-light-objetivos.jpg) · [Ataque](battle-phase13/1350-light-ataque.jpg) · [Sustitución](battle-phase13/1350-light-sustituto.jpg) | [Acciones](battle-phase13/1350-dark-acciones.jpg) · [Objetivos](battle-phase13/1350-dark-objetivos.jpg) · [Ataque](battle-phase13/1350-dark-ataque.jpg) · [Sustitución](battle-phase13/1350-dark-sustituto.jpg) |
| Móvil | [Acciones](battle-phase13/390-light-acciones.jpg) · [Objetivos](battle-phase13/390-light-objetivos.jpg) · [Sustitución](battle-phase13/390-light-sustituto.jpg) · [Victoria](battle-phase13/390-light-victoria.jpg) | [Acciones](battle-phase13/390-dark-acciones.jpg) · [Objetivos](battle-phase13/390-dark-objetivos.jpg) · [Sustitución](battle-phase13/390-dark-sustituto.jpg) · [Victoria](battle-phase13/390-dark-victoria.jpg) |

**Pruebas.** `npm test` pasó 68 de 68 pruebas. La partida LAN usó dos instancias de Firefox ESR y WebRTC real. La partida Online usó dos instancias de Chromium con HTTP y WebSocket locales, velocidades independientes y reconexión al recargar la pestaña. Offline completó Dobles con objetivo manual, un cambio obligatorio y una victoria. La regresión incluye cuentas, favoritos, equipos de entrenador y las protecciones de la fase 12. Las pruebas usan datos de control y un almacén simulado.

**Compatibilidad operativa.** La API de entrenador y los archivos de cuentas, biblioteca y almacén conservan las protecciones de la fase 12. Se probó el servidor por HTTP y WebSocket locales, con datos de control. El protocolo de esta fase requiere cliente y servidor de la misma versión. Azure App Service F1, Cosmos DB y el registro público conservan su configuración previa. La partida Online no se desplegó ni se probó en Azure.

## Fase 14 · Competitive Update

**Motor.** Los formatos competitivos usan `@pkmn/sim@0.11.0`, una extracción versionada del simulador MIT de Pokémon Showdown. El adaptador comparte los formatos, el validador y la resolución entre Offline, LAN y Online. Transforma los eventos por jugador a la presentación Marea y conserva las solicitudes privadas de Showdown en el lado autorizado. Online resuelve en servidor. El combate libre conserva el motor de la fase 13 y no descarga el paquete. El simulador completo de servidor pesaba 147 MB descomprimido en la revisión anterior. La extracción utilizada pesa aproximadamente 46 MB instalada, emplea dependencias JavaScript y se carga solo al entrar en competitivo o abrir las herramientas de equipos. `npm run build:sim` genera el módulo estático para navegador. [Simulador](https://www.npmjs.com/package/@pkmn/sim/v/0.11.0) · [Licencias](../assets/showdown-license.txt)

| Área | Cambios |
| --- | --- |
| Formatos | Individual 6v6 OU de Scarlet/Violet y USUM, Individual 3v3 BSS Reg. I, Dobles 6v6 DUO, VGC 4v4 Regulación G e I de Scarlet/Violet y combate libre Individual o Dobles. VGC permite revisar el equipo, seleccionar cuatro y ordenar las dos salidas. Las regulaciones del simulador ajustan al nivel 50 y validan especies, formas, objetos y el límite de restringidos. |
| Mecánicas | Showdown resuelve las cuatro trampas de entrada, control de velocidad, redirección, prioridad, protecciones, Sustituto, bloqueos de movimiento, pivotes, clima, terrenos, inmunidades, absorciones, multigolpe, daño de área y final de turno. Utiliza el catálogo de habilidades y objetos del formato. Los controles de Mega, Tera y movimientos Z aparecen cuando lo permite la solicitud del simulador. |
| Equipos | El Team Builder valida, importa y exporta texto Showdown. Conserva los movimientos y los campos competitivos de cada plaza en el borrador existente. Presenta errores de legalidad y permite corregir el texto y reimportarlo. Guarda mediante el sistema de equipos existente, dentro del límite de 4 KiB por equipo. |
| Arena e IA | Superficies pixeladas, sombras, HUD compacto, contraste, objetivos seleccionables en el escenario y registro con colores por suceso. El panel de combate muestra habilidades, objetos y movimientos revelados. La IA elige desde sus solicitudes privadas y la información pública del rival. La dificultad alta pondera daño, prioridad, apoyo, redirección, velocidad, cambios y selección previa. |
| Conexión | Se conserva la recuperación de Online durante el plazo de la sala. El último tablero y la solicitud propia permiten continuar tras recargar. Los clientes mantienen su velocidad y preferencias de movimiento. LAN usa el mismo adaptador desde el navegador anfitrión. |

La fuente de las restricciones es el conjunto histórico de formatos incluido en la versión fijada de Showdown. Se comprobó que la Regulación G acepta un restringido y la I acepta dos. Todas las opciones VGC de esta fase corresponden a Scarlet/Violet. [Regulación G](https://www.pokemon.com/uk/pokemon-news/pokemon-scarlet-and-pokemon-violet-ranked-battles-season-19-june-2024) · [Regulación I](https://mcdn.pokemon.com/pokemon-prod/raw/upload/v1/live/static-assets/content-assets/cms2/pdf/play-pokemon/rules/play-pokemon-vgc-tournament-handbook-en.pdf#page=6)

**Rendimiento local.** Node 24, 80 partidas reproducibles y 1 217 revisiones de VGC. Mediana de 1,36 ms y p95 de 7,45 ms para resolver una revisión y proyectar sus eventos. El p95 de la vista serializada de un jugador fue 4 632 bytes. El RSS del proceso de prueba pasó de 29,6 MiB a 171,8 MiB con dos partidas VGC activas. La carga inicial del simulador tardó 0,97 s. El módulo estático mide 6,62 MB sin comprimir y 1,05 MB con gzip. La prueba excluye red, renderizado y latencia del App Service. El límite actual de cinco conexiones sigue aplicándose. La prueba local deja margen frente a la cuota de memoria F1. La cuota de CPU y la memoria efectivas en producción requieren medición en Azure. [Cuotas de App Service](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/azure-subscription-service-limits#app-service-limits)

**Pruebas.** La suite completa pasó 81/81 pruebas, incluidas las 68 de la fase 13 y las de cuentas y seguridad. VGC se comprobó Offline, con dos Firefox vía WebRTC y con dos Chromium vía WebSocket, incluida la recarga de la pestaña en Online. Los casos con semilla fija comparan el adaptador con el simulador directo y cubren trampas, bloqueo de ataques de área, pivotes, Mega, Z, Tera y las diferencias entre G e I. Las 10 pruebas del motor competitivo también pasaron en Node 22 con el paquete de producción instalado mediante `npm ci --omit=dev`.

**Capturas.** Selección de cuatro Pokémon y arena de VGC en escritorio y móvil.

| Vista | Claro | Oscuro |
| --- | --- | --- |
| Escritorio | [Selección](competitive-phase14/1350-light-vgc.jpg) · [Arena](competitive-phase14/1350-light-arena.jpg) | [Selección](competitive-phase14/1350-dark-vgc.jpg) · [Arena](competitive-phase14/1350-dark-arena.jpg) |
| Móvil | [Selección](competitive-phase14/390-light-vgc.jpg) · [Arena](competitive-phase14/390-light-arena.jpg) | [Selección](competitive-phase14/390-dark-vgc.jpg) · [Arena](competitive-phase14/390-dark-arena.jpg) |

**Pendientes.** La práctica VGC no incluye hojas abiertas completas, reloj de torneo ni series al mejor de tres. Las partidas de práctica tienen un límite de 120 turnos. Hay sucesos poco frecuentes del protocolo que aún carecen de animación o texto propio. El clima y el terreno muestran el tiempo transcurrido cuando la duración depende de información privada. La pérdida del canal LAN sigue requiriendo otra sesión. Online conserva la partida en memoria y no la recupera tras un reinicio. El combate libre mantiene los límites del motor de la fase 13. Azure y Cosmos en producción quedan fuera de esta verificación.

## Fase 16.1 · Perfil de entrenador

Tres [prototipos navegables](../prototipos/entrenador/index.html) con 40 avatares de Showdown y datos de muestra. La integración con cuentas, el branding global y la limpieza visual quedan pendientes de la elección artística. [Capturas, comprobaciones, créditos y alcance de las fases siguientes](trainer-phase16/README.md).

### 16A · Punto de recuperación

Trainer League aprobado y recuperado en el commit local 2f81884 de feature/trainer-profile-overhaul. Incluye la tarjeta de cuenta, editor, galería ampliada, arte local, exportación PNG, validación del servidor, aviso legal y logo del .ico. Hay capturas del perfil con datos de prueba en [tres anchuras y dos temas](trainer-league/). El perfil conserva la autenticación existente. [Opciones para conservar la sesión y alcance de las pruebas](trainer-league/README.md).

La última corrida conjunta tuvo 84 casos, 82 aprobados, un timeout en la victoria de WebRTC y un caso VGC LAN omitido por configuración de Firefox. La repetición aislada de ambos casos pasó, con Firefox explícito para VGC. Conviene volver a vigilar ese timeout en 16I. Las capturas son de una cuenta de prueba local.

### 16B · Elección global pendiente

Consultado con el comando local de listado el catálogo de Hallmark 2.0.0 (50 temas). Selección sugerida: Cobalt para la carcasa de consola y la navegación, Sport para la Liga, Arcade para los minijuegos, Furrow para las rutas, Blueprint para el constructor y Almanac para la Pokédex. El usuario elegirá base, acentos e intensidad antes de 16C. Mantener el logo del .ico, el pixel art auténtico y Trainer League.

Las seis guías solicitadas están accesibles. Hallmark ofrece operaciones separadas para listar, generar, descargar y activar hooks; para esta selección se ejecutó únicamente el listado. El lanzador Windows de Impeccable contempla descargar y verificar un motor mediante SHA-256. Se consultó su guía local. Se conservaron los procesos Playwright existentes. Las nueve librerías gráficas figuran en el manifiesto del directorio personal; Puppeteer Core y Lighthouse están instalados globalmente. Antes de incorporar una dependencia comprobar paquete oficial, licencia, peso y compatibilidad en el punto de uso.

**Decisión posterior.** Se aprobó Cobalt como identidad común, con Furrow para navegación, Sport para la Liga y el combate, Arcade para minijuegos, Blueprint para equipos y calculadora, y Almanac para la Pokédex. La intensidad media quedó como valor inicial. Los resultados de la implementación figuran a continuación.

### 16C–16I · Consola Cobalt

| Subfase | Cambio en la rama |
| --- | --- |
| 16C · Navegación | Carcasa Cobalt, selección de ruta Furrow y acentos por sección. Intensidades baja, media y alta con media inicial. |
| 16D · Combate y audio | El motor conserva la autoridad. La presentación utiliza los eventos de combate, efectos elementales, GSAP bajo demanda y audio sintetizado con volúmenes independientes. |
| 16E · Chat | Canal privado de partida en WebRTC y WebSocket. El anfitrión o servidor identifica al emisor. Validación de sala, partida, longitud y frecuencia. Panel plegable, contador, silencio y bloqueo locales. |
| 16F · Equipos | Ordenación con SortableJS y flechas, selector de seis puestos y edición de objeto, habilidad, naturaleza, EV e IV. La validación competitiva y la importación/exportación siguen usando Showdown. |
| 16G · Arcade | Modo experto, ajustes de intentos y exposición, selección de especies recientes, puntos y rachas. Se mantienen los récords locales anteriores. |
| 16H · Integración | Acceso a fichas desde favoritos y equipo destacado del perfil y desde la calculadora. Los resultados distinguen los giros de daño suficientes para debilitar al defensor. |
| 16I · Verificación | Revisión de ambos temas, contraste, teclado, caché de módulos, regresión multijugador y auditoría local. |

**Comparación visual.** Seis secciones, dos temas y tres anchuras, con la misma muestra de especies y el movimiento reducido. Las capturas usan datos locales y la vista de perfil de invitado. El guion bloquea las peticiones externas, por lo que algunas imágenes remotas no aparecen en estas láminas.

| Anchura | Inicio (77c6935) | Resultado |
| --- | --- | --- |
| 390 px | [Antes](experience-16/77c6935-390.jpg) | [Después](experience-16/actual-390.jpg) |
| 768 px | [Antes](experience-16/77c6935-768.jpg) | [Después](experience-16/actual-768.jpg) |
| 1440 px | [Antes](experience-16/77c6935-1440.jpg) | [Después](experience-16/actual-1440.jpg) |

**Correcciones de la revisión.** Se ajustó el contraste de la arena, los controles de dificultad y los enlaces en modo claro. Una prueba con un módulo antiguo en caché detectó versiones distintas en el cliente PvP y su grafo de dependencias. Se sincronizaron las URL de los módulos del combate en v6. Las pruebas nuevas comprueban el límite total de EV, la identidad y el aislamiento de sala del chat y la entrega con Enter entre dos navegadores.

**Resultado de las pruebas.** 84/84 en la suite completa, sin omisiones, incluidos Offline, LAN con Firefox y Online con Chromium. Después de endurecer la lectura de EV e IV de borradores se repitieron los tres casos de edición, cálculo y persistencia, todos aprobados. En las 72 capturas comparativas no se registraron excepciones de página ni desbordamientos horizontales.

**Medición local.** Lighthouse 13.7.0 con Puppeteer Core, portada móvil, caché vacía, servidor estático local y peticiones externas bloqueadas. Tras ajustar el contraste del panel legal, accesibilidad 100/100, rendimiento 53/100, LCP 17,4 s y CLS 0. La primera carga continúa siendo el punto débil en esta simulación. La medición excluye CDN, compresión de producción, disponibilidad de sprites remotos y latencia real del servicio. Los cambios se conservan exclusivamente en la rama de trabajo.

## Fase 17 · Progresión y recompensas

Punto de partida 2e96f5c en feature/trainer-profile-overhaul. Se recuperó el pasaporte previsto por Trainer League y el título exclusivo del fundador. La barra usa una curva acumulada de 50 × (nivel − 1)² EXP. La EXP personal se concede una vez por especie, marca de Arcade, modalidad de práctica e hito aplicable. La EXP competitiva cuenta el primer combate y la primera victoria por rival distinto. El contador de combates verificados incluye las revanchas válidas.

| Subfase | Resultado |
| --- | --- |
| 17A | Estado versionado por ETag en el documento de estadísticas de la partición de cuenta. |
| 17B | EXP, nivel y contadores personales. Tickets Online de un solo uso con 45 segundos de vigencia. |
| 17C | Catálogo de títulos y medallas con rareza, requisito, avance y fecha de obtención. |
| 17D | Marco, diseño de tarjeta, insignia, fondo, variante de presentación y efecto de victoria equipables. |
| 17E | Pasaporte en Trainer League y progreso desde Pokédex, constructor, Arcade y combate. |
| 17F | Hoja Sport con carcasa Cobalt. Aviso de desbloqueo con audio existente y GSAP bajo demanda para intensidad alta. |
| 17G | Verificación de permisos, idempotencia, persistencia, combate real y comprobación visual local. |

La actividad personal se registra desde el navegador y se identifica como local aun cuando se sincroniza con la cuenta. Las recompensas competitivas proceden del motor Online. Se requieren dos cuentas activas distintas y un combate competitivo resuelto tras al menos tres turnos. Las rendiciones y desconexiones quedan fuera de ese cómputo. El resultado y su recibo se guardan en la misma transacción por cuenta. Los invitados tienen un pasaporte separado en el navegador. Los equipos y favoritos utilizan sus rutas actuales.

Para habilitar DEV en un entorno autorizado, configurar TRAINER_FOUNDER_ID con el identificador de cuenta Cosmos ya existente. Los tickets viajan por el WebSocket existente sin exponer el token Bearer. Las compuertas actuales de API y registro siguen aplicándose. La prueba de Cosmos usa un almacén transaccional en memoria. Una caída del servidor entre el fin del combate y el guardado puede perder el resultado de progresión. No se contrató infraestructura adicional.

Regresión local con almacenamiento de prueba: 86 casos aprobados, incluidos dos casos nuevos de progreso, permisos y concesión por WebSocket. Se comprobó el pasaporte de invitado y de cuenta con Chromium a 390 y 1440 px, en claro y oscuro, y la persistencia del título local al recargar. La prueba visual de DEV usa una cuenta simulada. Hallmark detectó reglas heredadas en la hoja Trainer League, entre ellas el degradado cian y violeta del título DEV que forma parte de la dirección aprobada. Se reutilizaron Web Audio, GSAP y CSS sin añadir dependencias.

### 17H · Recuperación de recompensas competitivas

El servidor guarda un resultado compacto en la partición progression-results del contenedor existente antes de enviar el estado final a los jugadores. El registro contiene el ID de partida, los dos identificadores de cuenta comprobados, el resultado del simulador y su fecha. Los fallos de guardado se reintentan mientras el proceso sigue vivo.

El servidor recupera resultados pendientes al arrancar y tras guardar uno nuevo. Procesa lotes de hasta 20 y aplica espera progresiva ante fallos. Cada cuenta recibe su actualización y recibo de partido dentro de una transacción de su propia partición. El resultado compartido se retira cuando ambas entregas terminan. Una cuenta eliminada se omite para poder entregar la recompensa al rival. Si el primer jugador ya había cobrado, su recibo hace idempotente la recuperación. Una cuenta antigua sin documento stats lo crea en la primera actualización. Los campos de resultados competitivos se rechazan en las escrituras HTTP del cliente y DEV requiere TRAINER_FOUNDER_ID, incluso con un título guardado previamente.

Cosmos ofrece transacciones dentro de una partición lógica. La entrega a dos cuentas usa dos transacciones y un registro recuperable porque sus particiones son distintas. No se crean recursos, se ajustan cuotas ni se requiere Always On. El coste adicional normal es una escritura y un borrado del registro de partida, más la consulta acotada para entregarlo. [Transacciones Cosmos](https://learn.microsoft.com/en-us/azure/cosmos-db/transactional-batch) · [Cuota gratuita](https://learn.microsoft.com/en-us/azure/cosmos-db/free-tier)

Si el proceso termina antes de guardar el resultado, el combate sigue siendo volátil y el servidor aún no habrá confirmado su final. Recuperar una partida en ese punto requeriría persistir también las entradas o el estado del simulador durante el combate. Los resultados confirmados pueden recuperarse al volver a arrancar la aplicación.

#### Comprobación en Cosmos DB real

Para el cierre de 17H y Ranked, usa el procedimiento combinado con comprobación explícita de limpieza. [Validación aislada de Cosmos DB](AZURE_RANKED_CHECK.md)

Usar un contenedor existente de prueba con clave /pk y permisos de datos para lectura, creación, consulta, batch y borrado. Usar COSMOS_ENDPOINT, COSMOS_DATABASE y COSMOS_CONTAINER del entorno de prueba. En un entorno con identidad administrada, omitir --azure-cli. En una estación de trabajo con Azure CLI, usar una cuenta que ya tenga permisos de datos sobre el contenedor. Los comandos generan documentos temporales aislados con el identificador de ejecución y no crean recursos de Azure.

```powershell
az login
$run = '17h-' + [guid]::NewGuid().ToString('N')
node scripts/check-cosmos-progression.mjs seed $run --confirm-fixtures --azure-cli
node scripts/check-cosmos-progression.mjs recover $run --confirm-fixtures --azure-cli
node scripts/check-cosmos-progression.mjs cleanup $run --confirm-fixtures --azure-cli
```

Seed guarda un resultado y entrega solo al primer jugador. Recover abre una conexión nueva, completa la entrega y repite el resultado en paralelo. Comprueba los recibos y contadores de ambos jugadores. Cleanup elimina únicamente los documentos del identificador de prueba, incluso si un paso anterior falla. La prueba con Cosmos real queda preparada y requiere un entorno con credenciales y permisos ya configurados.
Regresión local: 87 pruebas aprobadas. Se repitieron los casos de permisos, recuperación tras reinicio y confirmación de partida con la escritura del resultado pausada.

## Reanudación en Codex Cloud al cerrar 17H

La rama `feature/trainer-profile-overhaul` de `opapalii/neggydex` conserva `e85db69` como mínimo para recuperar 17H. La PR #29 reunió las fases 16 y 17 y se integró en `main`. [PR #29](https://github.com/opapalii/neggydex/pull/29)

- El repositorio incluye el código, el lockfile, las librerías gráficas incorporadas, el simulador, el favicon, los prototipos, las capturas comparativas y el guion para validar Cosmos. El seguimiento recoge las decisiones aplicadas, incluidas las que se tomaron después de los prototipos.
- Para repetir la suite en Linux, usar Node.js 22 o superior y ejecutar `npm ci`. Con los navegadores instalados, indicar sus binarios mediante `CHROMIUM_PATH` y `FIREFOX_PATH` y ejecutar `npm test`. La prueba competitiva LAN se omite si falta `FIREFOX_PATH`. La suite local usa datos de prueba y funciona sin credenciales de Azure.
- La fase 16 está cerrada y la optimización adicional de carga móvil se aplazó. La comprobación pendiente es la prueba de 17H con Cosmos DB real. El entorno de prueba necesita su propia configuración y permisos de datos. Para comprobar el título exclusivo con una cuenta real también se necesita el identificador de fundador en `TRAINER_FOUNDER_ID`.

## Fase 18 · Ranked & Competitive Update

Base `5aea06f` de `feature/trainer-profile-overhaul`, sucesor de `e85db69` y revisión final de la PR #29. El trabajo continúa en `feature/ranked-update`, con la rama del perfil como base de la nueva PR.

### 18A · Arquitectura

Ranked reutiliza la sesión Online, los tickets de entrenador, el validador Showdown y el contenedor `/pk`. El calendario (`RANKED_SEASONS`, JSON, fechas UTC) selecciona un formato existente por escalera. Los valores iniciales son Individual OU (SV) y VGC Regulación I (SV). Sin calendario configurado, la cola Ranked queda cerrada. La configuración de cuentas y los límites de WebSocket aplican también a Ranked.

Cada temporada usa una partición lógica para confirmar en una sola transacción el resultado, ambas puntuaciones y el control por pareja. Las salas y la cola viven en la memoria del proceso, como en Online. Un reinicio antes de confirmar el resultado anula la partida. Los resultados confirmados pueden consultarse tras reiniciar. Este diseño usa el contenedor y el proceso existentes.

### 18B · Clasificación

Cada escalera comienza en 1.000 ELO y usa K=32, con empate puntuado como media victoria. Bronce, Plata, Oro y Cobalto tienen tres divisiones. Maestro empieza en 2.000. La clasificación general usa la media de Individual y VGC, con 1.000 para la escalera aún sin jugar. La API autenticada devuelve hasta 30 puestos, la puntuación actual y máxima de la cuenta y su historial en páginas de 20 partidas. El historial identifica a los rivales por su distintivo de entrenador.

### 18C · Matchmaking

El WebSocket existente acepta una cola Ranked autenticada por formato. El servidor valida el equipo antes de emparejar, busca el rival elegible más cercano y amplía la diferencia permitida de ±100 a ±400 ELO conforme esperan ambos jugadores. La búsqueda caduca a los cinco minutos. El equipo y el formato quedan fijados al emparejar y el servidor inicia el combate con Showdown. La sala Ranked concede 30 segundos para reconectar, permite rendirse y cierra al salir sin ofrecer revancha directa. Se mantiene el límite de conexiones vigente.

### 18D · Temporadas y pasaporte

El calendario conserva las temporadas cerradas para consultar resultados y clasificaciones. La cola solo empareja en la temporada activa. Cada sala conserva la temporada en la que se abrió. Al vencer el plazo UTC se cierran las partidas pendientes de resolución sin ELO. Los resultados resueltos antes del corte pueden terminar de guardarse después. Las recompensas del pasaporte se conceden al consultar una temporada cerrada y reclamarlas con la cuenta. El servidor toma el pico de la mejor escalera jugada, con medallas y títulos acumulativos desde Bronce y cinco cosméticos equipables.

Ejemplo de `RANKED_SEASONS` en un entorno autorizado, con un identificador permanente por temporada y fechas UTC:

```json
[{"id":"s01","name":"Circuito Cobalto","startsAt":"2027-01-01T00:00:00Z","endsAt":"2027-04-01T00:00:00Z","formats":{"individual":"gen9ou","vgc":"gen9vgc2025regi"}}]
```

El calendario admite hasta 24 entradas. Conservar las temporadas cerradas en la configuración permite consultar su archivo y reclamar sus premios. Los identificadores y los formatos de una temporada que ya ha empezado deben mantenerse estables. El calendario de ejemplo no activa Ranked en ningún entorno.

### 18E · Interfaz Ranked

Trainer League y la Arena enlazan a `#/ranked`. La pantalla Sport sobre Cobalt muestra el calendario, las dos escaleras, la clasificación general y el historial de la cuenta. Las insignias geométricas originales distinguen los cinco rangos. La pantalla inicia la preparación de Ranked en la Arena, reutiliza la importación de equipos y muestra el estado de búsqueda. El marcador de la partida muestra el cambio de ELO y el ascenso confirmado por el servidor, con animación condicionada a la preferencia de movimiento.

### 18F · Seguridad y recuperación

El cliente solo solicita acciones. La sala Ranked fija de antemano cuentas, formato y equipo. El servidor calcula el ELO y guarda de forma atómica el resultado, las puntuaciones y el contador de cruces. Crear el resultado con el ID de partida y condicionar las actualizaciones al ETag evita dobles cobros después de una respuesta perdida, una carrera de escritura o un reinicio. El estado final se publica tras la confirmación. Las escrituras pendientes se reintentan con espera progresiva mientras vive el proceso. Un resultado puntuable usa hasta cinco operaciones en el lote del contenedor existente cuando incluye una entrega de progresión. La aplicación conserva el cupo actual y necesita un calendario explícito para abrir la cola. Las RU reales de Ranked quedan pendientes de medición.

Cada pareja puede puntuar dos veces por escalera en 24 horas. En una salida unilateral antes de resolver tres turnos, solo el jugador que abandona pierde ELO. La segunda cuenta no gana puntuación por esa salida. Las dos conexiones de una misma cuenta no pueden emparejarse. La búsqueda y las salas se acotan al cupo existente. Una sala anulada por cierre del proceso, fallo detectado del servidor o pérdida de ambos clientes no aplica ELO. El registro público sigue con su compuerta previa. Al borrar una cuenta se retira su alias de las clasificaciones y se conservan los resultados históricos con identificadores de partida y distintivos opacos.

### 18G · Verificación

Las pruebas nuevas cubren ELO y divisiones, configuración y archivo de temporadas, paginación, límites por pareja y cuenta, premios y borrado de alias. También simulan conflictos, pérdidas de respuesta y reinicios con documentos serializados. Dos clientes WebSocket jugaron Individual hasta el resultado. VGC se comprobó con selección de equipo, reconexión y desconexión prolongada. La búsqueda ampliada, la rendición y la anulación sin penalización se comprobaron por WebSocket.

Dos navegadores Chromium recorrieron el inicio de sesión, la importación de equipos, la cola y un combate real hasta ver el ascenso. Ambos pudieron consultar su resultado después de salir de la sala. La pantalla se revisó en claro y oscuro, sin desbordamientos a 390 y 1440 px. Las capturas muestran cuentas y resultados de prueba.

| Vista | Claro | Oscuro |
| --- | --- | --- |
| Escritorio | [1440 px](ranked-18/1440-light.jpg) | [1440 px](ranked-18/1440-dark.jpg) |
| Móvil | [390 px](ranked-18/390-light.jpg) | [390 px](ranked-18/390-dark.jpg) |

[Marcador de ascenso](ranked-18/ascenso.jpg). Para repetir la captura, ejecutar `RANKED_CAPTURE_DIR=docs/ranked-18 CHROMIUM_PATH=/usr/bin/chromium node --test tests/ranked-browser.cjs`.

La prueba LAN personalizada tampoco produce una oferta ICE en Chromium sobre la base `5aea06f` en este entorno. Firefox ESR abrió, pero Playwright agotó el tiempo al conectarse al agente del navegador. La verificación LAN personalizada y VGC por WebRTC requieren un entorno con un navegador compatible y acceso ICE. Cosmos DB real sigue pendiente de la validación del operador.

Pasaron las diez pruebas de Ranked y la prueba de caché del grafo PvP, cuyas URL se sincronizaron en v8. La política de Chromium bloquea `file://`. Las mismas comprobaciones del prototipo de entrenador pasaron por HTTP local con las peticiones externas bloqueadas.

### Revisión de cierre de 17H y Ranked

**Ramas.** `main` (`710004f`) y `feature/trainer-profile-overhaul` (`590a3d9`) tienen el mismo árbol Git. Los tres commits de `main` ausentes de `feature/ranked-update` (`5bab11b`, `590a3d9` y `710004f`) son commits de integración. El ancestro común con `main` es `b4e8301` (18A). La diferencia de archivos corresponde a Ranked y su integración con Trainer League. La PR #32 conserva la rama del perfil como base.

**Resultados y progresión.** Ranked persiste el resultado, los ETag de las puntuaciones, el control por pareja y, cuando corresponde, la entrega de progresión en un solo lote de temporada. Una partida resuelta por el simulador con al menos tres turnos y ambas puntuaciones válidas se entrega por 17H. Rendiciones, desconexiones, partidas anuladas y cruces fuera del límite quedan fuera de ese cómputo. El reinicio recupera las entregas pendientes de Ranked incluso si el calendario está ausente o es inválido. Ambas modalidades usan `progress-match:<id>` en la partición de cuenta, con el recibo y los contadores en la misma transacción. Para optar a cosméticos Ranked se requiere una partida puntuable resuelta por el simulador en esa escalera. Los cosméticos del pico de temporada se conceden por identificador de logro, aunque se reclamen en paralelo o en temporadas sucesivas.

**Acceso y temporada.** Showdown valida el equipo al entrar en cola y el servidor comprueba de nuevo las dos sesiones al asignar la sala. El ELO procede del motor y respeta dos cruces puntuables por pareja, escalera y ventana de 24 horas. El cierre UTC anula los combates aún sin resolver. Un calendario inválido cierra la cola y mantiene el arranque de cuentas y Online. El borrado de cuenta busca también sus alias en clasificaciones de temporadas retiradas del calendario. La consulta tiene el identificador de la cuenta como filtro. [Calendario de ejemplo y pruebas de límites UTC](examples/ranked-seasons.json)

**Cosmos y publicación.** Cloud carece de credenciales o identidad de Azure autorizadas para esta validación. El procedimiento pasó con almacenamiento simulado, incluida la relectura, la escritura rechazada por ETag, la recuperación, la doble entrega del mismo ID y la comprobación de limpieza. La prueba real, los permisos de la identidad administrada y la comprobación de RU y 429 siguen pendientes. [Procedimiento local de prueba y criterios de publicación](AZURE_RANKED_CHECK.md)

**Regresión de cierre.** `CHROMIUM_PATH=/usr/bin/chromium npm test` ejecutó 104 casos con 101 aprobados, dos fallidos por restricciones del entorno y uno omitido. El LAN personalizado se detuvo al no obtener una oferta ICE. VGC LAN quedó omitido tras agotar el tiempo de conexión de Playwright con Firefox ESR en la comprobación aislada. El prototipo de entrenador pasó el mismo recorrido por HTTP local con peticiones externas bloqueadas después del rechazo de `file://`. Las 20 pruebas focalizadas de Ranked y del adaptador de Cosmos también pasaron en Node.js 22.

## Fase 19 · Friends & Social Update

Base `d1f2c8a` de `feature/ranked-update`. La sección Amigos se abre desde Trainer League en `#/social`. Las cuentas existentes pueden usarla sin migración. Activar el código o enviar una solicitud crea la ficha social con el perfil privado y la presencia oculta.

- **Amistades.** Las solicitudes, cancelaciones, rechazos, amistades y bloqueos se guardan en la partición `trainer-social` del contenedor Cosmos existente. Cada lote actualiza las dos fichas con ETag, de modo que no quedan relaciones a medias. El borrado de cuenta retira su ficha pública y sus vínculos; una marca conserva el bloqueo de escrituras tardías. Las fichas sociales usan códigos derivados del identificador de cuenta. Las respuestas no devuelven el identificador de cuenta, las credenciales ni datos del pasaporte.
- **Presencia e invitaciones.** Los amigos mutuos pueden ver si el otro tiene una sesión Online verificada, cuando este comparte su presencia. La lista se actualiza al entrar, manualmente y cada 30 segundos mientras está visible. Los desafíos entre amigos se validan al enviar y aceptar. El WebSocket y la sala de batalla son los mismos que usa Online. Cada cuenta puede iniciar una invitación de amigos cada 30 segundos y estas caducan al minuto. El bloqueo retira la amistad, las solicitudes y los desafíos pendientes, e impide nuevos emparejamientos Online y el chat de combate entre esas cuentas autenticadas. Los invitados siguen sujetos a las reglas de las salas y del propio combate.
- **Perfil y privacidad.** El enlace `#/social/<código>` muestra el alias, el Pokémon y la paleta elegidos, solo después de publicar el perfil. Cualquier visitante con el enlace puede consultar una ficha publicada. Entre cuentas autenticadas se aplican los bloqueos en ambas direcciones. Despublicar la ficha cierra su lectura. Hay controles independientes para solicitudes por código, presencia y desafíos directos.
- **Abuso.** Cada código admite una solicitud del mismo remitente en 24 horas, con hasta diez envíos diarios por cuenta. Las solicitudes caducan en siete días. El máximo es de diez enviadas pendientes, veinte recibidas, treinta amistades y cincuenta bloqueos. Los intentos repetidos y los fallos de respuesta conservan un estado consistente. La API y el WebSocket reutilizan sus límites de tráfico y autenticación.

La interfaz combina el panel de resultados Sport con la carcasa Cobalt. La conversación se conserva en las salas de combate. Se reutilizan las cuentas, el almacén y el cupo de conexiones existentes. La comprobación de Cosmos DB real y la regresión WebRTC LAN de las fases anteriores quedan aplazadas según lo acordado.

**Verificación.** Pasaron las seis pruebas nuevas, incluido un recorrido de dos navegadores Chromium a 390 y 1440 px, en claro y oscuro. El recorrido cubrió la solicitud, la aceptación, la presencia, el enlace público con la Pokédex externa inaccesible, su retirada y el acceso a la sala Online mediante invitación. Las pruebas de servidor cubrieron salida de datos, caducidad, límites persistentes, carreras, borrado, bloqueos en Ranked y recuperación ante una confirmación perdida. Las 21 pruebas focalizadas de Social y Ranked pasaron también en Node.js 22.

La corrida de regresión tuvo 105 aprobadas, dos tiempos de espera y VGC LAN omitido. El caso de exportar la tarjeta pasó al repetirlo por separado. El reintento de evolución reprodujo el fallo en `d1f2c8a`; se estabilizó la prueba esperando los datos de la ficha antes de cambiar de pestaña. Las tres pruebas de ese archivo pasaron después. La comprobación del prototipo de entrenador pasó por HTTP local con las peticiones externas bloqueadas. En total se verificaron 108 casos entre la corrida y las repeticiones. Las dos partidas WebRTC LAN y Cosmos DB real siguen aplazados.

### Preparación de publicación

Amigos tiene un acceso permanente en la cabecera y enlaces cruzados con Ranked. El contador y los avisos accesibles muestran las solicitudes recibidas y las invitaciones Online también fuera de Amigos. Las solicitudes se consultan cada 30 segundos con la pestaña visible y al volver a ella. Las invitaciones usan el WebSocket existente. El perfil compartido recupera su enlace al cerrar una ficha de la Pokédex.

Ranked comprueba de nuevo la sesión al reconectar y los bloqueos al asignar la sala. Una salida de sala conserva la anulación cuando ya se detectó una caída del servidor. El servidor omite los desafíos vencidos del directorio y verifica la unicidad del alias al terminar la autenticación.

Pasaron 27 casos focalizados de Ranked, Social, caché PvP y cabecera, incluido el recorrido de notificaciones entre dos navegadores y la recuperación simulada con limpieza de cinco particiones. La PR #33 apunta a la rama de la #32 y debe integrarse primero. Cosmos real y los dos casos WebRTC LAN siguen pendientes. [Procedimiento conjunto y orden de publicación](AZURE_RANKED_CHECK.md)
