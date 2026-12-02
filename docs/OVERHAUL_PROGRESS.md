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
