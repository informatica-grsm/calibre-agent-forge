type AgentActivityEvent = {
  type: string;
  actorUserId: string | null;
  agentName: string | null;
};

const NOTIFIABLE_AGENT_EVENTS = new Set([
  "activity.claim",
  "activity.progress",
  "activity.submit",
]);

/** Whether an event describes the current user's own MCP agent activity. */
export function shouldNotifyAgentActivity(event: AgentActivityEvent, actorId: string) {
  return event.actorUserId === actorId && Boolean(event.agentName) && NOTIFIABLE_AGENT_EVENTS.has(event.type);
}

/** Avoids heartbeat event noise while still surfacing percentage-only updates. */
export function hasProgressChanged(
  previous: { progress: number | null; note: string | null },
  next: { progress?: number; note?: string },
) {
  return (
    (next.progress != null && next.progress !== previous.progress) ||
    (Boolean(next.note) && next.note !== previous.note)
  );
}
