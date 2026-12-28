import React from 'react';
import { motion } from 'motion/react';

import { AuvrentaSymbol } from './Logo';

export function LoadingScreen({ message = 'A unified financial workspace.' }: { message?: string }) {
  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.01 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#F5F5F3] dark:bg-[#101010] text-[#171717] dark:text-[#F5F5F5]"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center gap-5"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="w-16 h-16 rounded-xl bg-[#171717] dark:bg-[#F5F5F5] text-white dark:text-[#171717] flex items-center justify-center shadow-sm ring-1 ring-black/10 dark:ring-white/10"
        >
          <AuvrentaSymbol className="w-12 h-8" />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
          className="text-center"
        >
          <p className="text-base font-bold tracking-[0.12em]">AUVRENTA</p>
          <p className="text-[11px] font-medium text-[#8E744B] dark:text-[#B69B70] mt-1">
            Financial Management Platform
          </p>
          <p className="text-xs text-[#636363] dark:text-[#A3A3A3] mt-1.5">{message}</p>
        </motion.div>

        <div className="w-32 h-[2px] rounded-full bg-[#E6E6E3] dark:bg-[#303030] overflow-hidden">
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: '100%' }}
            transition={{ repeat: Infinity, duration: 1.15, ease: 'easeInOut' }}
            className="w-1/2 h-full rounded-full bg-[#171717] dark:bg-[#F5F5F5]"
          />
        </div>
      </motion.div>
    </motion.div>
  );
}
