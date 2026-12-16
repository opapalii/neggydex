# Isla Bruma

En **Juegos → Aventura en Isla Bruma** o `#/adventure`, elige un compañero y cruza el puente. Usa las flechas, WASD o la cruceta para andar. Con E o el botón contextual puedes hablar, rastrear la hierba y examinar el faro.

La primera misión incluye el puerto, una ruta, dos entrenadores y el faro. Debilita a una criatura salvaje antes de usar un sello. Nora repone los sellos y cura al equipo en el puerto. El diario muestra los objetivos y las hierbas disponibles.

Las seis criaturas originales usan el motor de práctica. El navegador guarda los pasos y el resultado de los encuentros en `neggydex_bruma_v1`. Si recargas durante un duelo, vuelves al último estado de exploración. El guardado es local al navegador, independiente de las cuentas, los equipos competitivos y la clasificación.

Con Node 22 y `CHROMIUM_PATH` configurado, ejecuta `node --test tests/bruma.cjs`. La prueba recorre la misión sin PokeAPI y verifica la recarga, las colisiones, las derrotas y los controles. Puedes definir `BRUMA_CAPTURE_DIR` con una carpeta existente para guardar capturas.

[Inicio](bruma-inicio.png) · [Puerto](bruma-puerto.png) · [Duelo](bruma-duelo.png) · [Faro en móvil](bruma-faro-390.png)
