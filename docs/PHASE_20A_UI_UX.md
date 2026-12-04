# Fase 20A · Auditoría visual y plan

Base `9aed09d`. Se revisaron las ocho pantallas a 390, 768 y 1440 px, con muestras en claro y oscuro, en Chromium. Las capturas móviles se tomaron con datos de catálogo locales y sin servicios externos. La comprobación de anchura se limitó a las pantallas iniciales. Los estados de cuenta autenticada y la comprobación en dispositivos físicos quedan para la fase de validación.

## Prioridades

| Prioridad | Hallazgo | Mejora con los componentes actuales |
| --- | --- | --- |
| Alta | A 390 px, arte y acciones de portada preceden al buscador de Pokédex. La barra inferior ocupa parte del espacio donde aparecen los controles de filtro. | Dar acceso directo al buscador y mantener Pokémon del día, filtros y favoritos. Reservar espacio para la barra y el área segura al desplazar o enfocar controles. |
| Alta | En el constructor de equipos, los pasos decorativos y las acciones de guardado, importación y exportación llenan casi toda la primera pantalla móvil antes de las ranuras. | Acercar las ranuras al nombre del equipo y agrupar las acciones secundarias existentes. Mantener el acceso a Showdown y la validación. |
| Alta | El aviso de progreso se sitúa encima del botón «Jugar» de Memoria en la captura móvil. | Ajustar la posición del aviso con respecto a la navegación y evitar que tape acciones o interrumpa el foco. |
| Media | La preparación de combate reparte Ranked, modo y dificultad en bloques altos. En Calculadora, «Intercambiar lados» aparece antes del selector inicial de Pokémon. | Priorizar los pasos del recorrido en cada pantalla. Acercar formato, importación y acción de inicio en combate y situar el intercambio junto a los dos lados de la calculadora. |
| Media | Entrenador, Ranked y Amigos se enlazan mediante el panel de portada, enlaces cruzados, iconos de cabecera y una acción de cuenta. | Alinear el estado activo, la jerarquía de acceso a la cuenta y los mensajes de carga, error y vacío en las tres vistas. Conservar enlaces y avisos. |

## Orden de trabajo

1. **20B · Navegación y controles.** Ajustar cabecera, barra inferior, foco visible, botones primarios y avisos con las variables y componentes actuales de `index.html`, `assets/marea.css` y `assets/cobalt.css`.
2. **20C · Herramientas y juego.** Aplicar las prioridades a Pokédex, Equipos, Calculadora, preparación de Combate y Arcade. Conservar las rutas, los datos guardados, el importador, los modos de combate y los minijuegos.
3. **20D · Entrenador y cierre.** Llevar los patrones a Trainer League, Ranked y Amigos. Pasar una revisión comparativa de los recorridos con y sin sesión y de las vistas con datos vacíos o servicio no disponible.

La dirección visual conserva los marcos de consola, la paleta actual con acentos por sección y el pixel art de Neggydex, con inspiración general en Pokémon Añil. Reservar la tipografía pixel para títulos y elementos cortos donde siga siendo legible. Reutilizar fondos, iconos y sprites propios del proyecto.

## Validación de las siguientes entregas

- Comparar a 390, 768 y 1440 px. Comprobar claro, oscuro, teclado, foco visible, movimiento reducido y acceso a los controles con la barra inferior y los avisos presentes.
- Recorrer búsqueda y ficha Pokédex, cálculo de daño, edición e importación de equipo, combate IA y Online, Arcade, cuenta, liga, Ranked y Amigos. Cubrir la ruta LAN con su prueba existente cuando el entorno lo permita.
- Revisar que los enlaces directos, los guardados y las preferencias existentes siguen funcionando. Usar las pruebas del repositorio y capturas comparables.
