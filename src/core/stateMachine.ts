import type { GamePhase } from './events';

/** Legal transitions only. Anything else is rejected, never silently allowed. */
export const TRANSITIONS: Record<GamePhase, readonly GamePhase[]> = {
  WELCOME: ['REGISTRATION'],
  REGISTRATION: ['CALIBRATION', 'WELCOME'],
  CALIBRATION: ['COUNTDOWN', 'REGISTRATION'],
  COUNTDOWN: ['ACTIVE', 'CALIBRATION', 'REGISTRATION'],
  ACTIVE: ['ELIMINATED', 'REGISTRATION'],
  ELIMINATED: ['RESULT'],
  RESULT: ['REGISTRATION', 'WELCOME'],
};

export class StateMachine {
  private _phase: GamePhase = 'WELCOME';
  constructor(private onChange?: (from: GamePhase, to: GamePhase) => void) {}
  get phase() { return this._phase; }
  can(to: GamePhase) { return TRANSITIONS[this._phase].includes(to); }
  transition(to: GamePhase): boolean {
    if (!this.can(to)) return false;
    const from = this._phase;
    this._phase = to;
    this.onChange?.(from, to);
    return true;
  }
}
