import { useEffect, useRef, useState } from 'react';

export function useSmoothProgress(serverProgress, { active, done } = {}) {
  const [display, setDisplay] = useState(0);
  const displayRef = useRef(0);
  const serverRef = useRef(0);

  useEffect(() => {
    serverRef.current = Number(serverProgress) || 0;
  }, [serverProgress]);

  useEffect(() => {
    if (!active && !done) {
      displayRef.current = 0;
      setDisplay(0);
      return undefined;
    }

    let frame = 0;
    const tick = () => {
      const server = done ? 100 : serverRef.current;
      let cur = displayRef.current;
      let target;

      if (done) {
        target = 100;
      } else if (active) {
        if (cur < server - 0.5) {
          target = server;
        } else if (server < 100) {
          const creepCap = Math.min(96, server + (server === 0 ? 18 : 36));
          target = Math.max(server, Math.min(creepCap, cur + 0.2));
        } else {
          target = server;
        }
      } else {
        target = server;
      }

      const diff = target - cur;
      if (Math.abs(diff) <= 0.12) cur = target;
      else cur += diff * 0.06;

      if (done && cur >= 99.2) cur = 100;

      displayRef.current = cur;
      setDisplay(Math.round(cur));
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, done]);

  return display;
}
