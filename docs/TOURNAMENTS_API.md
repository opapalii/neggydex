# API de Torneos · Fase 21B

La API queda cerrada salvo que `TOURNAMENTS_ENABLED=true`, la API de cuentas esté disponible y el servidor tenga una lista `TOURNAMENT_ORGANIZERS` de UUID de cuenta separados por comas y una clave privada `TOURNAMENT_CODE_KEY` aleatoria de al menos 32 bytes. La clave debe permanecer estable mientras haya inscripciones privadas abiertas. Se usa el contenedor existente de Cosmos con `/pk`.

## Rutas

Todas las rutas bajo `/api/trainer/tournaments` requieren HTTPS y `Authorization: Bearer <token>`. Los `POST` reciben JSON. En la tabla, `id` identifica un torneo y `serie` es un identificador del cuadro como `1:2`.

| Método y sufijo | Solicitud y respuesta |
| --- | --- |
| `GET /` | `{tournaments}` con el evento público abierto o en curso, si existe. Usar `/api/trainer/tournaments` sin barra final. |
| `POST /` | Crear con `requestId` (UUID), `name`, `visibility` (`public` o `private`), `format`, `bestOf` (`1` o `3`), `capacity` (`2` a `16`), `closesAt`, `startsAt` y `endsAt` en ISO UTC. Devuelve `{tournament}` y, durante las inscripciones privadas, `code`. Reutilizar el mismo `requestId` y los mismos parámetros si se perdió la respuesta. |
| `POST /join` | `{code}` de 12 caracteres base32 en mayúsculas. Devuelve `{id, entry}`. Caduca al cerrar las inscripciones. |
| `GET /:id` | Resumen con fechas en milisegundos UTC, inscripción propia, permiso de gestión y cuadro si se cerraron las inscripciones. Los torneos privados requieren inscripción previa o permiso de gestión sobre ese evento. |
| `POST /:id/register` | `{}` para inscribirse a un torneo público. Devuelve `{entry}`. |
| `POST /:id/confirm` | `{teamId}` para copiar un equipo de la biblioteca propia o `{team}` con las plazas competitivas de Arena. Devuelve `{entry}` tras validar y guardar una copia privada. |
| `POST /:id/unconfirm` | `{}` para desbloquear la edición antes del cierre. Una confirmación nueva reemplaza la plantilla anterior. |
| `POST /:id/withdraw` | `{}` para retirar la inscripción. Después del cierre, la retirada se propaga al cuadro cuando corresponde. |
| `POST /:id/close` y `POST /:id/cancel` | `{}`. Solo puede ejecutarlas quien creó el evento y sigue en la lista de organizadores. El servidor también cierra automáticamente al llegar `closesAt`. Si faltan confirmados para un cuadro, el torneo se cancela. |
| `GET /:id/sheets/:serie` | `{sheets}` con ambas hojas, solo desde las cuentas de los dos rivales con un cruce asignado y vigente. Cada hoja contiene especie o forma, objeto, habilidad, movimientos y, cuando aplica, teratipo. Se comprueba el bloqueo de Amigos entre ambos. |

El cuadro contiene rondas, plazas, origen de cada plaza y destino del ganador. Permanece en el documento del torneo para que el cierre y las retiradas se guarden en el mismo lote que las inscripciones. El valor BO1/BO3 queda reservado como regla del evento. Las salas y los resultados de combate corresponden a 21C.
