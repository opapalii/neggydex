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

Las pruebas del almacén Cosmos pasan con las dependencias del lockfile. La prueba WebRTC supera la selección del movimiento y llega al intercambio de oferta. Chromium no obtiene candidato ICE en este entorno. La partida LAN completa queda pendiente de verificación.
