import { useState } from 'react';
import { mirror } from './mirror';
import { useMirror } from './useMirror';

export function SecondScreenButton() {
  const { root } = useMirror();
  const [message, setMessage] = useState('');
  const open = () => {
    setMessage(mirror.open() === 'blocked' ? 'The browser blocked the new window. Allow pop-ups for this page, then try again.' : '');
  };
  return (
    <>
      <button className="btn btn-quiet" onClick={open}>{root ? 'Second screen: bring to front' : 'Open on a second screen'}</button>
      {root && <button className="btn btn-quiet" onClick={() => mirror.close()}>Close second screen</button>}
      {message && <span className="error" role="alert">{message}</span>}
    </>
  );
}
