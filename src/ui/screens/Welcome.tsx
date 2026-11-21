import { game } from '../../game';
import { Wordmark } from '../components/Wordmark';

export function Welcome() {
  return (
    <main className="stage">
      <Wordmark />
      <p className="tagline">An AI-powered horror experiment</p>
      <p className="question">Can you survive without blinking?</p>
      <button className="btn" onClick={() => game.go('REGISTRATION')}>Start</button>
    </main>
  );
}
