import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp } from 'lucide-react';
import {
  MENU_ENTER_TRANSITION,
  MENU_EXIT_TRANSITION,
  scrollToTopSmooth,
} from '../utils/motionCurves';

const SHOW_AFTER_SCROLL_Y = 360;

/**
 * Restrained floating Back to Top button.
 * Appears smoothly (ease-out) once scrolled past 360px, dismisses faster (ease-in),
 * and scrolls home with a distance-scaled ease-in-out duration.
 */
export function BackToTopButton() {
  const [visible, setVisible] = useState(false);
  const cancelScrollRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const update = () => {
      const y = window.scrollY || window.pageYOffset || 0;
      setVisible(y > SHOW_AFTER_SCROLL_Y);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      cancelScrollRef.current?.();
    };
  }, []);

  const handleClick = () => {
    cancelScrollRef.current?.();
    cancelScrollRef.current = scrollToTopSmooth(() => {
      cancelScrollRef.current = null;
    });
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          data-testid="back-to-top-btn"
          aria-label="Back to top"
          title="Back to top"
          onClick={handleClick}
          initial={{ opacity: 0, y: 10, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: MENU_ENTER_TRANSITION }}
          exit={{ opacity: 0, y: 8, scale: 0.92, transition: MENU_EXIT_TRANSITION }}
          className="fixed bottom-[144px] right-4 lg:bottom-[76px] lg:right-6 z-40 w-10 h-10 rounded-full bg-white dark:bg-[#191919] text-[#171717] dark:text-[#F5F5F5] border border-[#E6E6E3] dark:border-[#303030] shadow-md hover:shadow-lg hover:bg-[#F5F5F3] dark:hover:bg-[#222222] flex items-center justify-center transition-colors cursor-pointer btn-tactile"
        >
          <ArrowUp className="w-4 h-4" />
        </motion.button>
      )}
    </AnimatePresence>
  );
}
