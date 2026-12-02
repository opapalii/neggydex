# Neggydex v2.3 — progreso

## Fase 1 · Identidad visual — completada

- Navegación, botones compartidos y superficies de Pokédex ahora usan marcos y estados de menú RPG pixelado.
- Reutiliza el arte SVG de ruta e iconografía original existente; conserva búsqueda, filtros, temas y navegación adaptable.
- No se rediseñaron las vistas de calculadora, perfil ni arena.

## Fase 2 · Pokédex — completada

- La ficha usa un marco de dispositivo de exploración y presenta estadísticas, linaje, afinidades y movimientos en paneles separados.
- Los movimientos se leen de `pokemon/{id}` de PokéAPI, agrupados por nivel, MT, tutor y crianza; los filtros usan generación y grupo de versión/juego oficial.
- No se añadieron datos ni filtros de Pokémon Añil o de otros fangames. Los nombres de juegos se traducen para la interfaz.

## Fase 3 · Correcciones — completada

- Zoom pixel dibuja en Canvas un recorte real del sprite; cada error amplía el área hasta mostrar el sprite completo en el nivel final.
- Solo usa imágenes que permiten lectura CORS en Canvas; si no hay una fuente compatible, el reto muestra un error en vez de exponer la imagen completa.
- Los controles de layout conservan el ajuste móvil y los minijuegos existentes se ejercitan en la regresión.

## Verificación

- Pruebas focalizadas de Pokédex, recorte Canvas y navegación/responsive: **5/5 pasaron**.
- Regresión completa: **31/32 pasaron**. `tests/lan-browser.cjs` falla también al ejecutarse aisladamente porque su selector de movimientos del equipo resuelve dos elementos en modo estricto. No se modificaron el test, el multiplayer ni la arena.
- No se pudo comprobar el servicio vivo de PokéAPI desde este entorno por fallo de resolución DNS; los tests de movimientos usan fixtures oficiales controlados.

## Publicación

- PR pendiente de creación; rama `feature/pokemon-experience` basada en `main`.
