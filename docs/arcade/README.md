# Relevo

En **Juegos** hay tres entrenamientos de seis preguntas. Identifica una especie por sus estadísticas base, elige una de sus habilidades posibles o reconoce una evolución directa. El filtro de generaciones se aplica a la especie de la pregunta. El modo experto concede 15 segundos por pregunta y se pausa al cambiar de sección o pestaña.

El **reto diario** combina las tres disciplinas sin reloj y usa todo el índice nacional. Cambia a medianoche UTC. El navegador guarda cada respuesta para continuar al recargar y conserva los cinco mejores resultados por modalidad en `neggydex_relevo_v1`. No se envían a Ranked ni a la cuenta. Las habilidades usan la traducción local disponible y conservan el nombre del simulador si falta.

Regenera las 1.025 formas base con `node scripts/build-relay.mjs` al actualizar el simulador. El juego carga ese índice solo al abrir Relevo. Los otros juegos mantienen sus controles y sus claves de guardado.

Prueba con Node 22 y `CHROMIUM_PATH` configurado mediante `node --test --test-concurrency=1 tests/relay.cjs tests/quiz-games.cjs tests/memory-game.cjs`. Las pruebas comparan el índice con el simulador y cubren respuestas ambiguas, reloj, recarga y teclas.

[Salón](relevo-1366.png) · [Móvil](relevo-390.png) · [Estadísticas](relevo-estadisticas-390.png) · [Resultado](relevo-resultado.png)
