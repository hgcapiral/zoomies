import { useEffect, useRef } from 'react';

// Touch gestures on the page, told apart by how the finger moves rather than by view mode:
//   - lifted before moving or holding: a tap
//   - moved off quickly, mostly sideways: a swipe
//   - kept still for HOLD_MS: a hold, which then follows the finger until it lifts
// A finger that wanders off slowly does nothing. Mouse input is left to the app's own handlers.
//
// Trackpad mode (handlers.trackpad, e.g. while the lens is left on): every move drags, from
// the first pixel, like a finger on a laptop's trackpad. Only a quick touch that barely moves
// is a tap (and its few pixels of drag are undone), and keeping still for LONG_PRESS_MS is a
// long press. There are no swipes.
const HOLD_MS = 250;
const SLOP = 10; // px a finger may wander and still count as a tap or a hold
const SWIPE_MIN = 50; // px sideways
const SWIPE_MAX_MS = 700;
const LONG_PRESS_MS = 500; // trackpad mode: longer than a hold, so a pause before a drag isn't one
const TRACKPAD_SLOP = 5; // px: finger jitter in a tap
const TRACKPAD_TAP_MS = 300;

/**
 * @param {{ onTap: (x, y) => void, onSwipe: (direction: 'left' | 'right') => void,
 *   onHoldStart: (x, y) => void, onHoldMove: (x, y) => void, onHoldEnd: () => void,
 *   trackpad?: boolean, onDragStart?: (x, y) => void, onDragMove?: (x, y) => void,
 *   onLongPress?: () => void }} handlers
 *   x, y are client coordinates; a swipe's direction is the way the finger moved. In trackpad
 *   mode a touch calls onDragStart where it lands, onDragMove as it moves, and onTap or
 *   onLongPress (with onDragMove back to where it landed first).
 * @returns pointer event handlers for the element the gestures happen on
 */
export function useTouchGestures(handlers) {
  const gesture = useRef(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => () => clearTimeout(gesture.current?.timer), []);

  const isTouch = (e) => e.pointerType !== 'mouse' && e.isPrimary;
  const end = () => {
    clearTimeout(gesture.current?.timer);
    gesture.current = null;
  };

  return {
    onPointerDown(e) {
      if (!isTouch(e)) return;
      end();
      if (e.target.closest?.('button, input, select, a')) return; // controls on the page take their own taps
      const g = {
        x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, start: e.timeStamp,
        moved: false, holding: false, pressed: false, trackpad: !!latest.current.trackpad,
      };
      if (g.trackpad) {
        latest.current.onDragStart(g.x, g.y);
        g.timer = setTimeout(() => {
          if (gesture.current !== g || g.moved) return;
          g.pressed = true;
          latest.current.onDragMove(g.x, g.y);
          latest.current.onLongPress();
        }, LONG_PRESS_MS);
      } else {
        g.timer = setTimeout(() => {
          if (gesture.current !== g || g.moved) return;
          g.holding = true;
          latest.current.onHoldStart(g.lastX, g.lastY);
        }, HOLD_MS);
      }
      gesture.current = g;
      try {
        e.currentTarget.setPointerCapture(e.pointerId); // keep the moves if the finger leaves the page
      } catch { /* not capturable */ }
    },
    onPointerMove(e) {
      const g = gesture.current;
      if (!g || !isTouch(e)) return;
      g.lastX = e.clientX;
      g.lastY = e.clientY;
      if (g.trackpad) {
        if (g.pressed) return;
        if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > TRACKPAD_SLOP) {
          g.moved = true;
          clearTimeout(g.timer);
        }
        latest.current.onDragMove(e.clientX, e.clientY);
      } else if (g.holding) {
        latest.current.onHoldMove(e.clientX, e.clientY);
      } else if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > SLOP) {
        g.moved = true;
        clearTimeout(g.timer);
      }
    },
    onPointerUp(e) {
      const g = gesture.current;
      if (!g || !isTouch(e)) return;
      end();
      if (g.trackpad) {
        if (g.pressed || g.moved) return;
        latest.current.onDragMove(g.x, g.y); // a tap doesn't drag
        if (e.timeStamp - g.start <= TRACKPAD_TAP_MS) latest.current.onTap(e.clientX, e.clientY);
        return;
      }
      if (g.holding) return latest.current.onHoldEnd();
      if (!g.moved) return latest.current.onTap(e.clientX, e.clientY);
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > 1.5 * Math.abs(dy) && e.timeStamp - g.start <= SWIPE_MAX_MS) {
        latest.current.onSwipe(dx < 0 ? 'left' : 'right');
      }
    },
    onPointerCancel(e) {
      const g = gesture.current;
      if (!g || !isTouch(e)) return;
      end();
      if (!g.trackpad && g.holding) latest.current.onHoldEnd();
    },
  };
}
