# Fase 16.1 · Estudio del perfil

[Abrir los tres prototipos](../../prototipos/entrenador/index.html). La cabecera permite cambiar de propuesta y de tema. Se pueden abrir directamente desde el disco, sin cuenta ni conexión. Los cambios se conservan al cambiar de propuesta y se reinician al recargar.

| Propuesta | Interacción | Escritorio | Móvil |
|---|---|---|---|
| Trainer Hub | Cambiar el Pokémon compañero, situar el grupo y ajustar ambas escalas | [1440 px](hub-1440.png) | [390 px](hub-390.png) |
| Trainer Passport | Abrir los visados insulares y pasar de sello | [1440 px](passport-1440.png) | [390 px](passport-390.png) |
| Trainer League | Girar la tarjeta y consultar la alineación | [1440 px](league-1440.png) | [390 px](league-390.png) |

## Entrenadores y créditos

Los 40 PNG de 80 × 80 se sirven localmente, conservan su transparencia y mantienen los nombres de archivo del catálogo de Showdown. Cada ficha identifica a su artista. El catálogo local relaciona cada archivo con su autor, personaje, clase, región y generación de la edición representada. Los filtros incluyen reediciones como Let's Go y Rubí Omega/Zafiro Alfa. [Catálogo local](../../prototipos/entrenador/avatares.js) · [Catálogo de Showdown](https://play.pokemonshowdown.com/sprites/trainers/).

- **Brumirage** firma las 30 variantes de Kanto, Hoenn, Kalos, Galar, Hisui y Paldea incluidas. Su taller identifica las series de libre uso. Pujolly y Altthiel colaboraron en los retoques del proyecto de Galar. [Condiciones del artista](https://www.smogon.com/forums/threads/3660693/) · [Créditos de la colaboración](https://www.smogon.com/forums/threads/3667618/).
- **Beliot419** firma los diez sprites de Sol y Luna. Su publicación permite utilizarlos con atribución. [Condiciones del artista](https://www.deviantart.com/beliot419/art/Pokemon-Sun-Moon-trainers-sprites-ongoing-652423698).
- Los PNG conservan su dibujo original. Showdown exige dar crédito y obtener permiso para editar los sprites. La licencia MIT de su repositorio corresponde al código. Los derechos de los personajes corresponden a sus respectivos titulares. [Créditos por archivo](https://play.pokemonshowdown.com/sprites/trainers/?filter=credited) · [Aviso del repositorio](https://github.com/smogon/sprites#license).

Los paisajes, el icono, la fuente Silkscreen y los tres Pokémon compañeros se reutilizan del proyecto. Las pantallas de referencia orientaron la composición. [Procedencia de recursos existentes](../OVERHAUL_PROGRESS.md) · [Tarjetas de Liga](https://swordshield.pokemon.com/es-es/gameplay/league-card/).

## Comprobaciones

La prueba de Chromium recorre las tres vistas en ambos temas a 390, 768 y 1440 px sin red. Comprueba los 40 PNG, la combinación de filtros, la elección de avatar en cinco superficies, el encuadre, el cambio de compañero con teclado, los sellos, la tarjeta reversible, el diálogo del equipo y el historial de navegación. [Prueba reproducible](../../tests/trainer-prototypes.cjs).

## Después de elegir

- Aplicar la dirección elegida al perfil de cuenta. Compartir el identificador de avatar con el lobby y la presentación de combate reales. Integrar posición y escala en el editor de tarjetas.
- Unificar barra lateral, cabecera móvil y favicon con el icono original y la tipografía pixel de las muestras. Retirar «Guía de campo» y trasladar el aviso de fans a la información legal. Revisar textos, solapamientos, espacios y ambos temas. Retirar solo reglas CSS cuya ausencia se haya probado en sus pantallas y controles.
- En la fase 17 el servidor validará las recompensas y la exclusividad del título DEV para la cuenta del fundador. Las maquetas enseñan el espacio, icono, rareza, efecto y marco del título.
