import { expireLeases } from "@/core/workflow";

/**
 * Tareas periódicas del servidor: libera las actividades cuyos agentes dejaron de enviar heartbeat.
 * Con varias réplicas es seguro: cada liberación bloquea la fila y comprueba el estado antes de actuar.
 */
const g = globalThis as unknown as { kanbanSweeper?: ReturnType<typeof setInterval> };
if (!g.kanbanSweeper && process.env.NEXT_PHASE !== "phase-production-build") {
  const tick = () =>
    expireLeases()
      .then((n) => n && console.log(`[lease] ${n} actividad(es) liberada(s) por reserva vencida`))
      .catch((e) => console.error("[lease]", e));
  g.kanbanSweeper = setInterval(tick, 60_000);
  void tick();
}
