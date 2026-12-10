# API de Torneos · Fases 21B y 21C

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
| `GET /:id/arena/:serie` | Estado del turno, marcador, presencia, conexión y próximo plazo. Solo una cuenta inscrita en el cruce puede consultarlo. El detalle del torneo conserva el cuadro tras terminar el cruce. |
| `POST /:id/arena/:serie/check-in` | `{}` para marcar presencia durante la ventana de cinco minutos. Dos presencias y dos plazas libres habilitan la admisión. |
| `POST /:id/arena/:serie/ticket` | `{}` para obtener `{protocol, ticket, expiresAt}` durante la admisión o la gracia de reconexión. Un ticket dura como máximo 45 segundos, se consume al conectar y solo puede ocupar el asiento de su cuenta. |
| `POST /:id/reschedule` | `{startsAt, endsAt}` en ISO UTC, para reprogramar una vez desde la cuenta organizadora mientras el torneo esté en curso y sin intento activo. |

El cuadro contiene rondas, plazas, origen de cada plaza y destino del ganador. Se mantiene en el documento del torneo para que el cierre, las retiradas y los marcadores se guarden en lotes transaccionales con ETag. Cada juego resuelto añade un recibo inmutable a la misma partición `tournament:<id>` antes de anunciar el resultado a Arena.

## Arena Online

Abrir `/ws` con los subprotocolos `[protocol, ticket]` devueltos por la API. El servidor selecciona `neggydex-tournament` y envía el estado normal de Arena con `tournament.id`, `series`, `bestOf`, `score` y `game`. `action` usa el identificador de sala, el de juego y la revisión ya exigidos por Arena. `kind: 'resign'` concede el juego actual. `type: 'concede-series'` con la misma sala, juego y revisión concede la serie. `exit` cierra el socket y activa la misma gracia que una desconexión. La Arena existente se puede abrir con `battlePvp.enterTournament(id, serie)` una vez habilitado el ticket.

Solo se juega un cruce por turno, en orden de ronda y posición. La suma de sockets y reservas pendientes tiene un máximo de cinco con Torneos habilitado. La reconexión dentro de 60 segundos usa un ticket nuevo y conserva la revisión si sigue vivo el proceso. Tras un reinicio se descarta el juego sin confirmar y se retoma desde el último marcador durable. La falta de capacidad, la pérdida de ambos sockets o la falta de observación del proceso pausan sin adjudicar una derrota. Los empates no dan puntos. Tras un primer empate se repite el juego y tras el segundo se reabre el cruce una vez desde el marcador anterior. Dos nuevos empates dejan el cruce sin ganador.

La operación del torneo presupone una instancia del App Service. Antes de activar la bandera hay que comprobar en el entorno Azure existente la negociación de subprotocolos, el límite de WebSockets y el consumo de RU de Cosmos.
