/** Typed event contract shared by every agent. Agents only talk through these. */
export type ThreatLevel = 'CALM' | 'UNEASY' | 'DANGER' | 'CRITICAL';

export type GamePhase =
  | 'WELCOME' | 'REGISTRATION' | 'CALIBRATION'
  | 'COUNTDOWN' | 'ACTIVE' | 'ELIMINATED' | 'RESULT';

export interface EventMap {
  EXPERIMENT_STARTED: { sessionId: string; participant: string; startedAtMs: number };
  FACE_DETECTED: { confidence: number };
  /** 'stalled' is raised by the Orchestrator's watchdog when the camera feed stops producing frames. */
  TRACKING_LOST: { reason: 'no_face' | 'off_axis' | 'camera_error' | 'stalled' };
  EYES_OPEN: { left: number; right: number; confidence: number };
  EYES_CLOSED_CANDIDATE: { frames: number; durationMs: number };
  BLINK_CONFIRMED: { atMs: number; left: number; right: number; eye?: 'left' | 'right' | 'both'; how?: 'held' | 'deep' | 'fast' | 'lid' };
  CALIBRATION_COMPLETE: { baselineLeft: number; baselineRight: number; threshold: number };
  CAMERA_ERROR: { message: string };
  THREAT_LEVEL_CHANGED: { from: ThreatLevel; to: ThreatLevel; survivalMs: number };
  DIRECTOR_DECISION: { id: number; choice: string };
  /** Director -> Orchestrator: a request, not an order. */
  HORROR_EVENT_PROPOSED: { decisionId: number; eventId: string; reason: string };
  /** Orchestrator -> Director: the proposal was refused by a coordination policy. */
  HORROR_EVENT_VETOED: { decisionId: number; eventId: string; policy: string; detail: string };
  /** Orchestrator -> Horror Agent: approved for execution. */
  HORROR_EVENT_SELECTED: { eventId: string; reason: string };
  HORROR_EVENT_STARTED: { eventId: string; durationMs: number };
  HORROR_EVENT_COMPLETED: { eventId: string; cancelled: boolean };
  /** Horror Agent -> everyone: the persistent scene changed (how close the Watcher is, the darkness). */
  SCENE_CHANGED: { watcher: 0 | 1 | 2 | 3 | 4; dark: number };
  EXPERIMENT_TERMINATED: { sessionId: string; survivalMs: number; cause: 'blink' | 'tracking_void' | 'admin_reset' };
  RESULT_SAVED: { sessionId: string; participant: string; survivalMs: number; rank: number; personalBest: boolean };
  PHASE_CHANGED: { from: GamePhase; to: GamePhase };
  SETTINGS_CHANGED: { key: string };
}

export type EventName = keyof EventMap;
