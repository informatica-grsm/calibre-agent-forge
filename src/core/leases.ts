import { sql } from "drizzle-orm";
import { runs } from "@/db/schema";

/** Tiempo máximo sin señales de un agente. */
export const LEASE_MINUTES = Number(process.env.LEASE_MINUTES ?? 30);

/** Las ejecuciones antiguas con agente y sin reserva caducan desde su última señal o su inicio. */
export function runLeaseExpired() {
  return sql<boolean>`coalesce(
    ${runs.leaseExpiresAt},
    case when ${runs.agentId} is not null
      then coalesce(${runs.heartbeatAt}, ${runs.startedAt}) + ${LEASE_MINUTES} * interval '1 minute'
    end,
    'infinity'::timestamptz
  ) <= clock_timestamp()`;
}
