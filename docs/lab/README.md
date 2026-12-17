# Equipos, cálculo y combate

En **Equipos**, edita un puesto, elige naturaleza, IV, EV, habilidad, objeto y movimientos. Guarda o duplica el equipo. La tabla de velocidades y las sugerencias de cambio usan la formación actual. La cobertura por tipos sirve para orientar la elección y no predice el turno completo.

Desde **Calculadora** puedes recuperar miembros de tu biblioteca, intercambiar lados y comparar tiradas. Los casos compatibles usan el simulador de séptima o novena generación. Cuando el cálculo requiere información adicional se indica la limitación. El modo manual permite ajustar valores. El historial local distingue las cuentas y el modo invitado.

En **Combate** prueba dobles contra la CPU. El campo deja espacio para los cuatro marcadores y para elegir objetivo. Las salas online indican el estado del enlace durante la reconexión.

Prueba con Node 22 y `CHROMIUM_PATH` configurado mediante `node --test --test-concurrency=1 tests/team-lab.cjs tests/calc-lab.cjs tests/arena-*.cjs tests/battle-presentation.cjs`. Las capturas usan un equipo de ejemplo y un combate local reproducible.

| Vista | Escritorio | Móvil |
| --- | --- | --- |
| Equipos | [Biblioteca](lab-equipo-1366.png) | [Equipo](lab-equipo-390.png) |
| Cálculo | [Duelo](lab-calculo-1366.png) | [Atacante](lab-calculo-390.png) |
| Arena | [Dobles](lab-arena-1366.png) | [Dobles](lab-arena-390.png) |
