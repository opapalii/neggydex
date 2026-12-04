# Perfil Trainer League · Fase 16

El perfil utiliza la cuenta privada y el documento de perfil existente. La primera lectura de una tarjeta antigua conserva nombre, región, compañero y paleta y presenta los nuevos campos con sus valores iniciales. Guardar usa la versión de tarjeta y el ETag del documento. Los equipos y favoritos permanecen en la biblioteca de la cuenta.

## Tarjeta y colección

La composición Liga, Campo o Pasaporte se elige independientemente de la región. Hay 52 entrenadores, 11 escenarios y 12 fondos abstractos. El catálogo de formas contiene 326 variantes por identificador de especie. La tarjeta PNG se dibuja en el mismo lienzo que la vista previa. La escala del entrenador usa múltiplos enteros de sus 80 píxeles originales. El compañero también usa múltiplos enteros del sprite original. La exportación requiere que el navegador haya cargado las imágenes de la composición. [Datos de formas de PokéAPI](https://github.com/PokeAPI/pokeapi/blob/master/data/v2/csv/pokemon.csv).

Los doce avatares adicionales pertenecen a la serie de Alola de Beliot419. Los PNG se conservan íntegros. El selector acredita al artista y los permisos de los 40 originales constan en el estudio de dirección artística. [Catálogo y créditos de Showdown](https://play.pokemonshowdown.com/sprites/trainers/?filter=credited) · [Permiso de Beliot419](https://www.deviantart.com/beliot419/art/Pokemon-Sun-Moon-trainers-sprites-ongoing-652423698) · [Permisos y colaboradores](../trainer-phase16/README.md).

El equipo destacado es el primer equipo guardado. La actividad muestra la última edición de tarjeta registrada, o la fecha de alta cuando falta ese dato. Los niveles, la experiencia y los resultados se leen de la cuenta. El título DEV es una muestra visual en el pasaporte. La asignación de títulos exclusivos, los umbrales de experiencia y los logros corresponden a la fase 17.

## Sesión tras recargar · decisión pendiente

El cliente actual conserva el token en memoria y lo envía en Authorization. Ofrece aislamiento entre pestañas y obliga a iniciar sesión tras una recarga. La aplicación y la API tienen actualmente sitios diferentes. Se han considerado estas opciones:

- Servir la API en el mismo origen, por ejemplo bajo una ruta de la aplicación, y usar una cookie de sesión opaca Secure, HttpOnly, SameSite=Lax o Strict, con Path=/ y sin Domain. El servidor debe validar el origen y proteger las operaciones de escritura frente a CSRF. Cerrar sesión, cambiar la contraseña y eliminar la cuenta deben seguir invalidando la sesión en el servidor.
- Mantener la API en otro origen bajo el mismo sitio con una cookie exclusiva del host de la API. Requiere HTTPS, solicitudes con credenciales, CORS limitado al origen exacto y validación CSRF. Una cookie entre los sitios actuales requeriría SameSite=None y estaría sujeta al bloqueo de cookies de terceros.
- sessionStorage sobrevive a recargas, pero expone el token a JavaScript del origen. Se conserva el modelo actual hasta decidir la arquitectura de cookies. El proyecto no escribe tokens en el almacenamiento web.

Se recomienda evaluar la alternativa de mismo origen con la infraestructura existente. Hace falta aprobación antes de modificar autenticación, dominios o enrutamiento. [Cookies y atributos de seguridad](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies) · [Restricciones entre sitios](https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Third-party_cookies).
