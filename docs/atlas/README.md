# Pokédex Marea

El visor recorre los resultados con las flechas y abre la ficha seleccionada. Pulsa `/` para buscar por número, nombre, región o tipo. En **Filtros** puedes combinar dos tipos, defensa ante un ataque, estadística mínima y región. Por ejemplo, busca Kanto, debilidad ×4 a Roca y velocidad mínima 100. Aparecen Scyther y Charizard. La defensa del índice solo tiene en cuenta los tipos. Las fichas permiten comparar formas.

El catálogo crea las primeras 48 tarjetas bajo demanda. Las seis estadísticas de las 1.025 formas base proceden de `@pkmn/sim`. Regenera el índice con `node scripts/build-dex-stats.mjs` al actualizar el simulador. Si falla la descarga del índice, el buscador sigue disponible y el visor permite reintentarlo.

Con Node 22 y Chromium configurado en `CHROMIUM_PATH`, ejecuta `node --test --test-concurrency=1 tests/atlas.cjs tests/catalogue.cjs`. Incluye teclado, estados sin datos, reintento, caché y comparación.

[Escritorio](marea-1366.png) · [Filtros](marea-filtros.png) · [Móvil](marea-390.png)
