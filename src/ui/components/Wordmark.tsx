function LiveWord() {
  return (
    <>
      <span className="tube t1">B</span>
      <span className="tube t2">L</span>
      <span className="tube t3">I</span>
      <span className="tube t4">N</span>
      <span className="tube t5">K</span>
    </>
  );
}

export function Wordmark() {
  return (
    <div className="sign">
      <div className="sign-glow" aria-hidden="true" />
      <h1 className="wordmark" aria-label="Don't Blink">
        <span className="dead-word" aria-hidden="true">DON'T</span>
        <span className="live-word" aria-hidden="true">
          <LiveWord />
        </span>
      </h1>
      <div className="reflection" aria-hidden="true">
        <LiveWord />
      </div>
    </div>
  );
}

