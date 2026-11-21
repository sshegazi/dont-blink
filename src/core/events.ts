/** Typed event contract shared by every agent. Agents only talk through these. */
export type ThreatLevel = 'CALM' | 'UNEASY' | 'DANGER' | 'CRITICAL';

export type GamePhase =
  | 'WELCOME' | 'REGISTRATION' | 'CALIBRATION'
  | 'COUNTDOWN' | 'ACTIVE' | 'ELIMINATED' | 'RESULT';

export interface EventMap {
  EXPERIMENT_STARTED: { sessionId: string; participant: string; startedAtMs: number };
  FACE_DETECTED: { confidence: number };
  TRACKING_LOST: { reason: 'no_face' | 'off_axis' | 'camera_error' };
  EYES_OPEN: { left: number; right: number; confidence: number };
  EYES_CLOSED_CANDIDATE: { frames: number; durationMs: number };
  BLINK_CONFIRMED: { atMs: number; left: number; right: number };
  CALIBRATION_COMPLETE: { baselineLeft: number; baselineRight: number; threshold: number };
  CAMERA_ERROR: { message: string };
  THREAT_LEVEL_CHANGED: { from: ThreatLevel; to: ThreatLevel; survivalMs: number };
  DIRECTOR_DECISION: { id: number; choice: string };
  HORROR_EVENT_SELECTED: { eventId: string; reason: string };
  HORROR_EVENT_STARTED: { eventId: string; durationMs: number };
  HORROR_EVENT_COMPLETED: { eventId: string; cancelled: boolean };
  EXPERIMENT_TERMINATED: { sessionId: string; survivalMs: number; cause: 'blink' | 'admin_reset' };
  RESULT_SAVED: { sessionId: string; participant: string; survivalMs: number; rank: number; personalBest: boolean };
  PHASE_CHANGED: { from: GamePhase; to: GamePhase };
  SETTINGS_CHANGED: { key: string };
}

export type EventName = keyof EventMap;
