# Torneos en Trainer League

Con una cuenta, abre **Trainer League → Torneos**. El servidor desactivado devuelve el estado de indisponibilidad. No se muestran competiciones de ejemplo. La interfaz se carga al abrir la sección.

- Abre un torneo público o usa una invitación privada de 12 caracteres. Elige un equipo sincronizado en tu biblioteca. El servidor valida y guarda la copia que bloqueará al cerrar la inscripción.
- Usa **Actualizar** para ver el sorteo. En móvil cambia de ronda con los botones del cuadro. Tu cruce muestra ambas hojas cuando el servidor las autoriza. Confirma la presencia y entra en Arena cuando se reserven las dos plazas.
- El cruce activo consulta su turno cada ocho segundos con la pestaña visible. Al salir, el sondeo se detiene. La Arena gestiona el ticket, los turnos y la reconexión. Volver a abrir el cruce permite reanudar durante el plazo que concede el servidor.
- **Mis torneos** consulta hasta cinco referencias recientes de la partición de tu cuenta y comprueba el acceso actual. Incluye torneos privados y resultados. La administración sigue en la API. El pasaporte con premios y el historial paginado corresponden a 21E.

## Verificación

Con Node 22 y `CHROMIUM_PATH` configurado, ejecuta `node --test --test-concurrency=1 tests/tournaments.cjs tests/tournament-arena.cjs`. Las pruebas crean sus propias cuentas en memoria y sirven la aplicación, la API y los WebSockets en localhost. El escenario de ocho plazas permite comprobar las rondas en pantalla estrecha. Las capturas son de ese entorno.

Mantener `TOURNAMENTS_ENABLED=false`. Falta comprobar el proxy F1, la admisión y el coste real en Cosmos antes de valorar el piloto.

[Cartelera](copa-lista-1366.png) · [Móvil](copa-lista-390.png) · [Admisión](copa-cuadro-390.png) · [Cuadro](copa-rondas-1366.png) · [Rondas en móvil](copa-rondas-320.png)
