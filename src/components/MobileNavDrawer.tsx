import React, { useCallback, useEffect, useRef, useState } from 'react';

interface MobileNavDrawerProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

const DRAWER_WIDTH_PX = 272;
const DISMISS_DISTANCE_PX = 84;
const DISMISS_VELOCITY_PX_PER_MS = 0.45;

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
  open,
  onClose,
  children,
}) => {
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const touchStartRef = useRef<{
    x: number;
    y: number;
    time: number;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  // Reset drag state whenever open state changes
  useEffect(() => {
    if (!open) {
      setDragOffsetX(0);
      setIsDragging(false);
      touchStartRef.current = null;
    }
  }, [open]);

  // Escape key dismissal & background body scroll lock while open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (!open || e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      time: performance.now(),
      lockedAxis: 'none',
    };
  }, [open]);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (start.lockedAxis === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.lockedAxis = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
    }

    if (start.lockedAxis !== 'horizontal') return;

    // Clamp swipe to leftward dismissal range [-DRAWER_WIDTH_PX, 0]
    const clamped = Math.max(-DRAWER_WIDTH_PX, Math.min(0, dx));
    setIsDragging(true);
    setDragOffsetX(clamped);
  }, []);

  const finishSwipe = useCallback(() => {
    const start = touchStartRef.current;
    if (!start) return;
    const elapsedMs = Math.max(1, performance.now() - start.time);
    const velocity = Math.abs(dragOffsetX) / elapsedMs;
    const shouldDismiss =
      Math.abs(dragOffsetX) >= DISMISS_DISTANCE_PX ||
      (dragOffsetX < -24 && velocity >= DISMISS_VELOCITY_PX_PER_MS);

    touchStartRef.current = null;
    setIsDragging(false);
    setDragOffsetX(0);

    if (shouldDismiss) {
      onClose();
    }
  }, [dragOffsetX, onClose]);

  // Pointer drag support on the subtle edge grabber for mouse/pen testing
  const handleEdgePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!open || e.pointerType === 'touch') return;
      const startX = e.clientX;
      const startTime = performance.now();
      let currentOffset = 0;

      const onPointerMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        currentOffset = Math.max(-DRAWER_WIDTH_PX, Math.min(0, dx));
        setIsDragging(true);
        setDragOffsetX(currentOffset);
      };

      const onPointerUp = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        const elapsed = Math.max(1, performance.now() - startTime);
        const velocity = Math.abs(currentOffset) / elapsed;
        setIsDragging(false);
        setDragOffsetX(0);
        if (
          Math.abs(currentOffset) >= DISMISS_DISTANCE_PX ||
          (currentOffset < -24 && velocity >= DISMISS_VELOCITY_PX_PER_MS)
        ) {
          onClose();
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    },
    [open, onClose]
  );

  // Progress from 0 (fully dismissed) to 1 (fully open)
  const progress = open
    ? Math.max(0, Math.min(1, 1 + dragOffsetX / DRAWER_WIDTH_PX))
    : 0;

  return (
    <div
      role="dialog"
      aria-modal={open ? 'true' : undefined}
      aria-hidden={!open}
      aria-label="Workspace navigation"
      className={`fixed inset-0 z-40 md:hidden ${
        open ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      {/* Smooth Backdrop Blur Overlay */}
      <button
        type="button"
        tabIndex={open ? 0 : -1}
        aria-label="Dismiss navigation overlay"
        onClick={onClose}
        style={{
          opacity: progress,
          backdropFilter: `blur(${(progress * 8).toFixed(1)}px)`,
          WebkitBackdropFilter: `blur(${(progress * 8).toFixed(1)}px)`,
          transition: isDragging
            ? 'none'
            : 'opacity 260ms cubic-bezier(0.16, 1, 0.3, 1), backdrop-filter 260ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="fixed inset-0 w-full h-full bg-slate-900/45 cursor-pointer motion-reduce:transition-none"
      />

      {/* Sliding Drawer Container with Swipe-to-Dismiss */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={finishSwipe}
        onTouchCancel={finishSwipe}
        style={{
          width: `${DRAWER_WIDTH_PX}px`,
          transform: open
            ? `translate3d(${dragOffsetX}px, 0, 0)`
            : 'translate3d(-100%, 0, 0)',
          transition: isDragging
            ? 'none'
            : 'transform 280ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        className="relative z-10 h-full max-w-[85vw] shadow-2xl will-change-transform motion-reduce:transition-none flex"
      >
        <div className="flex-1 h-full min-w-0">{children}</div>

        {/* Subtle tactile swipe-to-dismiss edge grabber */}
        <div
          onPointerDown={handleEdgePointerDown}
          title="Swipe left to close navigation"
          aria-hidden="true"
          className="w-3 h-full flex items-center justify-center bg-white/95 border-r border-slate-200 cursor-grab active:cursor-grabbing select-none shrink-0"
        >
          <span className="w-1 h-10 rounded-full bg-slate-300" />
        </div>
      </div>
    </div>
  );
};
